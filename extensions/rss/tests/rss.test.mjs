// Runs the bundled extension against feeds trimmed from live ones (Podcasting 2.0 at feeds.podcastindex.org and NPR's Planet Money, fetched once on 2026-12-09)
// plus small hand-written feeds for the shapes those two lack (a Castopod-style video feed, other namespace prefixes, odd durations).
// The harness cannot pass the feed settings yet, so replay does not cover these; the exchanges live in tests/fixtures.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const code = (await build({ entryPoints: [new URL("../src/index.ts", import.meta.url).pathname], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const fixture = (n) => readFileSync(new URL("./fixtures/" + n, import.meta.url), "utf8");
const { version } = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
const UA = "tyba-official-extensions/" + version + " (rss)";

const PC20 = "https://feeds.podcastindex.org/pc20.xml";
const PM = "https://feeds.npr.org/510289/podcast.xml";
const CHAPTERS = "https://reflex.livewire.io/chapters/podcast/917393e3-1b1e-5cef-ace4-edaa54e1f810/item/PC20-279/chapters/https://files.curry.com/PC20-279-Chapters.json";

/** Answers http from a URL -> [status, body, headers?] table; anything else is a 404 listed in "missed". */
function run(table, settingValues = { feed: PC20 }) {
  const log = [];
  const missed = [];
  globalThis.settings = { get: (k) => settingValues[k] ?? null };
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
  return { x: globalThis.extension, log, missed };
}

const ID = (feed, guid) => feed + "|" + encodeURIComponent(guid);

test("a single feed is one Browse section titled by the show; several add a merged Latest section", async () => {
  const one = run({ [PC20]: [200, fixture("pc20.xml")] });
  assert.deepEqual(await one.x.feeds(), [{ id: PC20, title: "Podcasting 2.0" }]);
  const two = run({ [PC20]: [200, fixture("pc20.xml")], [PM]: [200, fixture("planet-money.xml")] }, { feed: PC20, more: PM });
  assert.deepEqual(await two.x.feeds(), [{ id: "latest", title: "Latest episodes" }, { id: PC20, title: "Podcasting 2.0" }, { id: PM, title: "Planet Money" }]);
});

test("the feed becomes items with the show as creator, the request names the extension", async () => {
  const { x, log, missed } = run({ [PC20]: [200, fixture("pc20.xml")] });
  const page = await x.feed(null, null);
  assert.deepEqual(missed, []);
  assert.equal(log.length, 1);
  assert.equal(log[0].headers["User-Agent"], UA);
  assert.equal(page.items.length, 3);
  assert.equal(page.nextCursor, null);
  assert.deepEqual(page.items[0], {
    id: ID(PC20, "PC20-279"),
    type: "podcast",
    title: 'Episode 279: "Going Modal!"',
    url: "https://www.podpage.com/podcasting-20/going-modal/",
    creator: { id: PC20, name: "Podcasting 2.0", avatar: "https://noagendaassets.com/enc/1684513486.722_pcifeedimage.png" },
    thumbnail: "https://noagendaassets.com/enc/1684513486.722_pcifeedimage.png",
    durationSeconds: 5718,
    publishedAtMillis: Date.parse("2026-12-04T20:45:40Z"),
    language: "en",
  });
});

test("XML entities in enclosure and image URLs are decoded and the HTML description becomes plain text", async () => {
  const { x } = run({ [PM]: [200, fixture("planet-money.xml")] }, { feed: PM });
  const page = await x.feed(null, null);
  assert.equal(page.items[0].thumbnail.startsWith("https://npr.brightspotcdn.com/"), true);
  const id = page.items[0].id;
  const d = await x.detail(id);
  assert.equal(d.item.durationSeconds, 1297);
  assert.match(d.description, /^There is a number that rules our economic lives/);
  assert.doesNotMatch(d.description, /<[a-z]/);
  assert.equal(d.category, "Business");
  const s = await x.streams(id);
  assert.equal(s.streams.length, 1);
  assert.equal(s.streams[0].kind, "audio-only");
  assert.equal(s.streams[0].mimeType, "audio/mpeg");
  assert.match(s.streams[0].url, /awEpisodeId=a72c922e-c027-44a2-8109-11a0ae7e5ad9&feed=hvWWWzRv&t=podcast/);
  assert.doesNotMatch(s.streams[0].url, /&amp;/);
  assert.deepEqual(s.subtitles, []);
});

test("detail reads podcast:chapters; streams offers an SRT transcript as a subtitle", async () => {
  const { x, missed } = run({ [PC20]: [200, fixture("pc20.xml")], [CHAPTERS]: [200, fixture("chapters.json")] });
  const id = ID(PC20, "PC20-279");
  const d = await x.detail(id);
  assert.deepEqual(missed, []);
  assert.equal(d.chapters.length, 5);
  assert.deepEqual(d.chapters[1], { title: "CurryCaster: 500 Copies, Five Donors", startSeconds: 95, thumbnail: null });
  const s = await x.streams(id);
  assert.deepEqual(s.subtitles, [{ url: "https://files.curry.com/PC20-279-Captions.srt", language: "en", label: "Transcript", format: "srt" }]);
  assert.equal(s.streams[0].url, "https://op3.dev/e/files.curry.com/PC20-279-2026-12-04-Final.mp3");
  assert.deepEqual(s.playerHeaders, { "User-Agent": UA });
});

test("a chapters file that cannot be fetched does not fail detail", async () => {
  const { x } = run({ [PC20]: [200, fixture("pc20.xml")] });
  const d = await x.detail(ID(PC20, "PC20-279"));
  assert.equal(d.chapters, undefined);
  assert.equal(d.item.title, 'Episode 279: "Going Modal!"');
});

test("creator and uploads for a feed; an id from a feed that is not in the settings is refused", async () => {
  const { x } = run({ [PC20]: [200, fixture("pc20.xml")] });
  const c = await x.creator(PC20);
  assert.equal(c.name, "Podcasting 2.0");
  assert.equal(c.url, "http://podcastindex.org");
  assert.deepEqual(c.tags, ["News & Politics", "Technology"]);
  assert.equal((await x.uploads(PC20, null)).items.length, 3);
  await assert.rejects(x.creator("https://evil.example/feed.xml"), /not one of the feeds/);
  await assert.rejects(x.detail(ID("https://evil.example/feed.xml", "a")), /not one of the feeds/);
});

test("Latest merges the feeds newest first and skips one that fails", async () => {
  const both = run({ [PC20]: [200, fixture("pc20.xml")], [PM]: [200, fixture("planet-money.xml")] }, { feed: PC20, more: PM + " " + PC20 });
  const page = await both.x.feed(null, "latest");
  assert.equal(page.items.length, 6);
  const times = page.items.map((i) => i.publishedAtMillis);
  assert.deepEqual(times, [...times].sort((a, b) => b - a));
  assert.equal(both.log.length, 2); // the repeated address is read once

  const down = run({ [PC20]: [200, fixture("pc20.xml")], [PM]: [503, ""] }, { feed: PC20, more: PM });
  assert.equal((await down.x.feed(null, "latest")).items.length, 3);
  assert.equal((await down.x.feeds())[2].title, "feeds.npr.org");
  await assert.rejects(down.x.feed(null, PM), /answered 503/);
});

test("a rate limit names the retry delay", async () => {
  const { x } = run({ [PC20]: [429, "", { "retry-after": "30" }] });
  await assert.rejects(x.feed(null, null), /rate limiting.*retry in 30 s/);
});

const castopod = (items) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:it="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:pc="https://podcastindex.org/namespace/1.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
  <atom:link href="https://castopod.example/@show/feed.xml" rel="self" type="application/rss+xml"/>
  <title>Show &amp; Tell</title>
  <link>https://castopod.example/@show</link>
  <description>A show &lt;b&gt;about&lt;/b&gt; things</description>
  <language>pt-BR</language>
  <it:image href="https://castopod.example/media/show.jpg"/>
  <it:category text="Arts"><it:category text="Design"/></it:category>
  ${items}
</channel>
</rss>`;
const ep = (n, extra = "") => `<item><title>Ep ${n}</title><guid isPermaLink="false">g-${n}</guid><pubDate>Mon, 0${(n % 9) + 1} Nov 2026 10:00:00 GMT</pubDate>${extra}</item>`;
const CAS = "https://castopod.example/@show/feed.xml";

test("a feed using other namespace prefixes, mm:ss durations and a video enclosure; entries without an enclosure are dropped", async () => {
  const xml = castopod(
    ep(1, '<enclosure url="https://castopod.example/media/1.mp4" type="video/mp4" length="1"/><it:duration>12:34</it:duration><pc:transcript url="https://castopod.example/t1.vtt" type="text/vtt" language="pt-BR"/><pc:transcript url="https://castopod.example/t1.html" type="text/html"/>') +
    ep(2, "<it:duration>1:02:03</it:duration>") +
    ep(3, '<enclosure url="https://castopod.example/media/3.mp3" type="audio/mpeg"/><it:duration>not a time</it:duration>'),
  );
  const { x } = run({ [CAS]: [200, xml] }, { feed: CAS });
  const page = await x.feed(null, null);
  assert.deepEqual(page.items.map((i) => [i.title, i.type, i.durationSeconds, i.language]), [["Ep 3", "podcast", null, "pt-BR"], ["Ep 1", "video", 754, "pt-BR"]]);
  assert.equal(page.items[1].creator.name, "Show & Tell");
  assert.equal(page.items[1].thumbnail, "https://castopod.example/media/show.jpg");
  const s = await x.streams(ID(CAS, "g-1"));
  assert.equal(s.streams[0].kind, "progressive");
  assert.deepEqual(s.subtitles, [{ url: "https://castopod.example/t1.vtt", language: "pt-BR", label: "Transcript", format: "vtt" }]);
  assert.deepEqual((await x.creator(CAS)).tags, ["Arts", "Design"]);
});

test("HLS and alternate enclosures are offered; a non-media enclosure is refused", async () => {
  const xml = castopod(
    ep(1, '<enclosure url="https://castopod.example/1.mp3" type="audio/mpeg"/><pc:alternateEnclosure type="application/x-mpegURL" title="Live HLS"><pc:source uri="https://castopod.example/1/index.m3u8"/></pc:alternateEnclosure><pc:alternateEnclosure type="video/mp4" height="720"><pc:source uri="https://castopod.example/1.mp4"/></pc:alternateEnclosure>') +
    ep(2, '<enclosure url="https://castopod.example/2.pdf" type="application/pdf"/>'),
  );
  const { x } = run({ [CAS]: [200, xml] }, { feed: CAS });
  const s = await x.streams(ID(CAS, "g-1"));
  assert.deepEqual(s.streams.map((t) => [t.kind, t.height ?? null]), [["audio-only", null], ["hls", null], ["progressive", 720]]);
  await assert.rejects(x.streams(ID(CAS, "g-2")), /not audio or video/);
});

test("a long feed pages 30 at a time by offset", async () => {
  const items = Array.from({ length: 35 }, (_, i) => ep(i + 1, '<enclosure url="https://castopod.example/' + i + '.mp3" type="audio/mpeg"/>')).join("");
  const { x } = run({ [CAS]: [200, castopod(items)] }, { feed: CAS });
  const first = await x.uploads(CAS, null);
  assert.equal(first.items.length, 30);
  assert.equal(first.nextCursor, "30");
  const second = await x.uploads(CAS, "30");
  assert.equal(second.items.length, 5);
  assert.equal(second.nextCursor, null);
});

test("resolveUrl claims only a feed from the settings", async () => {
  const { x } = run({}, { feed: PC20, more: CAS });
  assert.deepEqual(await x.resolveUrl(CAS + "/"), { kind: "creator", id: CAS });
  assert.equal(await x.resolveUrl("https://example.org/other.xml"), null);
});

test("nested markup in a description does not survive tag stripping", async () => {
  const xml = castopod(ep(1, '<enclosure url="https://castopod.example/1.mp3" type="audio/mpeg"/><description><![CDATA[a <scr<script>ipt>alert(1)</scr</script>ipt> b <<b>b>x</b> 1 > 0]]></description>'));
  const { x } = run({ [CAS]: [200, xml] }, { feed: CAS });
  const d = await x.detail(ID(CAS, "g-1"));
  assert.doesNotMatch(d.description, /[<>]/);
  assert.doesNotMatch(d.description, /script/i);
  assert.match(d.description, /alert\(1\)/);
});

test("no feed in the settings, a bad address and a page that is not a feed all say so", async () => {
  await assert.rejects(run({}, {}).x.feed(null, null), /add the address of a podcast feed/);
  await assert.rejects(run({}, { feed: PC20, more: "ftp://x/y" }).x.feed(null, null), /not a feed address/);
  await assert.rejects(run({ [PC20]: [200, "<html><body>Hi</body></html>"] }).x.feed(null, null), /not an RSS 2.0 feed/);
  assert.equal(await run({}, {}).x.resolveUrl(PC20), null);
});
