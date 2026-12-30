// Runs the bundled extension against responses recorded from openlibrary.org and archive.org (trimmed; search.json has hand-added public-no-scan and borrowable docs).
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const fixture = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");
const UA = "tyba-official-extensions/1.3.0 (open-library)";

const FIELDS = "key,title,author_name,cover_i,first_publish_year,language,ebook_access,editions,editions.key,editions.title,editions.language,editions.ebook_access,editions.cover_i,editions.ia";
const url = (q, extra = "") => `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&fields=${FIELDS}&limit=20${extra}`;
const EDITION_SEARCH = `https://openlibrary.org/search.json?q=${encodeURIComponent("edition_key:OL20510238M")}&fields=key,author_name,subject,editions,editions.key,editions.ebook_access&limit=1`;

/** Answers http from a URL -> [status, body, headers?] table; anything else is a 404 and is listed in `missed`. */
function run(table = {}, languages = undefined) {
  const log = [];
  const missed = [];
  const kv = new Map();
  globalThis.readingLanguages = languages;
  globalThis.settings = { get: () => null };
  globalThis.store = { get: (k) => kv.get(k) ?? null, set: (k, v) => (v === null ? kv.delete(k) : kv.set(k, v)) };
  globalThis.http = {
    get: (u, o) => globalThis.http.fetch(u, o),
    fetch: async (u, o = {}) => {
      log.push({ url: u, headers: o.headers });
      const hit = table[u];
      if (!hit) missed.push(u);
      return { url: u, status: hit ? hit[0] : 404, headers: hit?.[2] ?? {}, body: hit ? hit[1] : "" };
    },
  };
  new Function(code)();
  return { x: globalThis.extension, log, missed, kv };
}

test("the public filter sits inside q, never as a parameter, and languages are ORed MARC codes", async () => {
  const body = fixture("search.json");
  const both = run({ [url("frankenstein ebook_access:public ia:*", "&page=1&language=fre&language=ger")]: [200, body] }, ["fr-CA", "de"]);
  await both.x.search(" frankenstein ", null);
  assert.deepEqual(both.missed, []);
  assert.ok(!both.log[0].url.includes("&ebook_access="));
  assert.ok(both.log[0].url.includes("ebook_access%3Apublic%20ia%3A*"));
  for (const langs of [undefined, ["xx", "tlh-Latn"], "fr"]) {
    const none = run({ [url("frankenstein ebook_access:public ia:*", "&page=1")]: [200, body] }, langs);
    await none.x.search("frankenstein", null);
    assert.deepEqual(none.missed, [], String(langs));
  }
  await assert.rejects(run().x.search("   ", null), /empty search/);
});

test("items are public editions with a scan, cover, creator, year and language; borrowable and no-scan docs are dropped", async () => {
  const { x } = run({ [url("frankenstein ebook_access:public ia:*", "&page=1&language=eng")]: [200, fixture("search.json")] }, ["en"]);
  const page = await x.search("frankenstein", null);
  assert.deepEqual(page.items, [
    {
      id: "OL7092075M",
      type: "book",
      title: "Frankenstein, Or, The Modern Prometheus",
      url: "https://openlibrary.org/books/OL7092075M",
      thumbnail: "https://covers.openlibrary.org/b/id/10872750-M.jpg",
      creator: { id: "Mary Shelley", name: "Mary Shelley" },
      publishedAtMillis: Date.UTC(1818, 0, 1),
      language: "en",
    },
  ]);
  const withCover = JSON.parse(fixture("search.json"));
  withCover.docs[0].editions.docs[0].cover_i = 7;
  withCover.docs[0].first_publish_year = 1700;
  const { x: y } = run({ [url("frankenstein ebook_access:public ia:*", "&page=1")]: [200, JSON.stringify(withCover)] });
  const [item] = (await y.search("frankenstein", null)).items;
  assert.equal(item.thumbnail, "https://covers.openlibrary.org/b/id/7-M.jpg");
  assert.equal(item.publishedAtMillis, Date.UTC(1700, 0, 1));
});

test("paging: the next page number while results remain, null at the end, a bad cursor throws before any request", async () => {
  const doc = JSON.parse(fixture("search.json"));
  const at = (numFound) => JSON.stringify({ ...doc, numFound });
  const { x, log } = run({
    [url("a ebook_access:public ia:*", "&page=1")]: [200, at(41)],
    [url("a ebook_access:public ia:*", "&page=2")]: [200, at(40)],
  });
  assert.equal((await x.search("a", null)).nextCursor, "2");
  assert.equal((await x.search("a", "2")).nextCursor, null);
  const before = log.length;
  for (const bad of ["x", "0", "-1", "1; drop", "12345", ""]) await assert.rejects(x.search("a", bad), /bad page cursor/, bad);
  assert.equal(log.length, before);
});

test("the Popular feed lists public editions sorted by reading log", async () => {
  const popular = url("ebook_access:public ia:*", "&page=1&sort=readinglog");
  const { x, missed } = run({ [popular]: [200, fixture("search.json")] });
  assert.deepEqual((await x.feeds()).map((f) => f.id), ["popular"]);
  assert.equal((await x.feed(null, "popular")).items.length, 1);
  await x.feed(null, null);
  assert.deepEqual(missed, []);
});

test("detail merges the edition and its search record, and refuses a non-public edition or one without a scan", async () => {
  const { x, missed } = run({
    "https://openlibrary.org/books/OL20510238M.json": [200, fixture("edition.json")],
    [EDITION_SEARCH]: [200, fixture("edition-search.json")],
  });
  assert.deepEqual(await x.detail("OL20510238M"), {
    item: {
      id: "OL20510238M",
      type: "book",
      title: "Frankenstein, Or, The Modern Prometheus",
      url: "https://openlibrary.org/books/OL20510238M",
      thumbnail: "https://covers.openlibrary.org/b/id/6085279-M.jpg",
      creator: { id: "Mary Shelley", name: "Mary Shelley" },
      publishedAtMillis: Date.UTC(1869, 0, 1),
      language: "en",
    },
    description: null,
    category: "Frankenstein (Fictitious character)",
  });
  assert.deepEqual(missed, []);
  const borrowable = JSON.parse(fixture("edition-search.json"));
  borrowable.docs[0].editions.docs[0].ebook_access = "borrowable";
  const b = run({ "https://openlibrary.org/books/OL20510238M.json": [200, fixture("edition.json")], [EDITION_SEARCH]: [200, JSON.stringify(borrowable)] });
  await assert.rejects(b.x.detail("OL20510238M"), /no public scan/);
  const noScan = JSON.parse(fixture("edition.json"));
  delete noScan.ocaid;
  const n = run({ "https://openlibrary.org/books/OL20510238M.json": [200, JSON.stringify(noScan)], [EDITION_SEARCH]: [200, fixture("edition-search.json")] });
  await assert.rejects(n.x.detail("OL20510238M"), /no public scan/);
  const bad = run();
  await assert.rejects(bad.x.detail("../OL1M"), /bad edition id/);
  assert.equal(bad.log.length, 0);
});

test("book returns the archive.org EPUB download; no EPUB falls back to cleaned OCR; a restricted scan and a missing scan throw", async () => {
  const ED = "https://openlibrary.org/books/OL20510238M.json";
  const { x, log } = run({ [ED]: [200, fixture("edition.json")], "https://archive.org/metadata/frankensteinorm00shelgoog": [200, fixture("ia-metadata.json")] });
  assert.deepEqual(await x.book("OL20510238M"), { epub: "https://archive.org/download/frankensteinorm00shelgoog/frankensteinorm00shelgoog.epub", headers: { "user-agent": UA } });
  assert.equal(log.length, 2);

  const alice = JSON.parse(fixture("edition.json"));
  alice.ocaid = "aliceinwonderla00carrgoog";
  const noEpub = run({ [ED]: [200, JSON.stringify(alice)], "https://archive.org/metadata/aliceinwonderla00carrgoog": [200, fixture("ia-metadata-noepub.json")] });
  await assert.rejects(noEpub.x.book("OL20510238M"), /no EPUB or readable text/);

  const withText = JSON.parse(fixture("ia-metadata-noepub.json"));
  withText.files.push({ name: "aliceinwonderla00carrgoog_djvu.txt", format: "DjVuTXT", private: "false" });
  const ocr = run({
    [ED]: [200, JSON.stringify(alice)],
    "https://archive.org/metadata/aliceinwonderla00carrgoog": [200, JSON.stringify(withText)],
    "https://archive.org/download/aliceinwonderla00carrgoog/aliceinwonderla00carrgoog_djvu.txt": [200, "Alice was beginning to get very tired.\n"],
  });
  const book = await ocr.x.book("OL20510238M");
  assert.equal(book.html, "<p>Alice was beginning to get very tired.</p>");
  assert.equal(book.baseUrl, "https://archive.org/details/aliceinwonderla00carrgoog");

  const restricted = JSON.parse(fixture("ia-metadata.json"));
  restricted.metadata["access-restricted-item"] = "true";
  const r = run({ [ED]: [200, fixture("edition.json")], "https://archive.org/metadata/frankensteinorm00shelgoog": [200, JSON.stringify(restricted)] });
  await assert.rejects(r.x.book("OL20510238M"), /restricted/);

  const hostile = JSON.parse(fixture("edition.json"));
  hostile.ocaid = "../x";
  const h = run({ [ED]: [200, JSON.stringify(hostile)] });
  await assert.rejects(h.x.book("OL20510238M"), /no public scan/);
  assert.equal(h.log.length, 1);
});

test("a 429 stores the backoff and the next call makes no request", async () => {
  const { x, log, kv } = run({ [url("a ebook_access:public ia:*", "&page=1")]: [429, "", { "Retry-After": "120" }] });
  await assert.rejects(x.search("a", null), /asks to wait; try again in 120 s/);
  assert.ok(Number(kv.get("backoffUntil")) > Date.now());
  await assert.rejects(x.search("a", null), /asks to wait/);
  assert.equal(log.length, 1);
});

test("resolveUrl: edition links need no request, work links one search, other hosts give null", async () => {
  const none = run();
  for (const u of ["https://openlibrary.org/books/OL20510238M", "https://www.openlibrary.org/books/OL20510238M/Frankenstein"]) {
    assert.deepEqual(await none.x.resolveUrl(u), { kind: "item", id: "OL20510238M" }, u);
  }
  assert.equal(none.log.length, 0);
  for (const u of ["https://archive.org/details/frankensteinorm00shelgoog", "https://example.org/books/OL1M", "https://openlibrary.org/authors/OL1A"]) assert.equal(await none.x.resolveUrl(u), null, u);

  const work = `https://openlibrary.org/search.json?q=${encodeURIComponent("key:/works/OL46170599W ebook_access:public ia:*")}&fields=editions,editions.key,editions.ebook_access,editions.ia&limit=1&page=1`;
  const w = run({ [work]: [200, fixture("search.json")] });
  assert.deepEqual(await w.x.resolveUrl("https://openlibrary.org/works/OL46170599W/Frankenstein"), { kind: "item", id: "OL7092075M" });
  assert.deepEqual(w.missed, []);
  const empty = run({ [work]: [200, JSON.stringify({ numFound: 0, docs: [] })] });
  assert.equal(await empty.x.resolveUrl("https://openlibrary.org/works/OL46170599W"), null);
});

test("every request carries the User-Agent", async () => {
  const { x, log } = run({
    "https://openlibrary.org/books/OL20510238M.json": [200, fixture("edition.json")],
    [EDITION_SEARCH]: [200, fixture("edition-search.json")],
    "https://archive.org/metadata/frankensteinorm00shelgoog": [200, fixture("ia-metadata.json")],
  });
  await x.detail("OL20510238M");
  await x.book("OL20510238M");
  assert.equal(log.length, 4);
  for (const l of log) assert.equal(l.headers["user-agent"], UA);
});
