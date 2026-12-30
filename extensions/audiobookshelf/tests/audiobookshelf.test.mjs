// Runs the bundled extension against answers in the shape of Audiobookshelf 3.0.1 (throwaway server, 2026-12-30).
import { build } from "esbuild";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;

const SERVER = "http://abs.test:13378";
const TOKEN = "throwaway-token";
const BOOK_LIB = "lib-books";
const POD_LIB = "lib-pods";
const BOOK = {
  id: "book-1", mediaType: "book", addedAt: 1000,
  media: { metadata: { title: "Test Book", authorName: "Test Author", narrators: ["A Reader"], description: "A <b>book</b>" }, coverPath: "/x.jpg", duration: 7, numTracks: 2, numAudioFiles: 2,
    tracks: [
      { index: 1, title: "01.mp3", duration: 3, startOffset: 0, contentUrl: "/api/items/book-1/file/1", mimeType: "audio/mpeg" },
      { index: 2, title: "02.mp3", duration: 4, startOffset: 3, contentUrl: "/api/items/book-1/file/2", mimeType: "audio/mpeg" },
    ] },
};
const SHOW = {
  id: "show-1", mediaType: "podcast", addedAt: 2000,
  media: { metadata: { title: "Test Show", description: "A show" }, coverPath: null, numEpisodes: 1,
    episodes: [{ id: "ep-1", title: "ep1", duration: 2, publishedAt: 1500, description: "Hello" }] },
};

function run(table, set = { server: SERVER, token: TOKEN }) {
  const log = [];
  const missed = [];
  globalThis.settings = { get: (k) => set[k] ?? null };
  globalThis.store = { get: () => null, set: () => {} };
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      const key = (o.method ?? "GET") + " " + url.slice(SERVER.length);
      log.push({ key, headers: o.headers ?? {}, body: o.body });
      const hit = table[key];
      if (!hit) missed.push(key);
      return { url, status: hit ? hit[0] : 404, headers: {}, body: hit ? (typeof hit[1] === "string" ? hit[1] : JSON.stringify(hit[1])) : "" };
    },
  };
  new Function(code)();
  return { x: globalThis.extension, log, missed };
}

const libs = { libraries: [{ id: BOOK_LIB, name: "Audiobooks", mediaType: "book" }, { id: POD_LIB, name: "Podcasts", mediaType: "podcast" }] };

test("feeds list Continue listening and one section per library", async () => {
  const { x, log, missed } = run({ "GET /api/libraries": [200, libs] });
  assert.deepEqual(await x.feeds(), [
    { id: "continue", title: "Continue listening", type: "audiobook" },
    { id: "lib:" + BOOK_LIB, title: "Audiobooks", type: "audiobook" },
    { id: "lib:" + POD_LIB, title: "Podcasts", type: "podcast" },
  ]);
  assert.deepEqual(missed, []);
  assert.equal(log[0].headers.Authorization, "Bearer " + TOKEN);
});

test("a book library feed lists audiobooks and pages", async () => {
  const { x, missed } = run({
    ["GET /api/libraries/" + BOOK_LIB + "/items?limit=30&page=0&sort=addedAt&desc=1&minified=1"]: [200, { results: [BOOK], total: 1 }],
  });
  const page = await x.feed(null, "lib:" + BOOK_LIB);
  assert.deepEqual(missed, []);
  assert.equal(page.items[0].type, "audiobook");
  assert.equal(page.items[0].title, "Test Book");
  assert.deepEqual(page.items[0].narrators, ["A Reader"]);
  assert.match(page.items[0].thumbnail, /\/api\/items\/book-1\/cover\?token=/);
  assert.equal(page.nextCursor, null);
});

test("a podcast library lists series cards", async () => {
  const { x } = run({
    ["GET /api/libraries/" + POD_LIB + "/items?limit=30&page=0&sort=addedAt&desc=1&minified=1"]: [200, { results: [SHOW], total: 1 }],
  });
  const page = await x.feed(null, "lib:" + POD_LIB);
  assert.equal(page.items[0].kind, "series");
  assert.equal(page.items[0].type, "podcast");
});

test("search walks every library", async () => {
  const { x, missed } = run({
    "GET /api/libraries": [200, libs],
    ["GET /api/libraries/" + BOOK_LIB + "/search?q=Test"]: [200, { book: [{ libraryItem: BOOK }] }],
    ["GET /api/libraries/" + POD_LIB + "/search?q=Test"]: [200, { podcast: [{ libraryItem: SHOW }] }],
  });
  const page = await x.search("Test", null);
  assert.deepEqual(missed, []);
  assert.deepEqual(page.items.map((i) => i.id), ["book-1", "show-1"]);
});

test("detail of a book lists tracks as parts and strips the description", async () => {
  const { x, missed } = run({ "GET /api/items/book-1?expanded=1": [200, BOOK] });
  const d = await x.detail("book-1");
  assert.deepEqual(missed, []);
  assert.equal(d.parts.length, 2);
  assert.equal(d.parts[0].id, "book-1/t1");
  assert.equal(d.partsKind, "parts");
  assert.equal(d.description, "A book");
  assert.deepEqual(d.narrators, ["A Reader"]);
});

test("streams of a track start a play session and carry the token on the file URL", async () => {
  const { x, missed } = run({
    "POST /api/items/book-1/play": [200, { audioTracks: BOOK.media.tracks }],
  });
  const s = await x.streams("book-1/t2");
  assert.deepEqual(missed, []);
  assert.equal(s.streams[0].url, SERVER + "/api/items/book-1/file/2?token=" + TOKEN);
  await assert.rejects(x.streams("book-1/t9"), /no audio file/);
});

test("a podcast series lists its episodes", async () => {
  const { x } = run({ "GET /api/items/show-1?expanded=1": [200, SHOW] });
  const s = await x.series("show-1");
  assert.equal(s.sections[0].id, "episodes");
  const page = await x.section("show-1", "episodes", null);
  assert.equal(page.items[0].id, "show-1/ep-1");
  assert.equal(page.items[0].entry.seriesId, "show-1");
});

test("progress maps the server's currentTime onto a chapter", async () => {
  const { x } = run({
    "GET /api/me/progress/book-1": [200, { currentTime: 4, lastUpdate: 50 }],
    "GET /api/items/book-1?expanded=1": [200, BOOK],
  });
  assert.deepEqual(await x.progress("book-1"), { partId: "book-1/t2", positionSeconds: 1, updatedAtMillis: 50 });
});

test("setProgress writes currentTime from the chapter offset", async () => {
  const { x, log } = run({
    "GET /api/items/book-1?expanded=1": [200, BOOK],
    "PATCH /api/me/progress/book-1": [200, {}],
  });
  await x.setProgress("book-1", "book-1/t2", 1.5, false);
  const patch = log.find((e) => e.key.startsWith("PATCH"));
  assert.deepEqual(JSON.parse(patch.body), { duration: 7, currentTime: 4.5, progress: 4.5 / 7 });
});

test("a refused token says so", async () => {
  const { x } = run({ "GET /api/libraries": [401, {}] });
  await assert.rejects(x.feeds(), /token was refused/);
});
