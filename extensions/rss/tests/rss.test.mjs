// Runs the bundled extension against hand-written feeds: two after the shape of real ones (a Podcasting 2.0 show and a publisher feed, with neutral content and example.org hosts)
// and small ones for shapes those lack (a Castopod-style video feed, other namespace prefixes, odd durations).
// The harness cannot pass the feed settings yet, so replay does not cover these; the exchanges live in tests/fixtures.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const code = (await build({ entryPoints: [new URL("../src/index.ts", import.meta.url).pathname], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const fixture = (n) => readFileSync(new URL("./fixtures/" + n, import.meta.url), "utf8");
const { version } = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
const UA = "tyba-official-extensions/" + version + " (rss)";

const PC20 = "https://feeds.example.org/podcasting.xml";
const PM = "https://feeds.example.org/news.xml";
const CHAPTERS = "https://chapters.example.org/EX-3.json";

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
  const one = run({ [PC20]: [200, fixture("podcasting.xml")] });
  assert.deepEqual(await one.x.feeds(), [{ id: PC20, title: "Example Podcasting Show" }]);
  const two = run({ [PC20]: [200, fixture("podcasting.xml")], [PM]: [200, fixture("news.xml")] }, { feed: PC20, more: PM });
  assert.deepEqual(await two.x.feeds(), [{ id: "latest", title: "Latest episodes" }, { id: PC20, title: "Example Podcasting Show" }, { id: PM, title: "Example News Hour" }]);
});

test("the feed becomes items with the show as creator, the request names the extension", async () => {
  const { x, log, missed } = run({ [PC20]: [200, fixture("podcasting.xml")] });
  const page = await x.feed(null, null);
  assert.deepEqual(missed, []);
  assert.equal(log.length, 1);
  assert.equal(log[0].headers["User-Agent"], UA);
  assert.equal(page.items.length, 3);
  assert.equal(page.nextCursor, null);
  assert.deepEqual(page.items[0], {
    id: ID(PC20, "EX-3"),
    type: "podcast",
    title: 'Episode 3: "Going Modal!"',
    url: "https://shows.example.org/podcasting/going-modal-3/",
    creator: { id: PC20, name: "Example Podcasting Show", avatar: "https://media.example.org/show.png" },
    thumbnail: "https://media.example.org/show.png",
    durationSeconds: 5718,
    publishedAtMillis: Date.parse("2026-12-04T20:45:40Z"),
    language: "en",
  });
});

test("entities are decoded once: in URLs, in plain text and in an HTML description", async () => {
  const { x } = run({ [PM]: [200, fixture("news.xml")] }, { feed: PM });
  const page = await x.feed(null, null);
  assert.equal(page.items[0].thumbnail, "https://images.example.org/ep3.jpg?s=1400&c=66&f=jpg");
  const id = page.items[0].id;
  const d = await x.detail(id);
  assert.equal(d.item.durationSeconds, 1297);
  assert.equal(d.description.split("\n")[0], "Today we look at a number & why it matters.");
  assert.doesNotMatch(d.description, /<[a-z]/);
  assert.match(d.description, /Our newsletter: Sign up/);
  assert.equal(d.category, "Business");
  assert.equal((await x.creator(PM)).description, "Every day, one story & the numbers behind it. Support public media.");
  const s = await x.streams(id);
  assert.equal(s.streams.length, 1);
  assert.equal(s.streams[0].kind, "audio-only");
  assert.equal(s.streams[0].mimeType, "audio/mpeg");
  assert.match(s.streams[0].url, /default\.mp3\?awEpisodeId=a72c922e-c027-44a2-8109-11a0ae7e5ad9&feed=xyz&t=podcast&size=20758427$/);
  assert.deepEqual(s.subtitles, []);
});

test("a plain-text description with an entity-looking text is not decoded a second time", async () => {
  const xml = castopod(ep(1, '<enclosure url="https://castopod.example/1.mp3" type="audio/mpeg"/><description>Use &amp;amp; for an ampersand</description>'));
  const { x } = run({ [CAS]: [200, xml] }, { feed: CAS });
  assert.equal((await x.detail(ID(CAS, "g-1"))).description, "Use &amp; for an ampersand");
});

test("detail reads podcast:chapters; streams offers an SRT transcript as a subtitle", async () => {
  const { x, missed } = run({ [PC20]: [200, fixture("podcasting.xml")], [CHAPTERS]: [200, fixture("chapters.json")] });
  const id = ID(PC20, "EX-3");
  const d = await x.detail(id);
  assert.deepEqual(missed, []);
  assert.equal(d.chapters.length, 5);
  assert.deepEqual(d.chapters[1], { title: "First topic", startSeconds: 95, thumbnail: null });
  const s = await x.streams(id);
  assert.deepEqual(s.subtitles, [{ url: "https://media.example.org/EX-3.srt", language: "en", label: "Transcript", format: "srt" }]);
  assert.equal(s.streams[0].url, "https://stats.example.org/e/media.example.org/EX-3.mp3");
  assert.deepEqual(s.playerHeaders, { "User-Agent": UA });
});

test("a chapters file that cannot be fetched does not fail detail", async () => {
  const { x } = run({ [PC20]: [200, fixture("podcasting.xml")] });
  const d = await x.detail(ID(PC20, "EX-3"));
  assert.equal(d.chapters, undefined);
  assert.equal(d.item.title, 'Episode 3: "Going Modal!"');
});

test("creator and uploads for a feed; an id from a feed that is not in the settings is refused", async () => {
  const { x } = run({ [PC20]: [200, fixture("podcasting.xml")] });
  const c = await x.creator(PC20);
  assert.equal(c.name, "Example Podcasting Show");
  assert.equal(c.url, "https://shows.example.org/podcasting/");
  assert.deepEqual(c.tags, ["News & Politics", "Technology"]);
  assert.equal((await x.uploads(PC20, null)).items.length, 3);
  await assert.rejects(x.creator("https://evil.example/feed.xml"), /not one of the feeds/);
  await assert.rejects(x.detail(ID("https://evil.example/feed.xml", "a")), /not one of the feeds/);
});

test("Latest merges the feeds newest first and skips one that fails", async () => {
  const both = run({ [PC20]: [200, fixture("podcasting.xml")], [PM]: [200, fixture("news.xml")] }, { feed: PC20, more: PM + " " + PC20 });
  const page = await both.x.feed(null, "latest");
  assert.equal(page.items.length, 6);
  const times = page.items.map((i) => i.publishedAtMillis);
  assert.deepEqual(times, [...times].sort((a, b) => b - a));
  assert.equal(both.log.length, 2); // the repeated address is read once

  const down = run({ [PC20]: [200, fixture("podcasting.xml")], [PM]: [503, ""] }, { feed: PC20, more: PM });
  assert.equal((await down.x.feed(null, "latest")).items.length, 3);
  assert.equal((await down.x.feeds())[2].title, "feeds.example.org");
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
  assert.doesNotMatch(d.description, /<\/?[A-Za-z]/);
  assert.doesNotMatch(d.description, /script/i);
  assert.match(d.description, /alert\(1\)/);
  assert.match(d.description, /1 > 0/);
});

test("no feed in the settings and a page that is not a feed say so", async () => {
  await assert.rejects(run({}, {}).x.feed(null, null), /add the address of a podcast feed/);
  await assert.rejects(run({ [PC20]: [200, "<html><body>Hi</body></html>"] }).x.feed(null, null), /not an RSS 2.0 feed/);
  assert.equal(await run({}, {}).x.resolveUrl(PC20), null);
});

test("a bad address in More feeds does not blank the others; it fails only in its own section", async () => {
  const { x } = run({ [PC20]: [200, fixture("podcasting.xml")] }, { feed: PC20, more: "ftp://x/y nonsense" });
  assert.deepEqual((await x.feeds()).map((s) => s.id), [PC20, "ftp://x/y", "nonsense"]);
  assert.equal((await x.feed(null, null)).items.length, 3);
  await assert.rejects(x.feed(null, "nonsense"), /nonsense is not a feed address/);
  await assert.rejects(x.creator("ftp://x/y"), /not a feed address/);
  const only = run({}, { feed: null, more: "nonsense" });
  await assert.rejects(only.x.feed(null, null), /not a feed address/);
  assert.deepEqual((await only.x.feeds()).map((s) => s.title), ["nonsense"]);
});

test("the first feed is stored without its query string; a pasted link matches either way, ids use the stored address", async () => {
  const stored = "https://feeds.example.org/feed.xml";
  const { x } = run({ [stored]: [200, fixture("podcasting.xml")] }, { feed: stored });
  assert.deepEqual(await x.resolveUrl("https://FEEDS.example.org/feed.xml?format=rss"), { kind: "creator", id: stored });
  assert.deepEqual(await x.resolveUrl(stored + "/"), { kind: "creator", id: stored });
  assert.equal((await x.feed(null, null)).items[0].id.startsWith(stored + "|"), true);
  // a feed under More feeds keeps its query, and a link without it is another address
  const q = "https://feeds.example.org/f?format=rss";
  const more = run({}, { feed: stored, more: q });
  assert.deepEqual(await more.x.resolveUrl(q), { kind: "creator", id: q });
  assert.equal(await more.x.resolveUrl("https://feeds.example.org/f"), null);
});

test("duplicate guids fall back to the enclosure address, and a repeated enclosure is one episode", async () => {
  const mp3 = (n) => '<enclosure url="https://castopod.example/' + n + '.mp3" type="audio/mpeg"/>';
  const xml = castopod('<item><title>A</title><guid>same</guid>' + mp3("a") + '</item><item><title>B</title><guid>same</guid>' + mp3("b") + '</item><item><title>B again</title><guid>same</guid>' + mp3("b") + '</item>');
  const { x } = run({ [CAS]: [200, xml] }, { feed: CAS });
  const page = await x.feed(null, null);
  assert.deepEqual(page.items.map((i) => i.title), ["A", "B"]);
  assert.equal(new Set(page.items.map((i) => i.id)).size, 2);
  assert.equal((await x.streams(page.items[1].id)).streams[0].url, "https://castopod.example/b.mp3");
});

test("the item type follows the enclosure: HLS with a video type is video, HLS without one is a podcast", async () => {
  const xml = castopod(
    ep(1, '<enclosure url="https://castopod.example/1/index.m3u8" type="video/mp4"/>') +
    ep(2, '<enclosure url="https://castopod.example/2/index.m3u8" type="application/x-mpegURL"/>') +
    ep(3, '<enclosure url="https://castopod.example/3.mp4?token=a&amp;b=c"/>'),
  );
  const { x } = run({ [CAS]: [200, xml] }, { feed: CAS });
  const byTitle = Object.fromEntries((await x.feed(null, null)).items.map((i) => [i.title, i]));
  assert.equal(byTitle["Ep 1"].type, "video");
  assert.equal(byTitle["Ep 2"].type, "podcast");
  assert.equal(byTitle["Ep 3"].type, "video");
  assert.equal((await x.streams(byTitle["Ep 1"].id)).streams[0].kind, "hls");
  assert.equal((await x.streams(byTitle["Ep 3"].id)).streams[0].kind, "progressive");
});

test("an enclosure address with a query string is read by its path", async () => {
  const xml = castopod(
    ep(1, '<enclosure url="https://castopod.example/dl?file=1.mp3&amp;sig=a" />') +
    ep(2, '<enclosure url="https://castopod.example/2.OPUS?x=1&amp;y=2"/>') +
    ep(3, '<enclosure url="https://castopod.example/3.OGG?x=1" type=""/>'),
  );
  const { x } = run({ [CAS]: [200, xml] }, { feed: CAS });
  const items = Object.fromEntries((await x.feed(null, null)).items.map((i) => [i.title, i]));
  // the first has only a query naming the file: the path "dl" says nothing, and no type means audio
  assert.equal((await x.streams(items["Ep 1"].id)).streams[0].kind, "audio-only");
  const s2 = (await x.streams(items["Ep 2"].id)).streams[0];
  assert.equal(s2.kind, "audio-only");
  assert.equal(s2.url, "https://castopod.example/2.OPUS?x=1&y=2");
  assert.equal((await x.streams(items["Ep 3"].id)).streams[0].kind, "audio-only");
});

test("unquoted attributes, valueless attributes and a bare self-closing tag parse", async () => {
  const xml = castopod('<item><title>Bare</title><guid isPermaLink=false>bare</guid><enclosure url=https://castopod.example/bare.mp3 type=audio/mpeg length=9/><it:duration>90</it:duration></item>');
  const { x } = run({ [CAS]: [200, xml] }, { feed: CAS });
  const page = await x.feed(null, null);
  assert.deepEqual(page.items.map((i) => [i.title, i.durationSeconds]), [["Bare", 90]]);
  assert.equal((await x.streams(page.items[0].id)).streams[0].url, "https://castopod.example/bare.mp3");
});

test("a prefix declared on an element, or redeclared for another namespace, still closes its tags", async () => {
  const xml = `<?xml version="1.0"?>
<rss version="2.0" xmlns:x="urn:other"><channel><title>Mixed</title><x:note>kept apart</x:note>
<item xmlns:x="http://www.itunes.com/dtds/podcast-1.0.dtd"><title>One</title><guid>one</guid><enclosure url="https://castopod.example/1.mp3" type="audio/mpeg"/><x:duration>61</x:duration></item>
<item xmlns:x="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:y="https://podcastindex.org/namespace/1.0"><title>Two</title><guid>two</guid><enclosure url="https://castopod.example/2.mp3" type="audio/mpeg"/><y:transcript url="https://castopod.example/2.vtt" type="text/vtt"></y:transcript><x:duration>62</x:duration></item>
</channel></rss>`;
  const { x } = run({ [CAS]: [200, xml] }, { feed: CAS });
  const items = (await x.feed(null, null)).items;
  assert.deepEqual(items.map((i) => [i.title, i.durationSeconds]), [["One", 61], ["Two", 62]]);
  assert.equal((await x.streams(items[1].id)).subtitles.length, 1);
});

test("an unclosed element does not swallow the rest of the feed", async () => {
  const xml = castopod('<item><title>Open<guid>g</guid><enclosure url="https://castopod.example/1.mp3" type="audio/mpeg"/></item>' + ep(2, '<enclosure url="https://castopod.example/2.mp3" type="audio/mpeg"/>'));
  const { x } = run({ [CAS]: [200, xml] }, { feed: CAS });
  assert.equal((await x.feed(null, null)).items.some((i) => i.title === "Ep 2"), true);
});

test("the cache serves a feed for two minutes, then asks again", async () => {
  const realNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const { x, log } = run({ [PC20]: [200, fixture("podcasting.xml")] });
    await x.feed(null, null);
    await x.detail(ID(PC20, "EX-3"));
    await x.creator(PC20);
    assert.equal(log.filter((l) => l.url === PC20).length, 1);
    now += 119_000;
    await x.feed(null, null);
    assert.equal(log.filter((l) => l.url === PC20).length, 1);
    now += 2_000;
    await x.feed(null, null);
    assert.equal(log.filter((l) => l.url === PC20).length, 2);
  } finally {
    Date.now = realNow;
  }
});

test("a failed feed is not asked again for 30 seconds", async () => {
  const realNow = Date.now;
  let now = 5_000_000;
  Date.now = () => now;
  try {
    const { x, log } = run({ [PC20]: [503, ""] });
    await assert.rejects(x.feed(null, null), /answered 503/);
    await assert.rejects(x.uploads(PC20, null), /answered 503/);
    assert.equal(log.length, 1);
    now += 31_000;
    await assert.rejects(x.feed(null, null), /answered 503/);
    assert.equal(log.length, 2);
  } finally {
    Date.now = realNow;
  }
});

test("the cache keeps at most 20 feeds, dropping the oldest", async () => {
  const urls = Array.from({ length: 22 }, (_, i) => "https://feeds.example.org/f" + i + ".xml");
  const table = Object.fromEntries(urls.map((u) => [u, [200, fixture("podcasting.xml")]]));
  const { x, log } = run(table, { feed: urls[0], more: urls.slice(1).join(" ") });
  for (const u of urls) await x.uploads(u, null);
  const before = log.length;
  await x.uploads(urls[21], null); // newest: cached
  assert.equal(log.length, before);
  await x.uploads(urls[0], null); // oldest: dropped, fetched again
  assert.equal(log.length, before + 1);
});

test("a redirect the host did not follow names its target", async () => {
  const { x } = run({ [PC20]: [301, "", { location: "https://new.example.org/feed.xml" }] });
  await assert.rejects(x.feed(null, null), /redirects to https:\/\/new\.example\.org\/feed\.xml; use the final address/);
});

test("a feed answered from another address (the host followed a redirect) parses like any other", async () => {
  const { x } = run({ [PC20]: [200, fixture("podcasting.xml")] });
  const page = await x.feed(null, null);
  assert.equal(page.items.length, 3);
  assert.equal(page.items[0].creator.id, PC20);
});
