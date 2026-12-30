// Runs the bundled extension against answers recorded from a throwaway Navidrome 0.65.0 (tests/fixtures/navidrome.json: address, user and image tokens replaced). The harness cannot pass settings yet, so replay does not cover them.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const SERVER = "http://navidrome.test:4533";
const code = (await build({ entryPoints: [new URL("../src/index.ts", import.meta.url).pathname], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const fx = JSON.parse(readFileSync(new URL("./fixtures/navidrome.json", import.meta.url), "utf8"));
const wrap = (r) => JSON.stringify({ "subsonic-response": r });

/** Answers http by endpoint (and list type); a call without an answer is a 404 and lands in `missed`. */
function run({ cfg = { server: SERVER, username: "tyba", secret: "throwaway-pw" }, saved = { salt: "c19b2d" }, answers = {} } = {}) {
  const log = [];
  const missed = [];
  const data = new Map(Object.entries(saved));
  globalThis.store = { get: (k) => data.get(k) ?? null, set: (k, v) => void (v === null ? data.delete(k) : data.set(k, v)) };
  globalThis.settings = { get: (k) => cfg[k] ?? null };
  globalThis.grants = { domains: [] };
  globalThis.http = {
    fetch: (url, o) => globalThis.http.get(url, o),
    get: async (url) => {
      const u = new URL(url);
      log.push(u);
      const ep = u.pathname.replace("/rest/", "");
      const key = ep === "getAlbumList2" ? `getAlbumList2:${u.searchParams.get("type")}` : ep;
      const hit = answers[key] ?? fx[key];
      if (!hit) {
        missed.push(key);
        return { url, status: 404, headers: {}, body: "" };
      }
      return { url, status: 200, headers: {}, body: wrap(hit) };
    },
  };
  new Function(code)();
  return { x: globalThis.extension, log, missed, data };
}

const ID = { artist: "4kqFOAfzcbEE22Bin8jHjV", album: "0vJpY8QHqAkBN93njGsL6H", song: "51NmJEzqlofYk4QxV8Lk8y" };
const id = (raw) => `${SERVER}/${raw}`;

test("password login sends the salted token, never the password", async () => {
  const { x, log, data } = run({ saved: { salt: "c19b2d" }, cfg: { server: SERVER, username: "tyba", secret: "sesame" } });
  await x.feed(null, "newest");
  const q = log[0].searchParams;
  assert.equal(q.get("u"), "tyba");
  assert.equal(q.get("s"), "c19b2d");
  // the example of the Subsonic API docs: md5("sesame" + "c19b2d")
  assert.equal(q.get("t"), "26719a1196d2a940705a59634eb18eab");
  assert.equal(q.get("p"), null);
  assert.equal(q.get("apiKey"), null);
  assert.equal(q.get("f"), "json");
  assert.ok(![...data.values()].some((v) => v.includes("sesame")));
});

test("a first call makes and keeps a salt", async () => {
  const { x, log, data } = run({ saved: {} });
  await x.feed(null, "newest");
  assert.match(data.get("salt"), /^[0-9a-f]{12}$/);
  assert.equal(log[0].searchParams.get("s"), data.get("salt"));
});

test("md5 handles non-ASCII passwords and long input", async () => {
  const { x, log } = run({ cfg: { server: SERVER, username: "tyba", secret: "pässwörd-" + "x".repeat(100) }, saved: { salt: "ab" } });
  await x.feed(null, "newest");
  assert.match(log[0].searchParams.get("t"), /^[0-9a-f]{32}$/);
});

test("without a user name the secret goes out as an API key and nothing else", async () => {
  const { x, log } = run({ cfg: { server: SERVER, username: "", secret: "KEY123" } });
  await x.feed(null, "newest");
  const q = log[0].searchParams;
  assert.equal(q.get("apiKey"), "KEY123");
  for (const k of ["u", "t", "s", "p"]) assert.equal(q.get(k), null);
});

test("missing settings and a bad address say what to fix", async () => {
  await assert.rejects(run({ cfg: {} }).x.feed(null), /set the server address/);
  await assert.rejects(run({ cfg: { server: "navidrome.test", secret: "x" } }).x.feed(null), /must start with http/);
});

test("a refused password is a plain error", async () => {
  const { x } = run({ answers: { "getAlbumList2:newest": fx.bad["subsonic-response"] } });
  await assert.rejects(x.feed(null, "newest"), /refused the user name or password/);
});

test("a refused API key on a server without apiKeyAuthentication says so", async () => {
  const { x, log } = run({
    cfg: { server: SERVER, username: "", secret: "KEY" },
    answers: { "getAlbumList2:newest": { status: "failed", error: { code: 44, message: "Invalid API key" } }, getOpenSubsonicExtensions: { status: "ok", openSubsonicExtensions: [{ name: "songLyrics", versions: [1] }] } },
  });
  await assert.rejects(x.feed(null, "newest"), /no API key sign-in/);
  assert.ok(log.some((u) => u.pathname.endsWith("getOpenSubsonicExtensions")));
});

test("gonic answers an API key with error 10; the hint is the same", async () => {
  const { x } = run({
    cfg: { server: SERVER, username: "", secret: "KEY" },
    answers: { "getAlbumList2:newest": { status: "failed", type: "gonic", error: { code: 10, message: 'please provide a "u" parameter' } }, getOpenSubsonicExtensions: { status: "ok", openSubsonicExtensions: [] } },
  });
  await assert.rejects(x.feed(null, "newest"), /no API key sign-in/);
});

test("a refused API key on a server with apiKeyAuthentication is the key's fault", async () => {
  const { x } = run({ cfg: { server: SERVER, username: "", secret: "KEY" }, answers: { "getAlbumList2:newest": { status: "failed", error: { code: 44 } } } });
  await assert.rejects(x.feed(null, "newest"), /refused the API key: enter a user name, or paste a valid API key/);
});

test("something that is not a Subsonic server is reported as such", async () => {
  const { x } = run();
  globalThis.http.get = async (url) => ({ url, status: 200, headers: {}, body: "<html>" });
  await assert.rejects(x.feed(null, "newest"), /did not answer with JSON/);
});

test("feeds lists newest, recent, random and starred", async () => {
  const { x } = run();
  assert.deepEqual((await x.feeds()).map((f) => f.id), ["newest", "recent", "random", "starred"]);
});

test("the newest feed lists albums as series cards with the server in the id", async () => {
  const { x, log, missed } = run();
  const p = await x.feed(null, "newest");
  assert.deepEqual(missed, []);
  assert.equal(log[0].searchParams.get("type"), "newest");
  assert.equal(p.items.length, 1);
  const a = p.items[0];
  assert.equal(a.id, id(ID.album));
  assert.equal(a.kind, "series");
  assert.equal(a.type, "music");
  assert.equal(a.title, "Test Album");
  assert.deepEqual(a.creator, { id: id(ID.artist), name: "Test Artist" });
  assert.equal(a.publishedAtMillis, Date.parse("2026-12-09T16:40:53.958920163Z"));
  assert.equal(p.nextCursor, "1");
});

test("recent and random feeds ask for their list type; random has no second page", async () => {
  const { x, log } = run();
  await x.feed(null, "recent");
  const r = await x.feed(null, "random");
  assert.deepEqual(log.map((u) => u.searchParams.get("type")), ["recent", "random"]);
  assert.equal(r.nextCursor, null);
  await assert.rejects(x.feed(null, "nope"), /no feed/);
});

test("a full page has a next cursor that becomes the offset", async () => {
  const album = fx["getAlbumList2:newest"].albumList2.album[0];
  const full = { status: "ok", albumList2: { album: Array.from({ length: 30 }, (_, i) => ({ ...album, id: "a" + i })) } };
  const { x, log } = run({ answers: { "getAlbumList2:newest": full } });
  const p = await x.feed(null, "newest");
  assert.equal(p.nextCursor, "30");
  await x.feed(p.nextCursor, "newest");
  assert.equal(log[1].searchParams.get("offset"), "30");
});

test("a short page does not end the list, an empty one does (a server may cap the page)", async () => {
  const album = fx["getAlbumList2:newest"].albumList2.album[0];
  const some = { status: "ok", albumList2: { album: [album, album] } };
  const { x } = run({ answers: { "getAlbumList2:newest": some } });
  assert.equal((await x.feed(null, "newest")).nextCursor, "2");
  const none = run({ answers: { "getAlbumList2:newest": { status: "ok", albumList2: {} } } });
  assert.equal((await none.x.feed("2", "newest")).nextCursor, null);
});

test("search pages albums and songs by what came back", async () => {
  const { x, log } = run();
  const p = await x.search("tone", null);
  assert.equal(p.nextCursor, "0:3");
  await x.search("tone", p.nextCursor);
  assert.equal(log[1].searchParams.get("albumOffset"), "0");
  assert.equal(log[1].searchParams.get("songOffset"), "3");
});

test("links go to Navidrome's own pages, and to the server address elsewhere", async () => {
  const nd = run();
  const p = await nd.x.feed(null, "newest");
  assert.equal(p.items[0].url, `${SERVER}/app/#/album/${ID.album}/show`);
  assert.equal((await nd.x.creator(id(ID.artist))).url, `${SERVER}/app/#/artist/${ID.artist}/show`);
  const other = run({ answers: { "getAlbumList2:newest": { ...fx["getAlbumList2:newest"], type: "gonic" } } });
  assert.equal((await other.x.feed(null, "newest")).items[0].url, SERVER);
});

test("the starred feed has albums, then songs with their album as entry", async () => {
  const { x } = run();
  const p = await x.feed(null, "starred");
  assert.deepEqual(p.items.map((i) => i.kind), ["series", "media"]);
  const s = p.items[1];
  assert.equal(s.id, id(ID.song));
  assert.equal(s.durationSeconds, 3);
  assert.deepEqual(s.entry, { seriesId: id(ID.album), seriesTitle: "Test Album", sectionId: "tracks", section: null, number: 1 });
});

test("search3 asks for albums and songs, no artists", async () => {
  const { x, log, missed } = run();
  const p = await x.search("tone", null);
  assert.deepEqual(missed, []);
  const q = log[0].searchParams;
  assert.equal(q.get("query"), "tone");
  assert.equal(q.get("artistCount"), "0");
  assert.equal(q.get("albumCount"), "30");
  assert.equal(q.get("songCount"), "30");
  assert.equal(p.items.length, fx.search3.searchResult3.song.length + (fx.search3.searchResult3.album?.length ?? 0));
  assert.ok(p.items.every((i) => i.type === "music"));
});

test("search with no hit is an empty page", async () => {
  const { x } = run({ answers: { search3: { status: "ok", searchResult3: {} } } });
  assert.deepEqual(await x.search("zzzz", null), { items: [], nextCursor: null });
});

test("a song's detail has album, year and genre", async () => {
  const { x } = run();
  const d = await x.detail(id(ID.song));
  assert.equal(d.item.title, "Tone 1");
  assert.equal(d.category, "Test");
  assert.equal(d.description, "Album: Test Album\nYear: 2020\nGenre: Test");
});

test("an album is a series with one Tracks section of songs in order", async () => {
  const { x } = run();
  const s = await x.series(id(ID.album));
  assert.equal(s.title, "Test Album");
  assert.equal(s.type, "music");
  assert.equal(s.entryLabel, "track");
  assert.deepEqual(s.sections.map((q) => [q.id, q.entryCount]), [["tracks", 3]]);
  assert.deepEqual(s.creator, { id: id(ID.artist), name: "Test Artist" });
  const page = await x.section(id(ID.album), "tracks", null);
  assert.deepEqual(page.items.map((i) => i.title), ["Tone 1", "Tone 2", "Tone 3"]);
  assert.deepEqual(page.items.map((i) => i.entry.number), [1, 2, 3]);
  assert.equal(page.nextCursor, null);
});

test("cover art goes through getCoverArt with the login in the URL", async () => {
  const song = { ...fx.getSong.song, coverArt: "al-xyz" };
  const { x } = run({ answers: { getSong: { status: "ok", song } } });
  const t = new URL((await x.detail(id(ID.song))).item.thumbnail);
  assert.equal(t.pathname, "/rest/getCoverArt");
  assert.equal(t.searchParams.get("id"), "al-xyz");
  assert.equal(t.searchParams.get("size"), "480");
  assert.equal(t.searchParams.get("u"), "tyba");
  assert.equal(t.searchParams.get("p"), null);
});

test("an artist is a creator whose albums are listed as uploads", async () => {
  const { x, missed } = run();
  const c = await x.creator(id(ID.artist));
  assert.deepEqual(missed, []);
  assert.equal(c.name, "Test Artist");
  assert.equal(c.description, null);
  assert.equal(new URL(c.avatar).pathname, "/rest/getCoverArt");
  assert.equal(new URL(c.avatar).searchParams.get("id"), "ar-" + ID.artist);
  const p = await x.uploads(id(ID.artist), null);
  assert.deepEqual(p.items.map((i) => [i.title, i.kind]), [["Test Album", "series"]]);
  assert.equal(p.nextCursor, null);
});

test("an artist's biography loses its markup, and a server without getArtistInfo2 still works", async () => {
  const bio = run({ answers: { getArtistInfo2: { status: "ok", artistInfo2: { biography: 'Plays <a href="x">tones</a>.' } } } });
  assert.equal((await bio.x.creator(id(ID.artist))).description, "Plays tones.");
  const none = run({ answers: { getArtistInfo2: { status: "failed", error: { code: 0 } } } });
  assert.equal((await none.x.creator(id(ID.artist))).description, null);
});

test("nested markup in a biography leaves no tag behind", async () => {
  const { x } = run({ answers: { getArtistInfo2: { status: "ok", artistInfo2: { biography: "<scr<script>ipt>alert(1)</scr</script>ipt> a < b" } } } });
  const d = (await x.creator(id(ID.artist))).description;
  assert.ok(!/<script/i.test(d), d);
  assert.match(d, /alert\(1\)/);
  assert.match(d, /a < b/);
});

test("streams: the original file first, an mp3 fallback second", async () => {
  const { x } = run();
  const s = await x.streams(id(ID.song));
  assert.equal(s.streams.length, 2);
  const [raw, mp3] = s.streams;
  const u = new URL(raw.url);
  assert.equal(u.pathname, "/rest/stream");
  assert.equal(u.searchParams.get("id"), ID.song);
  assert.equal(u.searchParams.get("format"), "raw");
  assert.equal(u.searchParams.get("u"), "tyba");
  assert.equal(raw.kind, "audio-only");
  assert.equal(raw.mimeType, "audio/mpeg");
  assert.equal(raw.bitrate, 64000);
  assert.equal(new URL(mp3.url).searchParams.get("maxBitRate"), "192");
});

test("an id from another server is refused", async () => {
  const { x } = run();
  await assert.rejects(x.streams("http://other.test/abc"), /another server/);
  await assert.rejects(x.detail("abc"), /bad id/);
});

test("a missing song is an error with the server's reason", async () => {
  const { x } = run({ answers: { getSong: fx.notfound } });
  await assert.rejects(x.detail(id("nope")), /not found/);
});
