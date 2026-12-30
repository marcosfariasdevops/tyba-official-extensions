// Runs the bundled extension against responses trimmed from images-api.nasa.gov (fetched 2026-12-09).
// The credits of the third-party entries (courtesy line, music video, university footage, NASA/SpaceX) are real; nothing was edited but the trimming.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const fixture = (n) => readFileSync(new URL("./fixtures/" + n, import.meta.url), "utf8");

const UA = "tyba-official-extensions/1.3.0 (nasa; +https://github.com/marcosfariasdevops/tyba-official-extensions)";
const API = "https://images-api.nasa.gov";
const search = (extra, page = 1, types = "video,audio") =>
  API + "/search?" + extra + (extra ? "&" : "") + "media_type=" + encodeURIComponent(types) + "&page_size=50&page=" + page;
const byId = (id) => API + "/search?nasa_id=" + encodeURIComponent(id);
const entry = (id) => JSON.parse(fixture("search.json")).collection.items.find((e) => e.data[0].nasa_id === id);
const wrap = (id) => JSON.stringify({ collection: { items: [entry(id)] } });

function run(table = {}) {
  const log = [];
  const missed = [];
  const kv = new Map();
  globalThis.settings = { get: () => null };
  globalThis.store = { get: (k) => kv.get(k) ?? null, set: (k, v) => (v === null ? kv.delete(k) : kv.set(k, v)) };
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      log.push({ url, headers: o.headers });
      const hit = table[url];
      if (!hit) missed.push(url);
      return { url, status: hit ? hit[0] : 404, headers: hit?.[2] ?? {}, body: hit ? hit[1] : "" };
    },
  };
  new Function(code)();
  return { x: globalThis.extension, log, missed, kv };
}

test("search sends the User-Agent and lists only items without a third-party credit", async () => {
  const url = search("q=apollo");
  const { x, log, missed } = run({ [url]: [200, fixture("search.json")] });
  const page = await x.search("  apollo ", null);
  assert.deepEqual(missed, []);
  assert.equal(log[0].headers["user-agent"], UA);
  assert.deepEqual(page.items.map((i) => i.id), ["NDTV000908_Apollo_Digest_Series_Spacecraft for Apollo", "al worden_fixed", "Ep386_Moon_Material_Flammability"]);
  assert.equal(page.nextCursor, "2");
});

test("items carry type, url, thumbnail, date and center", async () => {
  const { x } = run({ [search("q=apollo")]: [200, fixture("search.json")] });
  const [video, , audio] = (await x.search("apollo", null)).items;
  assert.equal(video.type, "video");
  assert.equal(audio.type, "podcast");
  assert.equal(video.url, "https://images.nasa.gov/details/NDTV000908_Apollo_Digest_Series_Spacecraft%20for%20Apollo");
  assert.match(video.thumbnail, /^https:\/\/images-assets\.nasa\.gov\/video\/.*%20for%20Apollo~medium\.jpg$/);
  assert.equal(video.publishedAtMillis, Date.UTC(2021, 0, 30));
  assert.equal(video.creator.name, "NASA Armstrong Flight Research Center");
  assert.equal(video.title, "Apollo Digest Series: Spacecraft for Apollo");
});

test("search pages by number", async () => {
  const { x, missed } = run({ [search("q=apollo", 3)]: [200, fixture("search.json")] });
  await x.search("apollo", "3");
  assert.deepEqual(missed, []);
  await assert.rejects(x.search("apollo", "x"), /bad page cursor/);
  await assert.rejects(x.search("  <> ", null), /empty search/);
});

test("the last page has no next cursor", async () => {
  const body = JSON.parse(fixture("search.json"));
  body.collection.links = [];
  const { x } = run({ [search("q=apollo")]: [200, JSON.stringify(body)] });
  assert.equal((await x.search("apollo", null)).nextCursor, null);
});

test("credits to a third party are dropped, with the reason", async () => {
  const { x } = run({
    [byId("jsc2025m000381")]: [200, wrap("jsc2025m000381")],
    [byId("GSFC_20161003_MusicVideo_m12366")]: [200, wrap("GSFC_20161003_MusicVideo_m12366")],
    [byId("Timelapse of IMAP being loaded into XRCF _Edward Whitman APL")]: [200, wrap("Timelapse of IMAP being loaded into XRCF _Edward Whitman APL")],
    [byId("KSC-20251117-MH-AJN01-0001-SpaceX_Sentinel_6B_ISO_Broll-String-M17150")]: [200, wrap("KSC-20251117-MH-AJN01-0001-SpaceX_Sentinel_6B_ISO_Broll-String-M17150")],
  });
  await assert.rejects(x.detail("jsc2025m000381"), /description credits a third party/);
  await assert.rejects(x.detail("GSFC_20161003_MusicVideo_m12366"), /third party/);
  await assert.rejects(x.detail("Timelapse of IMAP being loaded into XRCF _Edward Whitman APL"), /third party/);
  await assert.rejects(x.streams("KSC-20251117-MH-AJN01-0001-SpaceX_Sentinel_6B_ISO_Broll-String-M17150"), /third party/);
});

test("NASA's own credits stay; logos and insignia go", async () => {
  const base = entry("al worden_fixed");
  const mk = (n, over) => ({ ...base, data: [{ ...base.data[0], nasa_id: "x" + n, ...over }] });
  const keep = [
    { photographer: "NASA/Chris Chamberland" },
    { secondary_creator: "NASA Glenn Research Center’s Imaging Technology Center" },
    { secondary_creator: "Dan Gallagher, Chris Smith" },
    { secondary_creator: "n/a" },
    { photographer: "NASA or National Aeronautics and Space Administration" },
    { photographer: "NASA/Lorne Mathre" },
    { photographer: "Kennedy Space Center" },
    { description: "Space debris is not subject to copyright; NASA media may be used freely." },
    { description: "This image is not copyrighted." },
  ];
  const drop = [{ title: "NASA Insignia animation" }, { photographer: "United Launch Alliance" }, { description: "© 2020 Somebody" }, { photographer: "Kennedy Studios" }, { secondary_creator: "Glenn Films" }];
  const items = [...keep, ...drop].map((o, i) => mk(i, o));
  const { x } = run({ [search("q=nasa")]: [200, JSON.stringify({ collection: { items, links: [] } })] });
  assert.equal((await x.search("nasa", null)).items.length, keep.length);
});

const yearly = (y, page, types) => search("year_start=" + y + "&year_end=" + y, page, types);

test("feeds are Videos and Audio, one year each, in the API's own order", async () => {
  const year = new Date().getUTCFullYear();
  const { x, missed } = run({ [yearly(year, 1, "video")]: [200, fixture("search.json")] });
  assert.deepEqual((await x.feeds()).map((f) => [f.title, f.type]), [["Videos", "video"], ["Audio", "podcast"]]);
  const page = await x.feed(null, "videos");
  assert.deepEqual(missed, []);
  // no sorting: the order is the response's, minus the hidden items
  assert.deepEqual(page.items.map((i) => i.id), ["NDTV000908_Apollo_Digest_Series_Spacecraft for Apollo", "al worden_fixed", "Ep386_Moon_Material_Flammability"]);
  assert.equal(page.nextCursor, year + ":2");
  const a = run({ [yearly(year, 2, "audio")]: [200, fixture("search.json")] });
  await a.x.feed(year + ":2", "audio");
  assert.deepEqual(a.missed, []);
});

test("a feed cursor keeps its year when the calendar year has changed", async () => {
  const year = new Date().getUTCFullYear();
  const held = year - 1;
  const { x, missed } = run({ [yearly(held, 2, "video")]: [200, fixture("search.json")] });
  const page = await x.feed(held + ":2", "videos");
  assert.deepEqual(missed, []);
  assert.equal(page.items.length, 3);
  assert.equal(page.nextCursor, held + ":3");
  await assert.rejects(x.feed("2026:x", "videos"), /bad page cursor/);
});

test("a feed falls back to last year when this year has nothing yet", async () => {
  const year = new Date().getUTCFullYear();
  const empty = JSON.stringify({ collection: { items: [], metadata: { total_hits: 0 }, links: [] } });
  const { x, missed } = run({ [yearly(year, 1, "audio")]: [200, empty], [yearly(year - 1, 1, "audio")]: [200, fixture("search.json")] });
  const page = await x.feed(null, "audio");
  assert.equal(page.items.length, 3);
  assert.equal(page.nextCursor, (year - 1) + ":2");
  assert.deepEqual(missed, []);
});

test("a page the filter empties reads on, at most three pages", async () => {
  const body = JSON.parse(fixture("search.json"));
  const hidden = body.collection.items.slice(3);
  const withNext = (items, next) => JSON.stringify({ collection: { items, links: next ? [{ rel: "next" }] : [] } });
  const shown = { ...run({
    [search("q=x", 1)]: [200, withNext(hidden, true)],
    [search("q=x", 2)]: [200, withNext(hidden, true)],
    [search("q=x", 3)]: [200, withNext(body.collection.items.slice(0, 1), true)],
  }) };
  const page = await shown.x.search("x", null);
  assert.equal(page.items.length, 1);
  assert.equal(page.nextCursor, "4");
  const all = run({ [search("q=x", 1)]: [200, withNext(hidden, true)], [search("q=x", 2)]: [200, withNext(hidden, true)], [search("q=x", 3)]: [200, withNext(hidden, true)] });
  const none = await all.x.search("x", null);
  assert.deepEqual(none.items, []);
  assert.equal(none.nextCursor, "4");
  assert.equal(all.log.length, 3);
});

test("hrefs that already hold %20 are not encoded twice", async () => {
  const id = "al worden_fixed";
  const asset = JSON.stringify({ collection: { items: [{ href: "http://images-assets.nasa.gov/video/al%20worden_fixed/al%20worden_fixed~large.mp4" }, { href: "http://images-assets.nasa.gov/video/al worden_fixed/al worden_fixed.srt" }] } });
  const { x } = run({ [byId(id)]: [200, fixture("item-video.json")], [API + "/asset/" + encodeURIComponent(id)]: [200, asset] });
  const s = await x.streams(id);
  assert.equal(s.streams[0].url, "https://images-assets.nasa.gov/video/al%20worden_fixed/al%20worden_fixed~large.mp4");
  assert.equal(s.subtitles[0].url, "https://images-assets.nasa.gov/video/al%20worden_fixed/al%20worden_fixed.srt");
});

test("detail reads the item and credits the creator", async () => {
  const { x } = run({ [byId("al worden_fixed")]: [200, fixture("item-video.json")] });
  const d = await x.detail("al worden_fixed");
  assert.equal(d.item.title, "Remembering Apollo 15 Astronaut Al Worden");
  assert.match(d.description, /^Remembering Apollo 15 Astronaut Al Worden/);
  assert.equal(d.category, "Apollo 15");
});

test("an unknown id is not found", async () => {
  const { x } = run({ [byId("nope")]: [200, JSON.stringify({ collection: { items: [] } })] });
  await assert.rejects(x.detail("nope"), /not found/);
  await assert.rejects(x.detail("a/b"), /bad item id/);
});

test("streams of a video: sizes best first, original last, captions", async () => {
  const id = "NDTV000908_Apollo_Digest_Series_Spacecraft for Apollo";
  const { x, missed } = run({ [byId(id)]: [200, wrap(id)], [API + "/asset/" + encodeURIComponent(id)]: [200, fixture("asset-video.json")] });
  const s = await x.streams(id);
  assert.deepEqual(missed, []);
  assert.deepEqual(s.streams.map((v) => v.label), ["Large", "Medium", "Small", "Mobile", "Original"]);
  assert.ok(s.streams.every((v) => v.kind === "progressive" && v.url.startsWith("https://images-assets.nasa.gov/video/") && !v.url.includes(" ")));
  assert.equal(s.subtitles[0].format, "srt");
  assert.match(s.subtitles[0].url, /%20for%20Apollo\.srt$/);
});

test("streams of audio are audio-only", async () => {
  const id = "Ep386_Moon_Material_Flammability";
  const { x } = run({ [byId(id)]: [200, wrap(id)], [API + "/asset/" + id]: [200, fixture("asset-audio.json")] });
  const s = await x.streams(id);
  assert.deepEqual(s.streams.map((v) => v.label), ["128 kbps MP3", "128 kbps AAC", "64 kbps AAC", "Original"]);
  assert.ok(s.streams.every((v) => v.kind === "audio-only"));
  assert.deepEqual(s.subtitles, []);
});

test("429 pauses the extension until Retry-After passes", async () => {
  const { x, log } = run({ [search("q=apollo")]: [429, "", { "retry-after": "120" }] });
  await assert.rejects(x.search("apollo", null), /try again in 120 s/);
  await assert.rejects(x.search("apollo", null), /try again in 1\d\d s/);
  assert.equal(log.length, 1);
});

test("resolveUrl knows images.nasa.gov item links", async () => {
  const { x } = run();
  assert.deepEqual(await x.resolveUrl("https://images.nasa.gov/details/al%20worden_fixed"), { kind: "item", id: "al worden_fixed" });
  assert.deepEqual(await x.resolveUrl("https://images.nasa.gov/details-Ep386_Moon_Material_Flammability"), { kind: "item", id: "Ep386_Moon_Material_Flammability" });
  assert.equal(await x.resolveUrl("https://example.com/details/x"), null);
});

test("markup in a description is stripped for good, nested or entity-encoded", async () => {
  const id = "al worden_fixed";
  const cases = { "<scr<script>ipt>alert(1)</scr</script>ipt>": "alert(1)", "&lt;script&gt;x&lt;/script&gt;": "x", "a <b>bold</b> &amp; b<br>c": "a bold & b\nc", "1 < 2": "1 < 2", "I <3 cats": "I <3 cats" };
  for (const [raw, want] of Object.entries(cases)) {
    const body = JSON.parse(fixture("item-video.json"));
    body.collection.items[0].data[0].description = raw;
    const { x } = run({ [byId(id)]: [200, JSON.stringify(body)] });
    const d = await x.detail(id);
    assert.equal(d.description.split("\n\nCredit:")[0], want);
    assert.ok(!/<script/i.test(d.description));
  }
});
