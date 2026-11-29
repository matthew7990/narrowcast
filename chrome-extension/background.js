// Detects the media streams each tab loads (HLS/DASH playlists and big video or
// audio files) by watching network requests, and keeps the list per tab. The
// popup and the context menu send them to the TVs through the native host.

const HOST = "com.matthew.tvcast";
const PLAYLIST = /\.(m3u8|mpd)(\?|$)/i;
const MEDIA_EXT = /\.(mp4|webm|mkv|mov|m4v|mp3|m4a|flac|ogg|opus)(\?|$)/i;
const SEGMENT = /\.(ts|m4s|aac|cmfv|cmfa|vtt|srt|webvtt|jpg|jpeg|png|webp|gif|svg|js|css|json|woff2?|ico)(\?|$)/i;
const SKIP_HOST = /(^|\.)googlevideo\.com$/i; // YouTube: sent through the page link instead
const MIN_PROGRESSIVE_BYTES = 500000;
const MAX_PER_TAB = 8;

const sentHeaders = new Map(); // requestId -> headers worth forwarding to the relay

function key(tabId) { return "tab:" + tabId; }

// Requests arrive in parallel; updates to the stored lists run one at a time so none is lost.
let queue = Promise.resolve();
function enqueue(fn) {
  queue = queue.then(fn).catch(() => {});
  return queue;
}

async function getList(tabId) {
  const r = await chrome.storage.session.get(key(tabId));
  return r[key(tabId)] || [];
}

async function setList(tabId, list) {
  await chrome.storage.session.set({ [key(tabId)]: list });
  const n = list.length;
  chrome.action.setBadgeText({ tabId, text: n ? String(n) : "" });
  if (n) chrome.action.setBadgeBackgroundColor({ tabId, color: "#0A84FF" });
}

chrome.webRequest.onSendHeaders.addListener((d) => {
  if (d.tabId < 0) return;
  const keep = {};
  for (const h of d.requestHeaders || []) {
    const n = h.name.toLowerCase();
    if (["referer", "origin", "user-agent", "cookie", "authorization", "accept-language"].includes(n)) keep[h.name] = h.value;
  }
  sentHeaders.set(d.requestId, keep);
  if (sentHeaders.size > 400) sentHeaders.delete(sentHeaders.keys().next().value);
}, { urls: ["<all_urls>"], types: ["media", "xmlhttprequest", "other"] }, ["requestHeaders", "extraHeaders"]);

function friendlyName(kind, u) {
  const name = decodeURIComponent(u.pathname.split("/").pop() || "");
  if (name && name.length <= 36) return name;
  return kind === "HLS" || kind === "DASH" ? "Directo / lista " + kind : "Archivo de " + kind.toLowerCase();
}

function header(d, name) {
  const h = (d.responseHeaders || []).find((x) => x.name.toLowerCase() === name);
  return h ? String(h.value || "") : "";
}

function totalSize(d) {
  const range = header(d, "content-range"); // bytes 0-1/12345
  const m = range.match(/\/(\d+)$/);
  if (m) return Number(m[1]);
  return Number(header(d, "content-length")) || 0;
}

function classify(d) {
  let url;
  try { url = new URL(d.url); } catch (e) { return null; }
  if (SKIP_HOST.test(url.hostname)) return null;
  const ct = header(d, "content-type").toLowerCase();
  const path = url.pathname + url.search;
  if (PLAYLIST.test(path) || ct.includes("mpegurl") || ct.includes("dash+xml")) {
    return { kind: /\.mpd(\?|$)/i.test(path) || ct.includes("dash+xml") ? "DASH" : "HLS", size: 0 };
  }
  if (SEGMENT.test(url.pathname) || ct.includes("mp2t") || ct.startsWith("image/") || ct.includes("javascript")) return null;
  if (MEDIA_EXT.test(url.pathname) || ct.startsWith("video/") || ct.startsWith("audio/")) {
    const size = totalSize(d);
    if (size && size < MIN_PROGRESSIVE_BYTES) return null;
    const type = ct.startsWith("audio/") || /\.(mp3|m4a|flac|ogg|opus)$/i.test(url.pathname) ? "Audio" : "Video";
    return { kind: type, size };
  }
  return null;
}

// Embedded players (YouTube, Twitch, Vimeo): the stream itself is not usable from outside,
// but the player's page link is, so offer that to the TV through yt-dlp.
function embedFrom(rawUrl) {
  let u;
  try { u = new URL(rawUrl); } catch (e) { return null; }
  const host = u.hostname.replace(/^www\./, "");
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const m = u.pathname.match(/^\/embed\/([\w-]{11})(?:$|\/)/);
    if (m) return { kind: "YouTube", page: "https://www.youtube.com/watch?v=" + m[1], label: "Video de YouTube", host };
    if (u.pathname === "/embed/live_stream" && u.searchParams.get("channel")) {
      const ch = u.searchParams.get("channel");
      return { kind: "YouTube", page: "https://www.youtube.com/channel/" + ch + "/live", label: "Directo de YouTube", host };
    }
  }
  if (host === "player.twitch.tv") {
    const ch = u.searchParams.get("channel"), vid = u.searchParams.get("video");
    if (ch) return { kind: "Twitch", page: "https://www.twitch.tv/" + ch, label: "Directo de Twitch: " + ch, host: "twitch.tv" };
    if (vid) return { kind: "Twitch", page: "https://www.twitch.tv/videos/" + vid.replace(/^v/, ""), label: "Video de Twitch", host: "twitch.tv" };
  }
  if (host === "player.vimeo.com") {
    const m = u.pathname.match(/^\/video\/(\d+)/);
    if (m) return { kind: "Vimeo", page: "https://vimeo.com/" + m[1], label: "Video de Vimeo", host: "vimeo.com" };
  }
  return null;
}

chrome.webRequest.onBeforeRequest.addListener((d) => {
  if (d.tabId < 0) return;
  const e = embedFrom(d.url);
  if (!e) return;
  enqueue(async () => {
    const list = await getList(d.tabId);
    if (list.some((x) => x.id === e.page)) return;
    list.unshift({ id: e.page, url: e.page, page: true, kind: e.kind, size: 0, host: e.host, file: e.label, headers: {}, at: Date.now() });
    await setList(d.tabId, list.slice(0, MAX_PER_TAB));
  });
}, { urls: ["<all_urls>"], types: ["sub_frame"] });

// The player looks subtitles up on OpenSubtitles; remember the IMDb id for this tab.
chrome.webRequest.onBeforeRequest.addListener((d) => {
  if (d.tabId < 0) return;
  const m = d.url.match(/imdbid-(\d+)/i) || d.url.match(/[?&]imdb_id=(\d+)/i);
  if (m) chrome.storage.session.set({ ["imdb:" + d.tabId]: m[1] });
}, { urls: ["*://rest.opensubtitles.org/*", "*://api.opensubtitles.com/*"] });

chrome.webRequest.onHeadersReceived.addListener((d) => {
  if (d.tabId < 0 || d.statusCode >= 400) return;
  const c = classify(d);
  if (!c) return;
  const headers = sentHeaders.get(d.requestId) || {};
  sentHeaders.delete(d.requestId);
  const u = new URL(d.url);
  // Progressive files repeat with range requests and rotating tokens: one entry per path.
  const id = c.kind === "HLS" || c.kind === "DASH" ? d.url : u.origin + u.pathname;
  enqueue(async () => {
    const list = await getList(d.tabId);
    if (list.some((e) => e.id === id)) return;
    list.push({ id, url: d.url, kind: c.kind, size: c.size, host: u.hostname, file: friendlyName(c.kind, u), headers, at: Date.now() });
    await setList(d.tabId, list.slice(-MAX_PER_TAB));
  });
}, { urls: ["<all_urls>"], types: ["media", "xmlhttprequest", "other"] }, ["responseHeaders", "extraHeaders"]);

// A new page load starts a fresh list. Driven by webRequest (not tabs.onUpdated) so it is
// ordered with the sub-frame and media requests of the same page.
chrome.webRequest.onBeforeRequest.addListener((d) => {
  if (d.tabId >= 0) enqueue(async () => {
    await setList(d.tabId, []);
    await chrome.storage.session.remove("imdb:" + d.tabId);
  });
}, { urls: ["<all_urls>"], types: ["main_frame"] });
chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove([key(tabId), "imdb:" + tabId]));

// ---- sending

function native(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendNativeMessage(HOST, msg, (resp) => {
      if (chrome.runtime.lastError) resolve({ ok: false, message: chrome.runtime.lastError.message });
      else resolve(resp || { ok: false, message: "Sin respuesta del puente local" });
    });
  });
}

async function selectedTv() {
  const r = await chrome.storage.local.get("tv");
  return r.tv || "";
}

function notify(title, message) {
  chrome.notifications.create({ type: "basic", iconUrl: "icons/icon128.png", title, message: String(message || "").slice(0, 200) });
}

async function sendPage(tab) {
  notify("Enviando a la TV…", tab.title || tab.url);
  const r = await native({ action: "play", url: tab.url, title: tab.title, tv: await selectedTv() });
  notify(r.ok ? "Enviado a la TV" : "No se pudo enviar", r.message);
}

async function sendStream(entry, tab) {
  if (entry.page) return sendPage({ url: entry.url, title: (tab && tab.title) || entry.file });
  const imdbKey = "imdb:" + (tab ? tab.id : -1);
  const imdb = tab ? (await chrome.storage.session.get(imdbKey))[imdbKey] : "";
  const settings = await chrome.storage.local.get("autoresume");
  const msg = { action: "play", url: entry.url, stream: true, headers: entry.headers, title: (tab && tab.title) || entry.file, tv: await selectedTv(), resume: settings.autoresume !== false };
  if (imdb) { msg.subs = true; msg.imdb = imdb; }
  const r = await native(msg);
  notify(r.ok ? "Enviado a la TV" : "No se pudo enviar", r.message);
}

// ---- context menu

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "tv-page", title: "Enviar esta página a la TV", contexts: ["page"] });
  chrome.contextMenus.create({ id: "tv-media", title: "Enviar este video a la TV", contexts: ["video", "audio"] });
  chrome.contextMenus.create({ id: "tv-link", title: "Enviar este link a la TV", contexts: ["link"] });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "tv-page") return sendPage(tab);
  if (info.menuItemId === "tv-link") return sendPage({ url: info.linkUrl, title: info.selectionText || info.linkUrl });
  if (info.menuItemId === "tv-media") {
    const list = await getList(tab.id);
    if (info.srcUrl && /^https?:/.test(info.srcUrl)) {
      const known = list.find((e) => e.url === info.srcUrl || e.id === info.srcUrl.split("?")[0]);
      return sendStream(known || { url: info.srcUrl, file: info.srcUrl, headers: { Referer: tab.url } }, tab);
    }
    // blob: or hidden sources: use the stream detected on the tab, else the page.
    if (list.length) return sendStream(list[0], tab);
    return sendPage(tab);
  }
});
