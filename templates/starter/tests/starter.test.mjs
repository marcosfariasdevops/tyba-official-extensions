// Runs the bundled extension against answers written by hand in the shape of the example API.
// Every extension in this repo tests the same way: bundle src/index.ts, put fake globals (http, settings, store) in place, call the extension.
import { build } from "esbuild";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;

const API = "https://api.example.org/v1";
const FILM = { id: "f1", kind: "film", title: "A Film", author: "A. Maker", seconds: 600, cover: "https://media.example.org/f1.jpg", published: "2020-01-02" };
const BOOK = { id: "b1", kind: "audiobook", title: "A Book", author: "A. Writer", narrators: ["N. Reader"], chapters: [{ id: "c1", title: "One", seconds: 60 }, { id: "c2", title: "Two", seconds: 90 }], description: "About" };

/** table maps a URL (after ${API}) to [status, body]; a URL it lacks is recorded in missed and answers 404. */
function run(table = {}, setting = {}) {
  const log = [];
  const missed = [];
  globalThis.settings = { get: (k) => setting[k] ?? null };
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      log.push({ url, headers: o.headers });
      const hit = table[url.slice(API.length)];
      if (!hit) missed.push(url);
      return { url, status: hit ? hit[0] : 404, headers: hit?.[2] ?? {}, body: hit ? JSON.stringify(hit[1]) : "" };
    },
  };
  new Function(code)();
  return { x: globalThis.extension, log, missed };
}

test("each item carries its own type, whatever the source it came from", async () => {
  const { x, missed } = run({ "/items?q=a&kind=film": [200, { items: [FILM, BOOK], next: "2" }] });
  const page = await x.search(" a ", null, "films");
  assert.deepEqual(missed, []);
  assert.deepEqual(page.items.map((i) => [i.id, i.type]), [["f1", "video"], ["b1", "audiobook"]]);
  assert.deepEqual(page.items[1].narrators, ["N. Reader"]);
  assert.equal(page.items[0].publishedAtMillis, Date.parse("2020-01-02"));
  assert.equal(page.nextCursor, "2");
});

test("feeds name their type; the source decides which one", async () => {
  const { x } = run();
  assert.deepEqual(await x.feeds("films"), [{ id: "popular", title: "Popular", type: "video" }, { id: "new", title: "New", type: "video" }]);
  assert.equal((await x.feeds("audiobooks"))[0].type, "audiobook");
  assert.equal((await x.feeds(null))[0].type, "video");
});

test("a feed asks the source's kind and the section's sort, and passes the cursor on", async () => {
  const { x, missed } = run({ "/items?kind=audiobook&sort=new&cursor=7": [200, { items: [BOOK], next: null }] });
  const page = await x.feed("7", "new", "audiobooks");
  assert.deepEqual(missed, []);
  assert.equal(page.items.length, 1);
  assert.equal(page.nextCursor, null);
  await assert.rejects(() => x.feed(null, "nope", "films"), /unknown feed/);
});

test("an audiobook's chapters are parts, a film has none", async () => {
  const { x } = run({ "/items/b1": [200, BOOK], "/items/f1": [200, FILM] });
  const book = await x.detail("b1");
  assert.equal(book.partsKind, "parts");
  assert.deepEqual(book.parts.map((p) => p.id), ["b1/c1", "b1/c2"]);
  assert.equal((await x.detail("f1")).parts, undefined);
});

test("streams take a part id or an item id, and the user's quality comes first", async () => {
  const files = [{ url: "https://media.example.org/a.mp4", height: 1080 }, { url: "https://media.example.org/b.mp4", height: 720 }];
  const { x } = run({ "/items/f1/media": [200, files], "/items/b1/media?chapter=c2": [200, [{ url: "https://media.example.org/c2.mp3" }]] });
  assert.deepEqual((await x.streams("f1")).streams.map((s) => s.height), [720, 1080]);
  assert.deepEqual((await x.streams("b1/c2")).streams, [{ url: "https://media.example.org/c2.mp3", kind: "audio-only", height: null }]);
  // run() puts fresh globals in place, so the next one is made after the calls above
  const hd = run({ "/items/f1/media": [200, files] }, { quality: "1080" });
  assert.deepEqual((await hd.x.streams("f1")).streams.map((s) => s.height), [1080, 720]);
});

test("errors name the extension, and a 429 says when to come back", async () => {
  await assert.rejects(() => run({ "/items/x": [500, {}] }).x.detail("x"), /Example Library: HTTP 500/);
  await assert.rejects(() => run({ "/items/x": [429, {}, { "retry-after": "30" }] }).x.detail("x"), /in 30 s/);
});

test("resolveUrl claims the extension's links and nothing else", async () => {
  const { x } = run();
  assert.deepEqual(await x.resolveUrl("https://example.org/items/f1"), { kind: "item", id: "f1" });
  assert.equal(await x.resolveUrl("https://other.org/items/f1"), null);
});
