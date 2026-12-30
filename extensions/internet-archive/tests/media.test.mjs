// Runs the bundled extension on films and recordings: responses trimmed from archive.org's scrape and metadata APIs (fetched 2026-12-09).
// Hand-made: the rights-only and the no-licence oldtimeradio items, and the nested-tag description (CodeQL: strip until stable).
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const fixture = (n) => readFileSync(new URL("./fixtures/" + n, import.meta.url), "utf8");
const json = (n) => JSON.parse(fixture(n));

const UA = "tyba-official-extensions/1.8.0 (internet-archive)";
const BASE = "https://archive.org/services/search/v1/scrape?q=";
const media = (collection, type, fields, sort, extra = "", cursor) =>
  BASE + encodeURIComponent(`collection:${collection} AND mediatype:${type} AND NOT access-restricted-item:true${extra}`) +
  `&fields=${fields}&count=100&sorts=${encodeURIComponent(sort)}` + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
const PRE = (sort = "downloads desc", cursor) => media("prelinger", "movies", "identifier,title,creator,date,licenseurl,mediatype,runtime,collection", sort, "", cursor);
const LIB = (sort = "downloads desc", extra = " AND language:(eng OR English)") => media("librivoxaudio", "audio", "identifier,creator,title,date,language,licenseurl,mediatype,runtime,collection", sort, extra);
const OTR_LICENCE = String.raw` AND (licenseurl:*publicdomain* OR licenseurl:*licenses\/by\/* OR licenseurl:*licenses\/by-sa\/* OR rights:"public domain")`;
const OTR = (sort = "downloads desc") => media("oldtimeradio", "audio", "identifier,title,date,creator,rights,licenseurl,mediatype,runtime,collection", sort, OTR_LICENCE);
const meta = (id) => "https://archive.org/metadata/" + id;

function run(table = {}, opts = {}) {
  const log = [];
  const missed = [];
  const kv = new Map();
  globalThis.readingLanguages = "langs" in opts ? opts.langs : ["en-US"];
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

test("feeds list the book feeds and one popular and one recent feed per collection", async () => {
  const { x } = run();
  const f = await x.feeds();
  assert.deepEqual(f.map((s) => s.id), ["popular", "recent", "prelinger", "prelinger-recent", "librivox", "librivox-recent", "oldtimeradio", "oldtimeradio-recent", "netlabels", "netlabels-recent"]);
  // each feed names its own type, so one extension fills the Books, Videos, Audiobooks and Music tabs
  assert.deepEqual(Object.fromEntries(f.map((s) => [s.id, s.type])), {
    popular: "book", recent: "book", prelinger: "video", "prelinger-recent": "video", librivox: "audiobook", "librivox-recent": "audiobook", oldtimeradio: "music", "oldtimeradio-recent": "music", netlabels: "music", "netlabels-recent": "music",
  });
  assert.deepEqual((await x.feeds("films")).map((s) => s.id), ["prelinger", "prelinger-recent"]);
  assert.deepEqual((await x.feeds("books")).map((s) => s.id), ["popular", "recent"]);
});

test("the Prelinger feed lists films with duration, creator and a cursor, sorted by downloads", async () => {
  const { x, log, missed } = run({ [PRE()]: [200, fixture("feed-prelinger.json")] });
  const page = await x.feed(null, "prelinger");
  assert.deepEqual(missed, []);
  assert.equal(log[0].headers["user-agent"], UA);
  assert.equal(page.items.length, 4);
  assert.deepEqual(page.items[0], {
    id: "AboutBan1935", type: "video", kind: "work", title: "About Bananas", url: "https://archive.org/details/AboutBan1935",
    thumbnail: "https://archive.org/services/img/AboutBan1935", creator: { id: "Castle Films", name: "Castle Films" },
    durationSeconds: 663, publishedAtMillis: Date.UTC(1935, 0, 1), language: null,
  });
  assert.equal(page.items[3].creator, null);
  assert.equal(page.nextCursor, json("feed-prelinger.json").cursor);
});

test("the recent feed sorts by publicdate and passes the cursor on", async () => {
  const cur = json("feed-prelinger.json").cursor;
  const { x, missed } = run({ [PRE("publicdate desc", cur)]: [200, fixture("feed-prelinger.json")] });
  await x.feed(cur, "prelinger-recent");
  assert.deepEqual(missed, []);
});

test("the LibriVox feed is audiobook items filtered to the reading languages", async () => {
  const { x, missed } = run({ [LIB()]: [200, fixture("feed-librivox.json")] });
  const page = await x.feed(null, "librivox");
  assert.deepEqual(missed, []);
  assert.deepEqual(page.items.map((i) => i.id), ["art_of_war_librivox", "alice_in_wonderland_librivox", "tom_sawyer_librivox", "adventures_holmes"]);
  assert.equal(page.items[0].type, "audiobook");
  assert.equal(page.items[0].durationSeconds, 4334);
  assert.equal(page.items[0].language, "en");
  const none = run({ [LIB("downloads desc", "")]: [200, fixture("feed-librivox.json")] }, { langs: [] });
  await none.x.feed(null, "librivox");
  assert.deepEqual(none.missed, []);
});

test("every source asks with its own field list (the scrape cache ignores q for sorted requests)", () => {
  const urls = [PRE(), LIB(), OTR()].map((u) => /fields=([^&]*)/.exec(u)[1]);
  assert.equal(new Set(urls).size, 3);
});

test("oldtimeradio keeps open licences and public-domain notes, drops NC/ND and unlicensed items", async () => {
  const body = json("feed-otr.json");
  body.items.push(
    { identifier: "rights-only", title: "R", mediatype: "audio", collection: ["oldtimeradio"], rights: "This is in the Public Domain" },
    { identifier: "no-licence", title: "N", mediatype: "audio", collection: ["oldtimeradio"] },
    { identifier: "by-sa", title: "S", mediatype: "audio", collection: ["oldtimeradio"], licenseurl: "https://creativecommons.org/licenses/by-sa/4.0/" },
    { identifier: "by-nc-nd", title: "X", mediatype: "audio", collection: ["oldtimeradio"], licenseurl: "http://creativecommons.org/licenses/by-nc-nd/4.0/", rights: "public domain" },
    { identifier: "mark", title: "M", mediatype: "audio", collection: ["oldtimeradio"], licenseurl: "http://creativecommons.org/publicdomain/mark/1.0/" },
    { identifier: "movie", title: "V", mediatype: "movies", collection: ["oldtimeradio"], licenseurl: "http://creativecommons.org/publicdomain/zero/1.0/" },
  );
  const { x, log } = run({ [OTR()]: [200, JSON.stringify(body)] });
  const page = await x.feed(null, "oldtimeradio");
  assert.equal(new URL(log[0].url).searchParams.get("q"),
    "collection:oldtimeradio AND mediatype:audio AND NOT access-restricted-item:true" + OTR_LICENCE);
  assert.deepEqual(page.items.map((i) => i.id), ["Dragnet_OTR", "rights-only", "by-sa", "mark"]);
});

test("Prelinger and LibriVox drop NC/ND and unknown licences but keep items that declare none", async () => {
  const body = json("feed-prelinger.json");
  body.items.push(
    { identifier: "nc", title: "N", mediatype: "movies", collection: ["prelinger"], licenseurl: "https://creativecommons.org/licenses/by-nc/3.0/" },
    { identifier: "odd", title: "O", mediatype: "movies", collection: ["prelinger"], licenseurl: "https://example.com/terms" },
    { identifier: "none", title: "Y", mediatype: "movies", collection: ["prelinger"] },
  );
  const { x } = run({ [PRE()]: [200, JSON.stringify(body)] });
  const ids = (await x.feed(null, "prelinger")).items.map((i) => i.id);
  assert.ok(ids.includes("none") && !ids.includes("nc"));
});

test("detail of a film is built from its metadata and needs an MP4 or OGV", async () => {
  const { x } = run({ [meta("AboutBan1935")]: [200, fixture("metadata-prelinger.json")] });
  const d = await x.detail("AboutBan1935");
  assert.equal(d.item.type, "video");
  assert.equal(d.item.kind, "work");
  assert.equal(d.item.title, "About Bananas");
  assert.match(d.description, /banana industry/);
  assert.equal(d.category, "Agriculture");
  assert.equal(d.year, 1935);
  assert.deepEqual(d.genres, ["Agriculture", "Central America"]);
  assert.equal(d.parts, undefined);
  const bare = json("metadata-prelinger.json");
  bare.files = [];
  const empty = run({ [meta("AboutBan1935")]: [200, JSON.stringify(bare)] });
  await assert.rejects(() => empty.x.detail("AboutBan1935"), /no MP4 or OGV/);
});

test("video streams are progressive MP4 first, tallest first, then OGV, from /download/", async () => {
  const { x } = run({ [meta("AboutBan1935")]: [200, fixture("metadata-prelinger.json")] });
  const s = await x.streams("AboutBan1935");
  assert.deepEqual(s.streams.map((v) => [v.url, v.mimeType, v.height, v.kind]), [
    ["https://archive.org/download/AboutBan1935/AboutBan1935.mp4", "video/mp4", 480, "progressive"],
    ["https://archive.org/download/AboutBan1935/AboutBan1935_512kb.mp4", "video/mp4", 240, "progressive"],
    ["https://archive.org/download/AboutBan1935/AboutBan1935.ogv", "video/ogg", 304, "progressive"],
  ]);
  assert.equal(s.playerHeaders["user-agent"], UA);
  assert.equal(s.subtitles, undefined);
});

test("a film's non-empty srt and vtt files are returned as subtitles", async () => {
  const body = json("metadata-prelinger.json");
  body.files.push(
    { name: "AboutBan1935.asr.srt", format: "SubRip", size: "0" },
    { name: "penneys_toys.asr.srt", format: "SubRip", size: "319" },
    { name: "penneys_toys.asr.vtt", format: "Web Video Text Tracks", size: "478" },
  );
  const { x } = run({ [meta("AboutBan1935")]: [200, JSON.stringify(body)] });
  const s = await x.streams("AboutBan1935");
  assert.deepEqual(s.subtitles.map((t) => [t.url, t.format, t.auto]), [
    ["https://archive.org/download/AboutBan1935/penneys_toys.asr.vtt", "vtt", true],
    ["https://archive.org/download/AboutBan1935/penneys_toys.asr.srt", "srt", true],
  ]);
});

test("a LibriVox audiobook is a list of MP3 chapters in order, one format only", async () => {
  const { x } = run({ [meta("art_of_war_librivox")]: [200, fixture("metadata-librivox.json")] });
  const d = await x.detail("art_of_war_librivox");
  assert.equal(d.item.type, "audiobook");
  assert.equal(d.item.kind, undefined);
  assert.equal(d.category, "Literature");
  assert.equal(d.partsKind, "parts");
  assert.deepEqual(d.parts.map((p) => p.id), [
    "art_of_war_librivox/art_of_war_01-02_sun_tzu.mp3",
    "art_of_war_librivox/art_of_war_03-04_sun_tzu.mp3",
    "art_of_war_librivox/art_of_war_05-06_sun_tzu.mp3",
    "art_of_war_librivox/art_of_war_07-08_sun_tzu.mp3",
  ]);
  assert.equal(d.parts[0].title, "1 Laying Plans - 2 Waging War");
  assert.equal(d.parts[0].durationSeconds, 507);
});

test("a part is checked against the item's metadata before it gets a URL", async () => {
  const table = { [meta("art_of_war_librivox")]: [200, fixture("metadata-librivox.json")] };
  const { x, log } = run(table);
  const s = await x.streams("art_of_war_librivox/art_of_war_01-02_sun_tzu.mp3");
  assert.equal(log.length, 1);
  assert.deepEqual(s.streams, [{ url: "https://archive.org/download/art_of_war_librivox/art_of_war_01-02_sun_tzu.mp3", kind: "audio-only", mimeType: "audio/mpeg" }]);
  for (const bad of ["art_of_war_librivox/not_listed.mp3", "art_of_war_librivox/art_of_war_01-02_sun_tzu_64kb.mp3", "art_of_war_librivox/../etc.mp3"]) await assert.rejects(() => run(table).x.streams(bad), /unknown part/);
  for (const bad of ["/a.mp3", "bad id/a.mp3"]) await assert.rejects(() => run(table).x.streams(bad));
  const other = json("metadata-librivox.json");
  other.metadata.collection = ["opensource_audio"];
  await assert.rejects(() => run({ [meta("art_of_war_librivox")]: [200, JSON.stringify(other)] }).x.streams("art_of_war_librivox/art_of_war_01-02_sun_tzu.mp3"), /not an open/);
  const film = run({ [meta("AboutBan1935")]: [200, fixture("metadata-prelinger.json")] });
  await assert.rejects(() => film.x.streams("AboutBan1935/AboutBan1935.mp4"), /unknown part/);
});

test("an item that is not in the source's collection is dropped from its feed", async () => {
  const body = json("feed-prelinger.json");
  body.items.push({ identifier: "foreign", title: "F", mediatype: "movies", licenseurl: "http://creativecommons.org/publicdomain/zero/1.0/", collection: ["opensource_movies"] }, { identifier: "nocoll", title: "G", mediatype: "movies" });
  const { x } = run({ [PRE()]: [200, JSON.stringify(body)] });
  assert.deepEqual((await x.feed(null, "prelinger")).items.map((i) => i.id), ["AboutBan1935", "Doctorin1946", "HealthYo1953", "FromtheG1954"]);
});

test("search on a media source asks that collection, and netlabels drops items with no open licence", async () => {
  const films = BASE + encodeURIComponent("collection:prelinger AND mediatype:movies AND NOT access-restricted-item:true AND (banana)") +
    "&fields=identifier,title,creator,date,licenseurl,mediatype,runtime,collection&count=100";
  const labels = BASE + encodeURIComponent("collection:netlabels AND mediatype:audio AND NOT access-restricted-item:true" + OTR_LICENCE + " AND (wallbient)") +
    "&fields=identifier,creator,title,date,licenseurl,mediatype,runtime,collection&count=100";
  const body = { items: [
    { identifier: "open-album", title: "Open", mediatype: "audio", collection: ["netlabels"], licenseurl: "https://creativecommons.org/licenses/by-sa/4.0/" },
    { identifier: "nc-album", title: "NC", mediatype: "audio", collection: ["netlabels"], licenseurl: "https://creativecommons.org/licenses/by-nc/3.0/" },
    { identifier: "bare-album", title: "Bare", mediatype: "audio", collection: ["netlabels"] },
  ] };
  const { x, missed } = run({ [films]: [200, fixture("feed-prelinger.json")], [labels]: [200, JSON.stringify(body)] });
  assert.ok((await x.search("banana", null, "films")).items.length > 0);
  assert.deepEqual((await x.search("wallbient", null, "netlabels")).items.map((i) => i.id), ["open-album"]);
  assert.deepEqual(missed, []);
});

test("an unknown feed id throws before any request", async () => {
  const { x, log } = run();
  await assert.rejects(() => x.feed(null, "nope"), /unknown feed/);
  assert.deepEqual(log, []);
});

test("an item's language is read from a MARC code, an English name or a list of them", async () => {
  const body = { items: ["eng", "English", ["fre", "French"], "klingon", undefined].map((language, i) => ({ identifier: "l" + i, title: "L", mediatype: "audio", language, collection: ["librivoxaudio"] })) };
  const { x } = run({ [LIB()]: [200, JSON.stringify(body)] });
  assert.deepEqual((await x.feed(null, "librivox")).items.map((i) => i.language), ["en", "en", "fr", null, null]);
});

test("without a preferred format the MP3 format with the most files plays", async () => {
  const files = [
    { name: "a.mp3", format: "56Kbps MP3" }, { name: "b.mp3", format: "56Kbps MP3" }, { name: "c.mp3", format: "96Kbps MP3" },
    { name: "x.ogg", format: "Ogg Vorbis" }, { name: "p.mp3", format: "56Kbps MP3", private: "true" },
  ];
  const meta1 = { metadata: { identifier: "odd", title: "O", mediatype: "audio", collection: ["oldtimeradio"], licenseurl: "http://creativecommons.org/licenses/by/4.0/" }, files };
  const { x } = run({ [meta("odd")]: [200, JSON.stringify(meta1)] });
  assert.deepEqual((await x.detail("odd")).parts.map((p) => p.id), ["odd/a.mp3", "odd/b.mp3"]);
});

test("an oldtimeradio item with 32Kbps MP3 plays, and its licence is checked on the metadata too", async () => {
  const { x } = run({ [meta("Dragnet_OTR")]: [200, fixture("metadata-otr.json")] });
  const d = await x.detail("Dragnet_OTR");
  assert.equal(d.parts.length, 3);
  const nc = json("metadata-otr.json");
  nc.metadata.licenseurl = "http://creativecommons.org/licenses/by-nc-nd/2.5/";
  const closed = run({ [meta("Dragnet_OTR")]: [200, JSON.stringify(nc)] });
  await assert.rejects(() => closed.x.detail("Dragnet_OTR"), /not an open/);
  await assert.rejects(() => closed.x.streams("Dragnet_OTR"), /not an open/);
});

test("an item outside the curated collections is refused", async () => {
  const other = json("metadata-prelinger.json");
  other.metadata.collection = ["opensource_movies"];
  const { x } = run({ [meta("AboutBan1935")]: [200, JSON.stringify(other)] });
  await assert.rejects(() => x.detail("AboutBan1935"), /not an open/);
});

test("a 429 on a media feed pauses the extension until Retry-After passes", async () => {
  const { x, kv } = run({ [PRE()]: [429, "", { "retry-after": "120" }] });
  await assert.rejects(() => x.feed(null, "prelinger"), /try again in 120 s/);
  assert.ok(Number(kv.get("backoffUntil")) > Date.now());
  await assert.rejects(() => x.feed(null, "prelinger"), /asks to wait/);
});

test("descriptions lose nested tags and keep text like 1 < 2", async () => {
  const bad = json("metadata-prelinger.json");
  bad.metadata.description = "<scr<script>ipt>alert(1)</scr</script>ipt> <b>bold</b> a &amp; b &lt;i&gt; 1 < 2 I <3 cats";
  const { x } = run({ [meta("AboutBan1935")]: [200, JSON.stringify(bad)] });
  const d = await x.detail("AboutBan1935");
  assert.equal(d.description, "alert(1) bold a & b <i> 1 < 2 I <3 cats");
});

test("media details clean item titles and remove catalogue and digitization paragraphs", async () => {
  const film = json("metadata-prelinger.json");
  film.metadata.title = "Banana Harvest, The [videorecording] ;";
  const catalogue = [
    "212 p. 18 cm",
    "2 volumes ; 24 cm",
    "56 pages, [3], 60-88 leaves : 22 cm",
    "Book digitized by Google from the library collection.",
    "Digitized by the archive.",
  ];
  const long = "A description of how the growers sorted the fruit and packed it for shipment, with a close-up of the ruler used to measure the fruit at 18 cm.";
  film.metadata.description = [
    "<p>A film about harvesting bananas.</p><p>212 p. 18 cm</p><p>Includes footage of packing.</p>",
    ...catalogue.slice(1),
    long,
  ];
  const url = meta("AboutBan1935");
  const { x } = run({ [url]: [200, JSON.stringify(film)] });
  const d = await x.detail("AboutBan1935");
  assert.equal(d.item.title, "The Banana Harvest");
  assert.equal(d.description, "A film about harvesting bananas.\n\nIncludes footage of packing.\n\n" + long);

  film.metadata.description = catalogue;
  const empty = run({ [url]: [200, JSON.stringify(film)] });
  assert.equal((await empty.x.detail("AboutBan1935")).description, null);
});
