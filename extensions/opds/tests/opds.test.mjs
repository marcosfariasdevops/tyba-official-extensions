// Runs the bundled extension against feeds and answers from a throwaway Komga and a throwaway Calibre-Web (linuxserver image), all trimmed, hosts renamed.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const lib = await import("data:text/javascript," + encodeURIComponent((await build({ entryPoints: [src], bundle: true, write: false, format: "esm", target: "es2023" })).outputFiles[0].text));
const fixture = (n) => readFileSync(new URL("./fixtures/" + n, import.meta.url), "utf8");

const K = "http://komga.test:25600";
const CAT = K + "/opds/v1.2/catalog";
const UA = "tyba-official-extensions/1.2.0 (opds)";
const BASIC = "Basic " + Buffer.from("reader:s3cret").toString("base64");
const SETTINGS = { server: CAT, username: "reader", password: "s3cret" };

/** Answers http from a URL -> [status, body] table; anything else is a 404 and is listed in missed. */
function run(table, set = SETTINGS) {
  const log = [];
  const missed = [];
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      log.push({ url, headers: o.headers ?? {} });
      const hit = table[url];
      if (!hit) missed.push(url);
      return { url, status: hit ? hit[0] : 404, headers: {}, body: hit ? hit[1] : "" };
    },
  };
  globalThis.settings = { get: (k) => set[k] ?? null };
  new Function(code)();
  return { x: globalThis.extension, log, missed };
}

const komga = {
  [CAT]: [200, fixture("komga-root.xml")],
  [K + "/opds/v1.2/series"]: [200, fixture("komga-series-list.xml")],
  [K + "/opds/v1.2/series/0SFTJ4CKXS79G"]: [200, fixture("komga-comic-series.xml")],
  [K + "/opds/v1.2/books/latest"]: [200, fixture("komga-latest-books.xml")],
  [K + "/opds/v1.2/search"]: [200, fixture("komga-osd.xml")],
  [K + "/opds/v1.2/series?search=Test"]: [200, fixture("komga-search.xml")],
};
const LATEST = K + "/opds/v1.2/books/latest#";

test("feeds lists the navigation entries of the catalog, and sends the user name and password only as HTTP Basic with a User-Agent", async () => {
  const { x, log, missed } = run(komga);
  const feeds = await x.feeds();
  assert.deepEqual(missed, []);
  assert.deepEqual(log[0], { url: CAT, headers: { "user-agent": UA, accept: log[0].headers.accept, authorization: BASIC } });
  assert.deepEqual(feeds.slice(0, 2), [{ id: K + "/opds/v1.2/keep-reading", title: "Keep Reading" }, { id: K + "/opds/v1.2/ondeck", title: "On Deck" }]);
  assert.equal(feeds.length, 9);
  assert.ok(!feeds.some((f) => f.id === CAT), "the root holds no books, so it is not a feed of its own");
});

test("no user name means no authorization header (Kavita keeps its key in the address)", async () => {
  const { x, log } = run({ [CAT]: [200, fixture("komga-root.xml")] }, { server: CAT });
  await x.feeds();
  assert.equal(log[0].headers.authorization, undefined);
});

test("a feed of books lists EPUBs as books and PSE entries as comics, with thumbnails; a CBZ-only entry would be skipped", async () => {
  const { x } = run(komga);
  const page = await x.feed(null, K + "/opds/v1.2/books/latest");
  assert.equal(page.nextCursor, null);
  assert.deepEqual(page.items.map((i) => [i.type, i.title, i.id]), [
    ["book", "Test Author 2: Second Book", LATEST + "0SFTJ4CKSS94M"],
    ["book", "Test Author 1: Blank Book", LATEST + "0SFTJ4CKXS79F"],
    ["comic", "Test Comic 2: Test Comic 02", LATEST + "0SFTJ4CKXS79H"],
    ["comic", "Test Comic 1: Test Comic 01", LATEST + "0SFTJ4CM1S345"],
  ]);
  assert.equal(page.items[0].thumbnail, K + "/opds/v1.2/books/0SFTJ4CKSS94M/thumbnail/small");
  assert.deepEqual(page.items[0].creator, { id: "Test Author", name: "Test Author" });
});

test("navigation entries inside a feed are series cards; series() lists its books as one section and section() their entries", async () => {
  const { x } = run(komga);
  const list = await x.feed(null, K + "/opds/v1.2/series");
  assert.deepEqual(list.items.map((i) => [i.kind, i.title]), [["series", "Test Author"], ["series", "Test Comic"]]);
  const comic = list.items[1];
  const s = await x.series(comic.id);
  assert.equal(s.title, "Test Comic");
  assert.equal(s.type, "comic");
  assert.deepEqual(s.sections, [{ id: comic.id, title: "Test Comic", entryCount: 2 }]);
  const sec = await x.section(comic.id, comic.id, null);
  assert.equal(sec.items.length, 2);
  assert.deepEqual(sec.items[0].entry, { seriesId: comic.id, seriesTitle: "Test Comic", sectionId: comic.id });
});

test("detail returns the entry with its plain-text description", async () => {
  const { x } = run(komga);
  const d = await x.detail(LATEST + "0SFTJ4CKXS79F");
  assert.equal(d.item.title, "Test Author 1: Blank Book");
  assert.equal(d.description, "epub - 1.3 KiB\n\nA blank test book made locally.");
});

test("book gives the EPUB link with the credentials, and refuses a comic", async () => {
  const { x } = run(komga);
  assert.deepEqual(await x.book(LATEST + "0SFTJ4CKXS79F"), {
    epub: K + "/opds/v1.2/books/0SFTJ4CKXS79F/file/Blank%20Book.epub", headers: { "user-agent": UA, authorization: BASIC },
  });
  await assert.rejects(() => x.book(LATEST + "0SFTJ4CM1S345"), /no EPUB/);
});

test("pages streams a comic through its OPDS-PSE link, zero-based, one image per page", async () => {
  const { x } = run(komga);
  const p = await x.pages(LATEST + "0SFTJ4CM1S345");
  assert.deepEqual(p.images.map((i) => i.url), [0, 1, 2].map((n) => K + "/opds/v1.2/books/0SFTJ4CM1S345/pages/" + n));
  assert.deepEqual(p.headers, { "user-agent": UA, authorization: BASIC });
  await assert.rejects(() => x.pages(LATEST + "0SFTJ4CKXS79F"), /page by page/);
});

test("search reads the OpenSearch description from the catalog's search link, then lists the result feed", async () => {
  const { x, log, missed } = run(komga);
  const page = await x.search("Test", null);
  assert.deepEqual(missed, []);
  assert.deepEqual(log.map((l) => l.url), [CAT, K + "/opds/v1.2/search", K + "/opds/v1.2/series?search=Test"]);
  assert.deepEqual(page.items.map((i) => i.title), ["Test Author", "Test Comic"]);
  await x.search("Test", null);
  assert.equal(log.length, 4, "the template is kept, so the second search is one request");
});

test("OPDS 2.0: navigation, publications, a templated search link and acquisition links", async () => {
  const feed = lib.parseFeed(fixture("komga-v2-latest.json"), K + "/opds/v2/libraries/books/latest");
  assert.equal(feed.search.href, K + "/opds/v2/search{?query}");
  assert.equal(lib.expand(feed.search.href, "blank book"), K + "/opds/v2/search?query=blank%20book");
  const page = lib.listing(feed);
  assert.equal(page.items.length, 2, "Komga's OPDS 2.0 has no page streaming, so its CBZ-only comics are not offered there");
  assert.equal(page.items[0].type, "book");
  assert.equal(page.items[0].title, "Second Book");
  assert.equal(page.items[0].thumbnail, K + "/opds/v2/books/0SFTJ4CKSS94M/thumbnail");
  const root = lib.parseFeed(fixture("komga-v2-root.json"), K + "/opds/v2/catalog");
  assert.ok(root.entries.some((e) => lib.kindOf(e) === "nav"));
  assert.ok(root.entries.some((e) => e.title === "Second Book"), "publications inside groups are read");
});

test("a link to another host is refused before any request, so credentials never leave the catalog", async () => {
  const evil = fixture("komga-latest-books.xml").replace(K + "/opds/v1.2/books/0SFTJ4CKXS79F/file", "http://evil.test/file");
  const { x, log } = run({ ...komga, [K + "/opds/v1.2/books/latest"]: [200, evil] });
  await assert.rejects(() => x.book(LATEST + "0SFTJ4CKXS79F"), /not on the catalog's server/);
  await assert.rejects(() => x.feed("http://evil.test/feed", null), /not on the catalog's server/);
  assert.ok(log.every((l) => l.url.startsWith(K)));
});

test("Calibre-Web (real feeds): relative links, a navigation entry without rel, a templated atom search link that needs no second request", async () => {
  const CW = "http://cw.test:8083";
  const table = {
    [CW + "/opds"]: [200, fixture("calibre-web-root.xml")],
    [CW + "/opds/new"]: [200, fixture("calibre-web-new.xml")],
    [CW + "/opds/search/blank%20book"]: [200, fixture("calibre-web-search.xml")],
  };
  const { x, log, missed } = run(table, { server: CW + "/opds" });
  const feeds = await x.feeds();
  assert.deepEqual(feeds.slice(0, 2), [{ id: CW + "/opds/books", title: "Alphabetical Books" }, { id: CW + "/opds/hot", title: "Hot Books" }]);
  assert.ok(feeds.some((f) => f.id === CW + "/opds/new"));
  const page = await x.feed(null, CW + "/opds/new");
  assert.equal(page.nextCursor, null);
  assert.deepEqual(page.items.map((i) => [i.type, i.title]), [["book", "Second Book"], ["book", "Blank Book"]]);
  const b = page.items[1];
  assert.equal(b.id, CW + "/opds/new#urn:uuid:14fdf119-63d2-4f45-9159-8a23984da971");
  assert.equal(b.language, "eng");
  assert.equal(b.publishedAtMillis, null, "Calibre's 0101 placeholder date is no date");
  assert.deepEqual(b.creator, { id: "Test Author", name: "Test Author" });
  const d = await x.detail(b.id);
  assert.equal(d.description, "A blank test book made locally.");
  const book = await x.book(b.id);
  assert.equal(book.epub, CW + "/opds/download/2/epub/");
  assert.equal(book.headers.authorization, undefined);
  const found = await x.search("blank book", null);
  assert.equal(found.items.length, 1);
  assert.ok(!log.some((l) => l.url.endsWith("/osd")), "the templated atom link wins over the description");
  assert.deepEqual(missed, []);
});

test("an OpenSearch description alone (no templated link) gives the template", () => {
  const t = lib.openSearchTemplate(fixture("calibre-web-osd.xml"));
  assert.equal(t, "/opds/search?query={searchTerms}");
  assert.equal(lib.expand(t, "a b"), "/opds/search?query=a%20b");
});

test("resolve handles absolute, root-relative, relative and dot segments", () => {
  const base = "http://h:1/a/b/feed?x=1";
  assert.equal(lib.resolve(base, "http://o/p"), "http://o/p");
  assert.equal(lib.resolve(base, "/z"), "http://h:1/z");
  assert.equal(lib.resolve(base, "c"), "http://h:1/a/b/c");
  assert.equal(lib.resolve(base, "../c"), "http://h:1/a/c");
  assert.equal(lib.resolve(base, "?y=2"), "http://h:1/a/b/feed?y=2");
});

test("errors name the problem: no address, a refused login, not a catalog", async () => {
  await assert.rejects(() => run({}, {}).x.feeds(), /set the catalog address/);
  await assert.rejects(() => run({}, { server: "ftp://x" }).x.feeds(), /http:\/\//);
  await assert.rejects(() => run({ [CAT]: [401, ""] }).x.feeds(), /user name or password/);
  await assert.rejects(() => run({ [CAT]: [200, "<html></html>"] }).x.feeds(), /OPDS catalog/);
  await assert.rejects(() => run(komga).x.detail("nohash"), /bad item id/);
  await assert.rejects(() => run(komga).x.detail(LATEST + "gone"), /no longer in its feed/);
});

test("a search template is kept per catalog: another address in the settings fetches its own", async () => {
  const CW = "http://cw.test:8083";
  const table = { ...komga, [CW + "/opds"]: [200, fixture("calibre-web-root.xml")], [CW + "/opds/search/x"]: [200, fixture("calibre-web-search.xml")] };
  const { x, log } = run(table);
  await x.search("Test", null);
  globalThis.settings = { get: (k) => ({ server: CW + "/opds" })[k] ?? null };
  await x.search("x", null);
  assert.ok(log.some((l) => l.url === CW + "/opds/search/x"));
  assert.ok(log.every((l) => !l.url.startsWith(CW) || l.headers.authorization === undefined), "no credentials to the second catalog");
});

test("pageUrl fills the page number and drops {maxWidth} wherever it sits in the query", () => {
  assert.equal(lib.pageUrl("http://h/p/{pageNumber}?maxWidth={maxWidth}", 2), "http://h/p/2");
  assert.equal(lib.pageUrl("http://h/p/{pageNumber}?maxWidth={maxWidth}&zero_based=true", 0), "http://h/p/0?zero_based=true");
  assert.equal(lib.pageUrl("http://h/p?page={pageNumber}&maxWidth={maxWidth}&k=1", 5), "http://h/p?page=5&k=1");
  assert.equal(lib.pageUrl("http://h/p?k=1&maxWidth={maxWidth}", 1), "http://h/p?k=1");
});

test("errors never print the catalog address, which may hold a Kavita key", async () => {
  const KEY = "http://kavita.test:5000/api/opds/SECRETKEY";
  const { x } = run({ [KEY]: [200, fixture("komga-root.xml")] }, { server: KEY });
  await assert.rejects(() => x.feed("http://evil.test/SECRETKEY/x", null), (e) => !/SECRETKEY/.test(e.message) && /evil\.test/.test(e.message));
  await assert.rejects(() => x.detail("SECRETKEY"), (e) => !/SECRETKEY/.test(e.message));
});

test("titles and authors are decoded once and keep text that looks like a tag; descriptions lose their markup", () => {
  const xml = '<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title><entry><id>1</id><title>I &lt;3 Cats &amp;amp; Dogs</title><author><name>A &lt;b&gt;</name></author>' +
    '<summary>x &lt;b&gt;bold&lt;/b&gt;&lt;br/&gt;y</summary><link rel="http://opds-spec.org/acquisition" href="/a.epub" type="application/epub+zip"/></entry></feed>';
  const e = lib.parseAtom(xml, "http://h/f").entries[0];
  assert.equal(e.title, "I <3 Cats &amp; Dogs");
  assert.deepEqual(e.authors, ["A <b>"]);
  assert.equal(e.description, "x bold\ny");
});

test("plain strips nested tags until none is left, and keeps text like I <3 cats", () => {
  assert.equal(lib.plain("<scr<script>ipt>"), "");
  assert.ok(!/<script/i.test(lib.plain("<scr<script>ipt>alert(1)</scr</script>ipt>")));
  assert.equal(lib.plain("&lt;scr&lt;script&gt;ipt&gt;x"), "x");
  assert.equal(lib.plain("a < b > c"), "a < b > c");
  assert.equal(lib.plain("I <3 cats"), "I <3 cats");
  assert.equal(lib.plain("<p>one</p><p>two</p>"), "one\ntwo");
});

test("the PSE page count is read through whatever prefix the feed binds to the PSE namespace", () => {
  const link = (ns, attr) => '<feed xmlns="http://www.w3.org/2005/Atom"' + ns + '><title>T</title><entry><id>1</id><title>B</title><link rel="http://vaemendis.net/opds-pse/stream" type="image/jpeg" href="/p/{pageNumber}" ' + attr + '/></entry></feed>';
  const count = (xml) => lib.parseAtom(xml, "http://h/f").entries[0].links[0].count;
  assert.equal(count(link(' xmlns:p="http://vaemendis.net/opds-pse/ns"', 'p:count="7"')), 7);
  assert.equal(count(link("", 'xmlns:x="http://vaemendis.net/opds-pse/ns" x:count="4"')), 4);
  assert.equal(count(link(' xmlns:pse="urn:other"', 'pse:count="9"')), null, "a prefix bound to another namespace is not PSE");
});

test("series cards are comics in a feed of comics only, books otherwise", async () => {
  const { x } = run(komga);
  assert.equal((await x.feed(null, K + "/opds/v1.2/series")).items[0].type, "book");
  const comics = fixture("komga-comic-series.xml").replace("</feed>", '<entry><title>Sub</title><id>s</id><link rel="subsection" type="application/atom+xml;profile=opds-catalog;kind=navigation" href="/opds/v1.2/series/x"/></entry></feed>');
  const r = run({ ...komga, [K + "/opds/v1.2/series/0SFTJ4CKXS79G"]: [200, comics] });
  const items = (await r.x.feed(null, K + "/opds/v1.2/series/0SFTJ4CKXS79G")).items;
  assert.deepEqual(items.map((i) => i.type), ["comic", "comic", "comic"]);
});
