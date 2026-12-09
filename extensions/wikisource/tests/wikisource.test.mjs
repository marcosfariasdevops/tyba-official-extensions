// Runs the bundled extension against real Wikisource API responses (tests/fixtures, trimmed) with http, store and readingLanguages stubbed.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const fixture = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");
const UA = "tyba-official-extensions/1.0.0 (wikisource; +https://github.com/marcosfariasdevops/tyba-official-extensions)";

/** Answers http through `answer(url)` -> [status, body, headers?]; `langs` becomes readingLanguages (undefined deletes it). */
function run(answer = () => [404, ""], langs = undefined) {
  const log = [];
  const memory = new Map();
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      log.push({ url, headers: o.headers });
      const [status, body, headers] = answer(url);
      return { url, status, headers: headers ?? {}, body };
    },
  };
  globalThis.store = { get: (k) => memory.get(k) ?? null, set: (k, v) => (v === null ? memory.delete(k) : memory.set(k, v)) };
  globalThis.settings = { get: () => null };
  if (langs === undefined) delete globalThis.readingLanguages;
  else globalThis.readingLanguages = langs;
  new Function(code)();
  return { x: globalThis.extension, log, memory };
}

const ok = (name) => () => [200, fixture(name)];
const host = (url) => new URL(url).host;

test("search asks the first reading language's wiki; an unknown or missing reading language falls back to en", async () => {
  let r = run(ok("search-en.json"), ["pt-BR", "en"]);
  await r.x.search("alice wonderland", null);
  assert.equal(host(r.log[0].url), "pt.wikisource.org");
  for (const langs of [["xx"], undefined, []]) {
    r = run(ok("search-en.json"), langs);
    await r.x.search("alice wonderland", null);
    assert.equal(host(r.log[0].url), "en.wikisource.org");
  }
  const u = r.log[0].url;
  assert.match(u, /generator=search&gsrsearch=alice%20wonderland&gsrnamespace=0&gsrlimit=20&gsroffset=0&prop=pageimages\|pageprops/);
  assert.match(u, /format=json&formatversion=2$/);
});

test("Norwegian tags nb and nn read the no wiki, and its items are tagged nb", async () => {
  const r = run(ok("search-en.json"), ["nn"]);
  const page = await r.x.search("x", null);
  assert.equal(host(r.log[0].url), "no.wikisource.org");
  assert.equal(page.items[0].language, "nb");
});

test("subpages fold into their root, disambiguation pages are dropped, and only a root keeps its picture", async () => {
  const { x } = run(ok("search-en.json"), ["en"]);
  const page = await x.search("alice wonderland", null);
  assert.deepEqual(page.items.map((i) => i.title), [
    "Alice in Wonderland in Words of One Syllable",
    "Alice's Adventures in Wonderland",
    "Alice's Adventures in Wonderland (1866)",
  ]);
  const [syllable, ...rest] = page.items;
  assert.equal(syllable.id, "en:Alice in Wonderland in Words of One Syllable");
  assert.equal(syllable.url, "https://en.wikisource.org/wiki/Alice_in_Wonderland_in_Words_of_One_Syllable");
  assert.equal(rest[1].url, "https://en.wikisource.org/wiki/Alice's_Adventures_in_Wonderland_(1866)");
  assert.match(rest[1].thumbnail, /^https:\/\/thumb\.wikimedia\.org\//);
  assert.deepEqual({ type: syllable.type, language: syllable.language, creator: syllable.creator }, { type: "book", language: "en", creator: null });
});

test("cursors stay on the wiki through gsroffset, move to the next wiki when one runs out, and end with null", async () => {
  const r = run((url) => (host(url).startsWith("en.") && url.includes("gsroffset=0") ? [200, fixture("search-en.json")] : [200, fixture("search-en-end.json")]), ["en", "fr"]);
  assert.equal((await r.x.search("alice wonderland", null)).nextCursor, "en:20");
  const end = await r.x.search("alice wonderland", "en:20");
  assert.deepEqual(end, { items: [], nextCursor: "fr:0" });
  assert.match(r.log[1].url, /^https:\/\/en\.wikisource\.org.*gsroffset=20/);
  assert.equal((await r.x.search("alice wonderland", "fr:0")).nextCursor, null);
  assert.equal(host(r.log[2].url), "fr.wikisource.org");
});

test("a bad or foreign-wiki cursor throws before any request", async () => {
  const { x, log } = run(ok("search-en.json"), ["en"]);
  for (const c of ["fr:0", "en", "en:abc", "en:123456", "evil.example:1", "en:1:2", "../en:0"]) await assert.rejects(x.search("alice", c), /bad page cursor/, c);
  assert.equal(log.length, 0);
});

test("detail reads the en id-microformat: author, year, title and the Special:FilePath picture", async () => {
  const { x, log } = run(ok("parse-en.json"));
  const d = await x.detail("en:Alice's Adventures in Wonderland (1866)");
  assert.match(log[0].url, /^https:\/\/en\.wikisource\.org\/w\/api\.php\?action=parse&page=Alice's%20Adventures%20in%20Wonderland%20\(1866\)&prop=text\|properties\|displaytitle&section=0&redirects=1&disablelimitreport=1&format=json&formatversion=2$/);
  assert.deepEqual(d, {
    item: {
      id: "en:Alice's Adventures in Wonderland (1866)",
      type: "book",
      title: "Alice's Adventures in Wonderland",
      url: "https://en.wikisource.org/wiki/Alice's_Adventures_in_Wonderland_(1866)",
      thumbnail: "https://en.wikisource.org/wiki/Special:FilePath/Alice_frontispiece-937x1333.jpg?width=320",
      creator: { id: "Lewis Carroll", name: "Lewis Carroll" },
      publishedAtMillis: Date.UTC(1865, 0, 1),
      language: "en",
    },
    description: null,
    category: null,
  });
});

test("detail reads the fr class-microformat, where the author is a link, and has no picture when the page has none", async () => {
  const { x } = run(ok("parse-fr.json"));
  const d = await x.detail("fr:Les Misérables");
  assert.deepEqual(d.item.creator, { id: "Victor Hugo", name: "Victor Hugo" });
  assert.equal(d.item.title, "Les Misérables");
  assert.equal(d.item.publishedAtMillis, Date.UTC(1890, 0, 1));
  assert.equal(d.item.thumbnail, null);
  assert.equal(d.item.language, "fr");
});

test("detail without the microformat falls back to the display title and leaves author and date null; API errors surface", async () => {
  const page = JSON.stringify({ parse: { title: "Foo", text: "<p>x</p>", displaytitle: '<span class="mw-page-title-main">Foo &amp; Bar</span>', properties: {} } });
  let r = run(() => [200, page]);
  const d = await r.x.detail("en:Foo");
  assert.deepEqual([d.item.title, d.item.creator, d.item.publishedAtMillis], ["Foo & Bar", null, null]);
  r = run(() => [200, JSON.stringify({ error: { code: "missingtitle", info: "The page you specified doesn't exist." } })]);
  await assert.rejects(r.x.detail("en:Nope"), /Wikisource: The page you specified doesn't exist/);
  r = run(() => [404, ""]);
  await assert.rejects(r.x.detail("en:Nope"), /not found/);
  r = run(() => [500, ""]);
  await assert.rejects(r.x.detail("en:Nope"), /HTTP 500/);
});

test("a bad id throws before any request", async () => {
  const { x, log } = run(ok("parse-en.json"));
  for (const id of ["Alice", "xx:Alice", ":Alice", "en:", "en:A|B", "en:A#B", "en:<b>", "en:[x]", "en:" + "a".repeat(256), "en:a\nb", "evil.example/x:y"]) {
    await assert.rejects(x.detail(id), /bad id/, id);
    await assert.rejects(x.book(id), /bad id/, id);
  }
  assert.equal(log.length, 0);
});

test("book builds the WS Export URL with the title encoded, and makes no request", async () => {
  const { x, log } = run();
  assert.deepEqual(await x.book("en:Alice's Adventures in Wonderland (1866)"), {
    epub: "https://ws-export.wmcloud.org/?lang=en&page=Alice's%20Adventures%20in%20Wonderland%20(1866)&format=epub",
    headers: { "user-agent": UA },
  });
  assert.equal((await x.book("fr:Les Misérables/Tome 1")).epub, "https://ws-export.wmcloud.org/?lang=fr&page=Les%20Mis%C3%A9rables%2FTome%201&format=epub");
  assert.equal(log.length, 0);
});

test("a 429 with retry-after sets backoffUntil and the next call throws without a request", async () => {
  const r = run(() => [429, "", { "Retry-After": "120" }], ["en"]);
  const before = Date.now();
  await assert.rejects(r.x.search("alice", null), /asks to wait; try again in 120 s/);
  const until = Number(r.memory.get("backoffUntil"));
  assert.ok(until >= before + 120000 && until <= Date.now() + 120000);
  assert.equal(r.log.length, 1);
  await assert.rejects(r.x.detail("en:Alice"), /asks to wait; try again in (119|120) s/);
  await assert.rejects(r.x.search("alice", null), /asks to wait/);
  assert.equal(r.log.length, 1);
  r.memory.set("backoffUntil", String(Date.now() - 1));
  await assert.rejects(r.x.search("alice", null), /asks to wait/);
  assert.equal(r.log.length, 2);
});

test("a 503 without retry-after waits 60 s, and a retry-after date is honoured", async () => {
  let r = run(() => [503, ""]);
  await assert.rejects(r.x.search("alice", null), /in 60 s/);
  r = run(() => [503, "", { "retry-after": new Date(Date.now() + 30000).toUTCString() }]);
  await assert.rejects(r.x.search("alice", null), /in (29|30|31) s/);
});

test("resolveUrl takes desktop, mobile, index.php?title= and subpage links, and nothing else", async () => {
  const { x, log } = run();
  const id = async (url) => x.resolveUrl(url);
  assert.deepEqual(await id("https://en.wikisource.org/wiki/Alice%27s_Adventures_in_Wonderland_(1866)#Chapter_1"), { kind: "item", id: "en:Alice's Adventures in Wonderland (1866)" });
  assert.deepEqual(await id("http://fr.m.wikisource.org/wiki/Les_Mis%C3%A9rables"), { kind: "item", id: "fr:Les Misérables" });
  assert.deepEqual(await id("https://en.wikisource.org/w/index.php?title=Frankenstein_(1818)&action=history"), { kind: "item", id: "en:Frankenstein (1818)" });
  assert.deepEqual(await id("https://de.wikisource.org/w/index.php?title=Faust_%E2%80%93_Der_Trag%C3%B6die_erster_Teil"), { kind: "item", id: "de:Faust – Der Tragödie erster Teil" });
  assert.deepEqual(await id("https://en.wikisource.org/wiki/Alice_in_Wonderland_in_Words_of_One_Syllable/Chapter_1"), { kind: "item", id: "en:Alice in Wonderland in Words of One Syllable/Chapter 1" });
  assert.deepEqual(await id("https://en.wikisource.org/wiki/Hamlet:_Prince_of_Denmark"), { kind: "item", id: "en:Hamlet: Prince of Denmark" });
  for (const url of [
    "https://fr.wikisource.org/wiki/Auteur:Victor_Hugo",
    "https://en.wikisource.org/wiki/Author:Lewis_Carroll",
    "https://en.wikisource.org/wiki/Special:Search?search=alice",
    "https://en.wikisource.org/wiki/Index:Frankenstein.djvu",
    "https://en.wikisource.org/wiki/Page:Frankenstein.djvu/9",
    "https://en.wikisource.org/wiki/Category:Novels",
    "https://en.wikisource.org/wiki/",
    "https://en.wikisource.org/w/index.php?action=history",
    "https://xx.wikisource.org/wiki/Foo",
    "https://en.wikipedia.org/wiki/Alice",
    "https://evil.example/en.wikisource.org/wiki/Foo",
    "https://en.wikisource.org.evil.example/wiki/Foo",
    "not a url",
  ]) assert.equal(await id(url), null, url);
  assert.equal(log.length, 0);
});

test("every request carries the User-Agent with its contact URL", async () => {
  const r = run((url) => (url.includes("action=parse") ? [200, fixture("parse-en.json")] : [200, fixture("search-en.json")]), ["en"]);
  await r.x.search("alice", null);
  await r.x.detail("en:Alice's Adventures in Wonderland (1866)");
  assert.equal(r.log.length, 2);
  for (const l of r.log) assert.equal(l.headers["user-agent"], UA);
  assert.match(UA, /\+https:\/\/github\.com\/marcosfariasdevops\/tyba-official-extensions\)$/);
});
