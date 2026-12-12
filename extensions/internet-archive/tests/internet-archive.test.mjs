// Runs the bundled extension against responses trimmed from archive.org's scrape and metadata APIs (fetched 2026-11-30).
// The uploader-licensed item in scrape.json is hand-made: it must be dropped, as must the cursor value's origin (the real query had no next page).
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const fixture = (n) => readFileSync(new URL("./fixtures/" + n, import.meta.url), "utf8");

const UA = "tyba-official-extensions/1.2.0 (internet-archive)";
const OPEN =
  "mediatype:texts AND format:EPUB AND NOT access-restricted-item:true AND NOT collection:(inlibrary OR printdisabled OR lendinglibrary) AND (possible-copyright-status:NOT_IN_COPYRIGHT OR collection:americana)";
const FIELDS = "identifier,title,creator,date,language,licenseurl,possible-copyright-status,collection";
const scrape = (q, { sort, cursor } = {}) =>
  "https://archive.org/services/search/v1/scrape?q=" + encodeURIComponent(q) + "&fields=" + FIELDS + "&count=100" +
  (sort ? "&sorts=" + encodeURIComponent(sort) : "") + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
const EN = OPEN + " AND language:(eng OR English)";
const SEARCH = scrape(EN + " AND (alice wonderland)");
const CURSOR = "W3sic29ydCI6IlRFU1RDVVJTT1IifV0=";
const meta = (id) => "https://archive.org/metadata/" + id;

/** Answers http from a URL -> [status, body, headers?] table; anything else is a 404 listed in "missed". */
function run(table = {}, opts = {}) {
  const langs = "langs" in opts ? opts.langs : ["en-US"];
  const log = [];
  const missed = [];
  const kv = new Map();
  globalThis.readingLanguages = langs;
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

test("search builds the scrape URL with the open filter and the reading-language clause", async () => {
  const { x, log, missed } = run({ [SEARCH]: [200, fixture("scrape.json")] });
  await x.search("  alice wonderland ", null);
  assert.deepEqual(missed, []);
  assert.equal(log[0].url, SEARCH);
  assert.ok(!log[0].url.includes("sorts="));
});

test("without known reading languages there is no language clause", async () => {
  const url = scrape(OPEN + " AND (alice)");
  for (const langs of [undefined, ["xx", "tlh"], []]) {
    const { x, missed } = run({ [url]: [200, fixture("scrape.json")] }, { langs });
    await x.search("alice", null);
    assert.deepEqual(missed, []);
  }
});

test("several reading languages are all in the clause, codes and names", async () => {
  const url = scrape(OPEN + " AND language:(eng OR English OR por OR Portuguese) AND (alice)");
  const { x, missed } = run({ [url]: [200, fixture("scrape.json")] }, { langs: ["en", "pt-BR", "xx"] });
  await x.search("alice", null);
  assert.deepEqual(missed, []);
});

test("listing drops the uploader-licensed item, prettifies creators and keeps IA's cursor", async () => {
  const { x } = run({ [SEARCH]: [200, fixture("scrape.json")] });
  const page = await x.search("alice wonderland", null);
  assert.deepEqual(page.items.map((i) => i.id), ["aliceinsponsorla00nati", "aliceinwonderlan00carriala", "aliceinwonderlan00dela", "aliceinwonderlan00delarich"]);
  assert.deepEqual(page.items[1], {
    id: "aliceinwonderlan00carriala",
    type: "book",
    title: "Alice in Wonderland",
    url: "https://archive.org/details/aliceinwonderlan00carriala",
    thumbnail: "https://archive.org/services/img/aliceinwonderlan00carriala",
    creator: { id: "Lewis Carroll", name: "Lewis Carroll" },
    publishedAtMillis: Date.UTC(1921, 0, 1),
    language: "en",
  });
  assert.equal(page.items[0].creator.name, "National Broadcasting Company");
  assert.equal(page.nextCursor, CURSOR);
});

test("a cursor is sent as IA's token; a bad one or an empty query throws before any request", async () => {
  const { x, log, missed } = run({ [scrape(EN + " AND (alice)", { cursor: CURSOR })]: [200, fixture("scrape.json")] });
  await x.search("alice", CURSOR);
  assert.deepEqual(missed, []);
  await assert.rejects(x.search("alice", "bad cursor!"), /bad page cursor/);
  await assert.rejects(x.feed("x", "popular"), /bad page cursor/);
  await assert.rejects(x.search('(:"*")', null), /empty search/);
  await assert.rejects(x.search("   ", null), /empty search/);
  assert.equal(log.length, 1);
});

test("query syntax is stripped and the query capped at 200 characters", async () => {
  const { x, log } = run();
  await x.search('a(b)c:"d" e/f\\g ' + "x".repeat(300), null).catch(() => {});
  const q = decodeURIComponent(new URL(log[0].url).searchParams.get("q"));
  const user = q.slice(q.lastIndexOf(" AND (") + 6, -1);
  assert.match(user, /^a b c d e f g x+$/);
  assert.equal(user.length, 200);
});

test("feeds are Popular and Recently added, sorted by downloads and public date", async () => {
  const pop = scrape(EN, { sort: "downloads desc" });
  const rec = scrape(EN, { sort: "publicdate desc" });
  const { x, missed } = run({ [pop]: [200, fixture("scrape.json")], [rec]: [200, fixture("scrape.json")] });
  assert.deepEqual((await x.feeds()).map((f) => f.id).slice(0, 2), ["popular", "recent"]);
  await x.feed(null, "popular");
  await x.feed(null, "recent");
  await x.feed(null, null);
  assert.deepEqual(missed, []);
});

test("detail of the open item: description, category, date and language", async () => {
  const { x, missed } = run({ [meta("aliceinwonderlan00carriala")]: [200, fixture("metadata-open.json")] });
  const d = await x.detail("aliceinwonderlan00carriala");
  assert.deepEqual(missed, []);
  assert.deepEqual(d, {
    item: {
      id: "aliceinwonderlan00carriala",
      type: "book",
      title: "Alice in Wonderland",
      url: "https://archive.org/details/aliceinwonderlan00carriala",
      thumbnail: "https://archive.org/services/img/aliceinwonderlan00carriala",
      creator: { id: "Lewis Carroll", name: "Lewis Carroll" },
      publishedAtMillis: Date.UTC(1921, 0, 1),
      language: "en",
    },
    description: '2 p.l., 154 p. 18 cm\n\n"Shorthand plates written by Georgie Gregg."',
    category: "Shorthand -- Gregg",
    views: null,
  });
});

test("lending and no-EPUB items throw their messages from detail and book", async () => {
  const { x } = run({ [meta("frankensteinormo0000shel_g7b4")]: [200, fixture("metadata-lending.json")], [meta("aliceinwonderla00carrgoog")]: [200, fixture("metadata-noepub.json")] });
  for (const call of [x.detail, x.book]) {
    await assert.rejects(call("frankensteinormo0000shel_g7b4"), /not an open book/);
    await assert.rejects(call("aliceinwonderla00carrgoog"), /no EPUB/);
  }
  await assert.rejects(x.detail("../etc"), /bad item id/);
});

test("an empty metadata object is not found", async () => {
  const { x } = run({ [meta("nothing")]: [200, "{}"] });
  await assert.rejects(x.detail("nothing"), /not found/);
});

test("book is the EPUB under /download with the User-Agent", async () => {
  const { x, log } = run({ [meta("aliceinwonderlan00carriala")]: [200, fixture("metadata-open.json")] });
  assert.deepEqual(await x.book("aliceinwonderlan00carriala"), {
    epub: "https://archive.org/download/aliceinwonderlan00carriala/aliceinwonderlan00carriala.epub",
    headers: { "user-agent": UA },
  });
  assert.equal(log.length, 1);
});

test("a 429 stores the backoff and the next call throws without a request", async () => {
  const { x, log, kv } = run({ [SEARCH]: [429, "", { "retry-after": "30" }] });
  await assert.rejects(x.search("alice wonderland", null), /try again in 30 s/);
  assert.ok(Number(kv.get("backoffUntil")) > Date.now());
  await assert.rejects(x.search("alice wonderland", null), /asks to wait/);
  assert.equal(log.length, 1);
});

test("a 503 without Retry-After waits 60 s; other statuses and scrape errors map to messages", async () => {
  const a = run({ [SEARCH]: [503, ""] });
  await assert.rejects(a.x.search("alice wonderland", null), /try again in 60 s/);
  const b = run({ [SEARCH]: [500, ""] });
  await assert.rejects(b.x.search("alice wonderland", null), /HTTP 500/);
  const c = run({ [SEARCH]: [200, '{"error":"bad query"}'] });
  await assert.rejects(c.x.search("alice wonderland", null), /Internet Archive: bad query/);
  const d = run({ [meta("gone")]: [404, ""] });
  await assert.rejects(d.x.detail("gone"), /not found/);
});

test("resolveUrl handles details, download, stream and embed links; other hosts and bad ids give null", async () => {
  const { x, log } = run();
  for (const u of [
    "https://archive.org/details/aliceinwonderlan00carriala",
    "http://www.archive.org/download/aliceinwonderlan00carriala/aliceinwonderlan00carriala.epub",
    "https://archive.org/stream/aliceinwonderlan00carriala/aliceinwonderlan00carriala_djvu.txt",
    "https://archive.org/embed/aliceinwonderlan00carriala?x=1",
  ]) assert.deepEqual(await x.resolveUrl(u), { kind: "item", id: "aliceinwonderlan00carriala" });
  for (const u of ["https://evil.example/details/abc", "https://archive.org/about/", "https://archive.org/details/-bad", "https://archive.org.evil.example/details/abc"])
    assert.equal(await x.resolveUrl(u), null);
  assert.equal(log.length, 0);
});

test("every request carries the User-Agent and accepts JSON", async () => {
  const { x, log } = run({ [SEARCH]: [200, fixture("scrape.json")], [meta("aliceinwonderlan00carriala")]: [200, fixture("metadata-open.json")] });
  await x.search("alice wonderland", null);
  await x.detail("aliceinwonderlan00carriala");
  await x.book("aliceinwonderlan00carriala");
  assert.equal(log.length, 3);
  for (const l of log) assert.deepEqual(l.headers, { "user-agent": UA, accept: "application/json" });
});
