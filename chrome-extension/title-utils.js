(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.NarrowcastTitle = api;
})(typeof self !== "undefined" ? self : globalThis, function () {
  function normSpace(s) {
    return String(s || "").replace(/[​‎‏﻿]/g, " ").replace(/\s+/g, " ").trim();
  }

  function compact(s) {
    return normSpace(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "");
  }

  function hostBrand(host) {
    const parts = String(host || "").toLowerCase().replace(/^www\./, "").split(".").filter(Boolean);
    return parts.length >= 2 ? parts[parts.length - 2] : parts[0] || "";
  }

  function noiseTail(s) {
    const x = normSpace(s).toLowerCase();
    return /^(online|free|gratis|hd|full hd|uhd|4k|1080p|720p|subtitulada?|español|espanol|latino|castellano|pelicula completa|película completa|streaming|stream)$/.test(x) ||
      /^(watch|ver)?\s*(online|streaming|stream)(\s+(free|gratis|hd|full hd|4k|1080p|720p))*$/.test(x);
  }

  function cleanTitle(raw, pageHost) {
    let s = normSpace(raw).replace(/^\[.*?\]\s*/, "");
    const brand = compact(hostBrand(pageHost));
    for (let guard = 0; guard < 5; guard++) {
      const m = s.match(/^(.*?)\s+(?:[|\-–—•·]\s+)([^|\-–—•·]+)$/);
      if (!m) break;
      const tail = normSpace(m[2]);
      if ((brand && compact(tail).includes(brand)) || noiseTail(tail)) s = normSpace(m[1]);
      else break;
    }
    if (/^(watch|ver)\s+/i.test(s) && noiseTail(s)) s = s.replace(/^(watch|ver)\s+/i, "");
    s = s.replace(/\s+(?:online free|online gratis|free online|gratis online)$/i, "");
    return normSpace(s);
  }

  function scoreTitle(text, source, pageHost) {
    const s = cleanTitle(text, pageHost);
    if (s.length < 2) return { score: -100, title: s, source };
    let score = { jsonld: 42, og: 36, video: 34, twitter: 28, h1: 24, document: 16 }[source] || 0;
    const brand = compact(hostBrand(pageHost));
    if (s.length >= 6 && s.length <= 90) score += 12;
    if (/\b(19|20)\d{2}\b/.test(s)) score += 3;
    if (noiseTail(s)) score -= 30;
    if (brand && compact(s) === brand) score -= 60;
    if (/^(video|movie|watch|home|index)$/i.test(s)) score -= 45;
    if ((s.match(/[|\-–—]/g) || []).length >= 2) score -= 10;
    return { score, title: s, source };
  }

  function chooseTitle(meta, fallback) {
    meta = meta || {};
    const pageHost = meta.pageHost || "";
    const inputs = [
      [meta.jsonLdTitle, "jsonld"],
      [meta.ogTitle, "og"],
      [meta.videoTitle, "video"],
      [meta.twitterTitle, "twitter"],
      [meta.h1, "h1"],
      [meta.documentTitle || meta.title, "document"],
      [fallback, "fallback"],
    ];
    const best = new Map();
    for (const [raw, source] of inputs) {
      if (!normSpace(raw)) continue;
      const scored = scoreTitle(raw, source, pageHost);
      if (!scored.title) continue;
      const key = compact(scored.title);
      if (!best.has(key) || best.get(key).score < scored.score) best.set(key, scored);
    }
    const ranked = [...best.values()].sort((a, b) => b.score - a.score);
    return ranked[0] || { title: normSpace(fallback || meta.documentTitle || "Stream"), source: "fallback", score: 0 };
  }

  return { cleanTitle, chooseTitle, hostBrand, normSpace };
});
