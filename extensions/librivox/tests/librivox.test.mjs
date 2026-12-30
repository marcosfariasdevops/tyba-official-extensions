// Runs the bundled extension against responses trimmed from librivox.org (fetched 2026-12-30).
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const lib = await import("data:text/javascript," + encodeURIComponent((await build({ entryPoints: [src], bundle: true, write: false, format: "esm", target: "es2023" })).outputFiles[0].text));
const fixture = (n) => readFileSync(new URL("./fixtures/" + n, import.meta.url), "utf8");
const UA = "tyba-official-extensions/0.1.0 (librivox; +https://github.com/marcosfariasdevops/tyba-official-extensions)";
const API = "https://librivox.org/api/feed";
const catalog = (extra, offset = 0, limit = 50) => {
  const q = { format: "json", coverart: "1", limit: String(limit), offset: String(offset), ...extra };
  return API + "/audiobooks/?" + Object.entries(q).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
};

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

test("search sends the User-Agent and lists audiobooks", async () => {
  const url = catalog({ title: "magi" });
  const { x, log, missed } = run({ [url]: [200, fixture("search-magi.json")] });
  const page = await x.search(" magi ", null);
  assert.deepEqual(missed, []);
  assert.equal(log[0].headers["user-agent"], UA);
  assert.ok(page.items.length >= 1);
  assert.equal(page.items[0].type, "audiobook");
  assert.equal(page.items[0].id, "821");
  assert.equal(page.items[0].title, "Magi");
  assert.equal(page.items[0].language, "en");
  assert.match(page.items[0].thumbnail, /^https:\/\/archive\.org\/download\/magi_librivox\//);
});

test("an empty title search falls back to author", async () => {
  const { x, missed } = run({
    [catalog({ title: "Yeats" })]: [404, ""],
    [catalog({ author: "Yeats" })]: [200, fixture("search-magi.json")],
  });
  const page = await x.search("Yeats", null);
  assert.deepEqual(missed, []);
  assert.equal(page.items[0].id, "821");
});

test("the latest feed pages by offset", async () => {
  const books = JSON.parse(fixture("feed-latest.json"));
  while (books.books.length < 50) books.books.push({ ...books.books[0], id: String(10000 + books.books.length) });
  const { x, missed } = run({ [catalog({ sort_order: "desc" })]: [200, JSON.stringify(books)] });
  assert.deepEqual(await x.feeds(), [{ id: "latest", title: "Latest", type: "audiobook" }]);
  const page = await x.feed(null, "latest");
  assert.deepEqual(missed, []);
  assert.equal(page.items.length, 50);
  assert.equal(page.nextCursor, "50");
});

test("detail lists chapters as parts and names the narrators", async () => {
  const { x, missed } = run({ [catalog({ id: "821", extended: "1" }, 0, 1)]: [200, fixture("book-821.json")] });
  const d = await x.detail("821");
  assert.deepEqual(missed, []);
  assert.equal(d.item.type, "audiobook");
  assert.equal(d.item.creator.name, "William Butler Yeats");
  assert.equal(d.parts.length, 14);
  assert.equal(d.parts[0].id, "821/133518");
  assert.equal(d.partsKind, "parts");
  assert.ok(d.narrators.includes("Annie Coleman Rothenberg"));
  assert.doesNotMatch(d.description, /<em>/);
  assert.match(d.description, /The Magi/);
});

test("streams checks the chapter against the book and returns the archive.org MP3", async () => {
  const { x, missed } = run({ [catalog({ id: "821", extended: "1" }, 0, 1)]: [200, fixture("book-821.json")] });
  const s = await x.streams("821/133518");
  assert.deepEqual(missed, []);
  assert.equal(s.streams[0].kind, "audio-only");
  assert.equal(s.streams[0].url, "https://www.archive.org/download/magi_librivox/magi_yeats_apc_64kb.mp3");
  await assert.rejects(x.streams("821/1"), /no audio file/);
  await assert.rejects(x.detail("nope"), /bad book id/);
});

test("429 pauses the extension until Retry-After passes", async () => {
  const { x, log } = run({ [catalog({ title: "magi" })]: [429, "", { "retry-after": "30" }] });
  await assert.rejects(x.search("magi", null), /try again in 30 s/);
  await assert.rejects(x.search("magi", null), /try again in \d+ s/);
  assert.equal(log.length, 1);
});

test("language names become BCP 47", () => {
  assert.equal(lib.bcp47Of("English"), "en");
  assert.equal(lib.bcp47Of("Portuguese"), "pt");
  assert.equal(lib.bcp47Of("Klingon"), null);
});
