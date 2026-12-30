// Runs the bundled extension against OPDS feeds shaped after Project Gutenberg's own template (autocat3 templates/results.opds).
// Live search, feed and detail recordings sit beside these tests (recorded 2026-12-30).
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const lib = await import(`data:text/javascript,${encodeURIComponent((await build({ entryPoints: [src], bundle: true, write: false, format: "esm", target: "es2023" })).outputFiles[0].text)}`);
const fixture = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

/** Answers http from a URL -> [status, body] table; anything else is a 404 and is listed in `missed`. */
function run(table = {}, langs) {
  const log = [];
  const missed = [];
  globalThis.readingLanguages = langs;
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      log.push({ url, headers: o.headers });
      const hit = table[url];
      if (!hit) missed.push(url);
      return { url, status: hit ? hit[0] : 404, headers: {}, body: hit ? hit[1] : "" };
    },
  };
  new Function(code)();
  return { x: globalThis.extension, log, missed };
}

const SEARCH = "https://www.gutenberg.org/ebooks/search.opds/?query=jane%20austen";

test("search lists only the book entries, as books with mirror covers, and pages through the feed's next link", async () => {
  const { x, log, missed } = run({ [SEARCH]: [200, fixture("search.opds")] });
  const page = await x.search(" jane austen ", null);
  assert.deepEqual(missed, []);
  assert.match(log[0].headers["user-agent"], /^tyba-official-extensions\/1\.2\.0 \(gutenberg\)$/);
  assert.deepEqual(page.items, [
    { id: "1342", type: "book", title: "Pride and Prejudice", url: "https://www.gutenberg.org/ebooks/1342", thumbnail: "https://gutenberg.pglaf.org/cache/epub/1342/pg1342.cover.medium.jpg", creator: { id: "Jane Austen", name: "Jane Austen" } },
    { id: "17797", type: "book", title: "Orgueil et Prévention (French)", url: "https://www.gutenberg.org/ebooks/17797", thumbnail: "https://gutenberg.pglaf.org/cache/epub/17797/pg17797.cover.medium.jpg", creator: { id: "Jane Austen & others", name: "Jane Austen & others" } },
  ]);
  assert.equal(page.nextCursor, "https://www.gutenberg.org/ebooks/search.opds/?query=austen&start_index=26");
});

test("a cursor is fetched as is, and only when it is Gutenberg's search feed", async () => {
  const next = "https://www.gutenberg.org/ebooks/search.opds/?query=austen&start_index=26";
  const { x, missed } = run({ [next]: [200, fixture("search.opds")] });
  assert.equal((await x.search("austen", next)).items.length, 2);
  assert.deepEqual(missed, []);
  await assert.rejects(x.search("austen", "https://evil.example/ebooks/search.opds/?"), /bad page cursor/);
  await assert.rejects(x.feed("https://www.gutenberg.org/ebooks/84.opds", "popular"), /bad page cursor/);
});

test("feeds are Popular and Latest, sorted by downloads and release date", async () => {
  const pop = "https://www.gutenberg.org/ebooks/search.opds/?sort_order=downloads";
  const latest = "https://www.gutenberg.org/ebooks/search.opds/?sort_order=release_date";
  const { x, missed } = run({ [pop]: [200, fixture("search.opds")], [latest]: [200, fixture("search.opds")] });
  assert.deepEqual((await x.feeds()).map((f) => f.id), ["popular", "latest"]);
  await x.feed(null, "popular");
  await x.feed(null, "latest");
  await x.feed(null, null);
  assert.deepEqual(missed, []);
});

test("a reading language adds Popular and Latest feeds filtered with l.<code>", async () => {
  const pop = "https://www.gutenberg.org/ebooks/search.opds/?query=l.pt&sort_order=downloads";
  const latest = "https://www.gutenberg.org/ebooks/search.opds/?query=l.pt&sort_order=release_date";
  const { x, missed } = run({ [pop]: [200, fixture("search.opds")], [latest]: [200, fixture("search.opds")] }, ["pt-BR"]);
  assert.deepEqual((await x.feeds()).map((f) => f.id), ["popular", "latest", "popular:pt", "latest:pt"]);
  assert.equal((await x.feeds()).find((f) => f.id === "popular:pt").title, "Popular (Portuguese)");
  await x.feed(null, "popular:pt");
  await x.feed(null, "latest:pt");
  assert.deepEqual(missed, []);
});

test("search with one reading language prepends l.<code>", async () => {
  const url = "https://www.gutenberg.org/ebooks/search.opds/?query=l.pt%20Dom";
  const { x, missed } = run({ [url]: [200, fixture("search.opds")] }, ["pt"]);
  await x.search("Dom", null);
  assert.deepEqual(missed, []);
});

test("detail reads the edition with images: author, language, date, summary, downloads and first subject", async () => {
  const { x, missed } = run({ "https://www.gutenberg.org/ebooks/84.opds": [200, fixture("book.opds")] });
  const d = await x.detail("84");
  assert.deepEqual(missed, []);
  assert.deepEqual(d, {
    item: {
      id: "84",
      type: "book",
      title: "Frankenstein; Or, The Modern Prometheus",
      url: "https://www.gutenberg.org/ebooks/84",
      thumbnail: "https://gutenberg.pglaf.org/cache/epub/84/pg84.cover.medium.jpg",
      creator: { id: "Mary Wollstonecraft Shelley", name: "Mary Wollstonecraft Shelley" },
      publishedAtMillis: Date.UTC(1993, 9, 1),
      language: "en",
    },
    description: '"Frankenstein" is a gothic novel & a founding work\nof science fiction.',
    views: 104312,
    category: "Science fiction",
  });
});

test("detail refuses a bad id before any request and says when the book or the site is missing", async () => {
  const { x, log } = run({ "https://www.gutenberg.org/ebooks/5.opds": [503, "<html>Temporarily Down for Maintenance</html>"] });
  await assert.rejects(x.detail("../84"), /bad book id/);
  assert.equal(log.length, 0);
  await assert.rejects(x.detail("6"), /not found/);
  await assert.rejects(x.detail("5"), /down for maintenance/);
});

test("book hands the host the EPUB 3 with images on the PGLAF mirror, without a request", async () => {
  const { x, log } = run();
  assert.deepEqual(await x.book("1342"), { epub: "https://gutenberg.pglaf.org/cache/epub/1342/pg1342-images-3.epub", headers: { "user-agent": "tyba-official-extensions/1.2.0 (gutenberg)" } });
  assert.equal(log.length, 0);
  await assert.rejects(x.book("1342/../1"), /bad book id/);
});

test("resolveUrl takes book pages, records and files on gutenberg.org and the mirror", async () => {
  const { x } = run();
  for (const url of [
    "https://www.gutenberg.org/ebooks/1342",
    "http://gutenberg.org/ebooks/1342.epub3.images",
    "https://www.gutenberg.org/cache/epub/1342/pg1342-images.html",
    "https://gutenberg.pglaf.org/cache/epub/1342/pg1342-images-3.epub",
    "https://www.gutenberg.org/files/1342/1342-h/1342-h.htm",
  ]) assert.deepEqual(await x.resolveUrl(url), { kind: "item", id: "1342" }, url);
  for (const url of ["https://www.gutenberg.org/ebooks/author/68", "https://example.org/ebooks/1342", "https://www.gutenberg.org/"]) assert.equal(await x.resolveUrl(url), null, url);
});

test("decode and prettyName", () => {
  assert.equal(lib.decode("a &amp; b &#233; &#x1F600; &bogus;"), "a & b é 😀 &bogus;");
  assert.equal(lib.prettyName("Shelley, Mary Wollstonecraft"), "Mary Wollstonecraft Shelley");
  assert.equal(lib.prettyName("Homer"), "Homer");
  assert.equal(lib.prettyName("Twain, Mark, 1835-1910"), "Twain, Mark, 1835-1910");
});
