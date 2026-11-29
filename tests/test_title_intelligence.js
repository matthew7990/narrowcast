const assert = require("assert");
const t = require("../chrome-extension/title-utils.js");

assert.strictEqual(t.chooseTitle({
  documentTitle: "The Matrix (1999) | Netflix",
  ogTitle: "The Matrix",
  pageHost: "netflix.com",
}).title, "The Matrix");

assert.strictEqual(t.chooseTitle({
  documentTitle: "Watch Dune: Part Two Online Free - Cuevana",
  h1: "Dune: Part Two",
  pageHost: "cuevana.example",
}).title, "Dune: Part Two");

assert.strictEqual(t.cleanTitle("Eventos Deportivos - NowDevs", "nowdevs.lol"), "Eventos Deportivos");
assert.strictEqual(t.cleanTitle("Spider-Man: No Way Home", "marvel.example"), "Spider-Man: No Way Home");
assert.strictEqual(t.cleanTitle("Movie - Part 2", "cinema.example"), "Movie - Part 2");

assert.strictEqual(t.chooseTitle({
  jsonLdTitle: "Andor",
  documentTitle: "Watch Andor Online Free - Example",
  h1: "Andor Season 1",
  pageHost: "example.com",
}).source, "jsonld");

assert.strictEqual(t.chooseTitle({}, "backup-video-file.m3u8").title, "backup-video-file.m3u8");
console.log(JSON.stringify({ title_intelligence: true, cases: 6 }));
