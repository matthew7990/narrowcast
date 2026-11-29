const HOST = "com.matthew.tvcast";
const $ = (id) => document.getElementById(id);

let tvs = [];
let sel = ""; // selected TV ip, "" = default
let tab = null;
const probeCache = new Map();
const probePending = new Map();
let subsChoice = null;
let lastImdb = "";
let autoResume = true;

function native(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendNativeMessage(HOST, msg, (resp) => {
      if (chrome.runtime.lastError) resolve({ ok: false, message: chrome.runtime.lastError.message });
      else resolve(resp || { ok: false, message: "No response from the local bridge" });
    });
  });
}

function say(text, err) {
  const m = $("msg");
  m.textContent = text;
  m.className = "msg" + (err ? " err" : "");
  m.hidden = !text;
}

function target() { return sel ? { tv: sel } : (tvs.length > 1 ? { all: false } : {}); }

function fmtSize(n) { return n ? (n / 1048576 >= 1 ? (n / 1048576).toFixed(0) + " MB" : Math.round(n / 1024) + " KB") : ""; }

function probeStorageKey(url) {
  let h = 5381;
  for (let i = 0; i < url.length; i++) h = ((h << 5) + h + url.charCodeAt(i)) >>> 0;
  return "probe:" + h.toString(36) + ":" + url.length;
}

async function refreshTvs() {
  const r = await native({ action: "status" });
  if (!r.ok) { say("Could not reach the TV service: " + r.message, true); return; }
  tvs = r.tvs;
  if (!sel && tvs.length) {
    const stored = (await chrome.storage.local.get("tv")).tv;
    sel = tvs.some((t) => t.ip === stored) ? stored : (tvs.find((t) => t.online) || tvs[0]).ip;
  }
  renderTvs();
}

function renderTvs() {
  const box = $("tvs");
  box.textContent = "";
  for (const t of tvs) {
    const b = document.createElement("button");
    b.textContent = t.display + (t.online ? "" : " (off)");
    if (t.ip === sel) b.className = "on";
    b.onclick = async () => { sel = t.ip; await chrome.storage.local.set({ tv: sel }); renderTvs(); };
    box.appendChild(b);
  }
  const cur = tvs.find((t) => t.ip === sel);
  $("now").hidden = !(cur && cur.online && cur.state !== "IDLE");
  if (cur) {
    $("nowTitle").textContent = cur.title || "Playing";
    $("nowSub").textContent = ({ PLAYING: "Playing", PAUSED: "Paused", LOADING: "Loading…" })[cur.state] + (cur.volume >= 0 ? " · volume " + cur.volume : "");
  }
}

async function refreshSubs() {
  const key = "imdb:" + tab.id;
  const r = await chrome.storage.session.get(key);
  const imdb = r[key] || "";
  const row = $("subsRow");
  row.hidden = !imdb;
  if (!imdb) return;
  if (imdb !== lastImdb) {
    lastImdb = imdb;
    subsChoice = null;
  }
  if (subsChoice === null) subsChoice = true;
  $("subs").checked = subsChoice;
}

function qualityInfo(result) {
  const streams = Array.isArray(result && result.streams) ? result.streams : [];
  const v = streams.find((x) => x.codec_type === "video") || {};
  const h = Number(v.height || 0);
  if (h >= 2000) return { label: "UHD", cls: "uhd", score: 5000 + h };
  if (h >= 1000) return { label: "FHD", cls: "fhd", score: 4000 + h };
  if (h >= 700) return { label: "HD", cls: "hd", score: 3000 + h };
  if (h > 0) return { label: "SD", cls: "sd", score: 1000 + h };
  return { label: "", cls: "", score: 0 };
}

function sortStreamsByQuality() {
  const ul = $("streams");
  [...ul.children].sort((a, b) => {
    const q = Number(b.dataset.quality || 0) - Number(a.dataset.quality || 0);
    return q || Number(a.dataset.order || 0) - Number(b.dataset.order || 0);
  }).forEach((li) => ul.appendChild(li));
}

function pageHost() {
  try { return new URL(tab && tab.url || "").hostname; } catch (e) { return ""; }
}

async function readPageMetadata() {
  if (!tab || !/^https?:/.test(tab.url || "") || !chrome.scripting) return {};
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const meta = (sel) => {
          const el = document.querySelector(sel);
          return el && (el.content || el.getAttribute("content")) || "";
        };
        const text = (sel) => {
          const el = document.querySelector(sel);
          return el && (el.innerText || el.textContent || "").trim() || "";
        };
        const walk = (value, found) => {
          if (!value || found.length >= 4) return;
          if (Array.isArray(value)) {
            value.forEach((x) => walk(x, found));
            return;
          }
          if (typeof value !== "object") return;
          const type = Array.isArray(value["@type"]) ? value["@type"].join(" ") : String(value["@type"] || "");
          if (/^(Movie|VideoObject|TVEpisode|TVSeries|Episode)$/i.test(type) && typeof value.name === "string") found.push(value.name);
          Object.values(value).forEach((x) => walk(x, found));
        };
        const names = [];
        for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
          try { walk(JSON.parse(script.textContent || ""), names); } catch (e) {}
        }
        const video = document.querySelector("video");
        return {
          documentTitle: document.title || "",
          ogTitle: meta('meta[property="og:title"]'),
          twitterTitle: meta('meta[name="twitter:title"]'),
          jsonLdTitle: names[0] || "",
          videoTitle: video && (video.getAttribute("title") || video.getAttribute("aria-label") || "") || "",
          h1: text("h1"),
        };
      },
    });
    return results && results[0] && results[0].result || {};
  } catch (e) {
    return {};
  }
}

let pageMeta = {};

function currentPageTitle() {
  const meta = { ...pageMeta, pageHost: pageHost() };
  if (!meta.documentTitle && tab && tab.title) meta.documentTitle = tab.title;
  return NarrowcastTitle.chooseTitle(meta, (tab && tab.title) || tab.url).title;
}

function streamTitleInfo(e) {
  const generic = /^(index|master|playlist|manifest|live|stream)\.(m3u8|mpd)$/i.test(e.file || "");
  const fallback = e.page || (e.kind === "HLS" || e.kind === "DASH") || generic
    ? (tab && tab.title) || e.file || e.host || "Detected stream"
    : e.file || (tab && tab.title) || e.host || "Detected stream";
  const meta = { ...pageMeta, pageHost: pageHost() };
  if (!meta.documentTitle && tab && tab.title) meta.documentTitle = tab.title;
  return NarrowcastTitle.chooseTitle(meta, fallback);
}

function streamDetail(e, title) {
  const parts = [];
  if (e.host) parts.push(e.host);
  const file = (e.file || "").trim();
  const generic = !file || /^(index|master|playlist|manifest|live|stream)\.(m3u8|mpd)$/i.test(file);
  if (!generic && NarrowcastTitle.normSpace(file).toLowerCase() !== title.toLowerCase()) parts.push(file);
  return parts.join(" · ");
}

function fmtStreams(streams) {
  const list = Array.isArray(streams) ? streams : [];
  const v = list.find((s) => s.codec_type === "video");
  if (v) return [v.codec_name, v.width && v.height ? `${v.width}x${v.height}` : ""].filter(Boolean).join(" ");
  const a = list.find((s) => s.codec_type === "audio");
  return a ? `audio ${a.codec_name || ""}`.trim() : "verified";
}

async function probeStream(e) {
  const key = e.url;
  if (probeCache.has(key)) return probeCache.get(key);
  if (probePending.has(key)) return probePending.get(key);
  const p = (async () => {
    const storeKey = probeStorageKey(key);
    const stored = (await chrome.storage.session.get(storeKey))[storeKey];
    if (stored && Date.now() - stored.at < 10 * 60 * 1000) {
      probeCache.set(key, stored.result);
      return stored.result;
    }
    const r = await native({ action: "probe", url: key, headers: e.headers || {} });
    const res = r && typeof r.ok === "boolean" ? r : { ok: false, reason: "error", error: (r && r.message) || "sin respuesta" };
    probeCache.set(key, res);
    chrome.storage.session.set({ [storeKey]: { at: Date.now(), result: res } });
    return res;
  })().finally(() => probePending.delete(key));
  probePending.set(key, p);
  return p;
}

async function verifyStream(e, btn, status, li) {
  const r = await probeStream(e);
  if (r.ok) {
    btn.disabled = false;
    status.className = "probe good";
    status.textContent = fmtStreams(r.streams);
    const q = qualityInfo(r);
    li.dataset.quality = q.score;
    if (q.label && !li.querySelector(".quality")) {
      const badge = document.createElement("span");
      badge.className = "quality " + q.cls;
      badge.textContent = q.label;
      li.insertBefore(badge, btn);
    }
    li.classList.toggle("uhd", q.cls === "uhd");
    li.classList.toggle("hq", q.cls === "hd" || q.cls === "fhd");
    sortStreamsByQuality();
  } else if (r.reason === "no-media") {
    btn.disabled = true;
    li.classList.add("bad");
    status.className = "probe bad";
    status.textContent = "no video · ad only";
    status.title = r.error || "This playlist does not contain audio or video";
  } else {
    btn.disabled = false;
    status.className = "probe warn";
    status.textContent = "unverified";
    status.title = r.error || r.message || "";
  }
}

async function renderStreams() {
  const key = "tab:" + tab.id;
  const list = (await chrome.storage.session.get(key))[key] || [];
  const ul = $("streams");
  ul.textContent = "";
  $("empty").hidden = list.length > 0;
  list.forEach((e, order) => {
    const li = document.createElement("li");
    li.dataset.order = order;
    const tag = document.createElement("span"); tag.className = "tag"; tag.textContent = e.kind;
    const info = document.createElement("div"); info.className = "info";
    const titleInfo = streamTitleInfo(e);
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = titleInfo.title;
    name.title = titleInfo.title + (titleInfo.source ? " · source: " + titleInfo.source : "");
    name.onclick = () => li.classList.toggle("expanded");
    const host = document.createElement("div"); host.className = "host"; host.textContent = streamDetail(e, titleInfo.title);
    info.append(name, host);
    const btn = document.createElement("button"); btn.textContent = "Send";
    btn.onclick = () => send(e.page ? { url: e.url, title: titleInfo.title } : { url: e.url, stream: true, headers: e.headers, title: titleInfo.title }, btn);
    let status = null;
    if (!e.page && (e.kind === "HLS" || e.kind === "DASH")) {
      status = document.createElement("div");
      status.className = "probe";
      status.textContent = "verifying in background…";
      info.append(status);
    }
    li.append(tag, info, btn);
    ul.appendChild(li);
    if (status) verifyStream(e, btn, status, li);
  });
}

async function send(payload, btn) {
  const cur = tvs.find((t) => t.ip === sel);
  if (cur && !cur.online) { say("That TV is off. Turn it on and try again.", true); return; }
  const cached = payload.url ? probeCache.get(payload.url) : null;
  if (cached && cached.ok === false && cached.reason === "no-media") {
    say("That stream has no video: it is ad-only. Choose another entry from the list.", true);
    return;
  }
  const imdbKey = "imdb:" + tab.id;
  const imdb = (await chrome.storage.session.get(imdbKey))[imdbKey] || "";
  const msg = { action: "play", ...payload, tv: sel, resume: autoResume };
  if (payload.stream && imdb && $("subs").checked) {
    msg.subs = true;
    msg.imdb = imdb;
  }
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = "Sending…";
  say("");
  const r = await native(msg);
  btn.disabled = false; btn.textContent = old;
  say(r.ok ? "Sent to the TV." : "Could not send: " + r.message, !r.ok);
  refreshTvs();
}

document.addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-cmd]");
  if (!b) return;
  const r = await native({ action: "control", cmd: b.dataset.cmd, value: b.dataset.value, tv: sel });
  if (!r.ok) say(r.message, true);
  setTimeout(refreshTvs, 500);
});

$("sendPage").onclick = (ev) => send({ url: tab.url, title: currentPageTitle() }, ev.target);
$("subs").onchange = () => { subsChoice = $("subs").checked; };
$("autoResume").onchange = async () => {
  autoResume = $("autoResume").checked;
  await chrome.storage.local.set({ autoresume: autoResume });
  if (!autoResume) {
    const r = await native({ action: "control", cmd: "unwatch", tv: sel });
    if (!r.ok) say(r.message, true);
  }
};
$("rescan").onclick = async () => { say("Scanning for TVs…"); const r = await native({ action: "scan" }); say(r.message || "", !r.ok); refreshTvs(); };

(async () => {
  const forced = new URLSearchParams(location.search).get("tab"); // used by tests
  tab = forced ? await chrome.tabs.get(Number(forced)) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  const saved = await chrome.storage.local.get("autoresume");
  autoResume = saved.autoresume === undefined ? true : !!saved.autoresume;
  $("autoResume").checked = autoResume;
  $("sendPage").disabled = !/^https?:/.test(tab.url || "");
  pageMeta = await readPageMetadata();
  renderStreams();
  refreshSubs();
  chrome.storage.session.onChanged.addListener((changes) => {
    if (Object.keys(changes || {}).every((k) => k.startsWith("probe:"))) return;
    renderStreams();
    refreshSubs();
  });
  refreshTvs();
  setInterval(refreshTvs, 3000);
})();
