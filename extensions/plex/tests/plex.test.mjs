// Fixtures in ./fixtures: all but two are answers recorded from a real, unclaimed Plex Media Server 1.43.5 (podman, test media made with ffmpeg, 2026-11-27); the machine identifier is replaced with zeros.
// HAND-WRITTEN, NOT RECORDED: resources.json (plex.tv needs a real account token; shaped after Plex's documented /api/v2/resources answer, fake tokens and hosts) and continue.json (the recorded episode with a viewOffset added, because the throwaway server never kept a play position).
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const code = (await build({ entryPoints: [new URL("../src/index.ts", import.meta.url).pathname], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const fx = (n) => readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), "utf8");

const HOST = "192-168-1-10.abcdef0123456789.plex.direct:32400";
const BY_PATH = {
  "/library/sections": "sections",
  "/library/sections/1/all": "movies",
  "/library/sections/2/all": "shows",
  "/library/sections/3/albums": "albums",
  "/library/metadata/1": "movie",
  "/library/metadata/2": "show",
  "/library/metadata/2/children": "seasons",
  "/library/metadata/3/children": "season_episodes",
  "/library/metadata/4": "episode",
  "/library/metadata/6/children": "artist_albums",
  "/library/metadata/7": "albummeta",
  "/library/metadata/7/children": "album_tracks",
  "/library/metadata/8": "track",
  "/hubs/continueWatching/items": "continue",
  "/hubs/search": "search_test",
};

function run(set, { answer } = {}) {
  const calls = [];
  const kv = new Map();
  globalThis.settings = { get: (k) => set[k] ?? null };
  globalThis.store = { get: (k) => kv.get(k) ?? null, set: (k, v) => (v === null ? kv.delete(k) : kv.set(k, v)) };
  globalThis.grants = { domains: [] };
  globalThis.http = {
    get: async (url, opts = {}) => {
      calls.push({ url, headers: opts.headers ?? {} });
      if (answer) {
        const r = answer(url, opts);
        if (r) return r;
      }
      const u = new URL(url);
      if (u.host === "clients.plex.tv") return { status: 200, headers: {}, body: fx("resources") };
      const name = BY_PATH[u.pathname];
      if (!name) return { status: 404, headers: {}, body: "{}" };
      return { status: 200, headers: {}, body: fx(name) };
    },
  };
  new Function(code)();
  return { ext: globalThis.extension, calls, kv };
}

const viaPlexTv = { token: "FAKE-USER-TOKEN" };
const direct = { token: "FAKE-USER-TOKEN", server: "http://192.168.1.10:32400/" };

test("discovery: owned server, local plex.direct connection first, server's own token", async () => {
  const { ext, calls } = run(viaPlexTv);
  const page = await ext.feed(null, "lib:1");
  const resources = calls[0];
  assert.equal(resources.url, "https://clients.plex.tv/api/v2/resources?includeHttps=1");
  assert.equal(resources.headers["X-Plex-Token"], "FAKE-USER-TOKEN");
  assert.equal(resources.headers["X-Plex-Product"], "tyba");
  assert.match(resources.headers["X-Plex-Client-Identifier"], /^[0-9a-f]{32}$/);
  const lib = calls[1];
  assert.equal(new URL(lib.url).host, HOST);
  assert.equal(lib.headers["X-Plex-Token"], "FAKE-SERVER-TOKEN");
  assert.equal(page.items[0].id, `${HOST}/1`);
});

test("discovery: result and client id are kept in the store", async () => {
  const { ext, calls } = run(viaPlexTv);
  await ext.feeds();
  await ext.feeds();
  assert.equal(calls.filter((c) => c.url.includes("clients.plex.tv")).length, 1);
});

test("discovery: a rejected token and a missing server explain themselves", async () => {
  await assert.rejects(run(viaPlexTv, { answer: (u) => (u.includes("plex.tv") ? { status: 401, headers: {}, body: "" } : null) }).ext.feeds(), /rejected the token/);
  await assert.rejects(run(viaPlexTv, { answer: (u) => (u.includes("plex.tv") ? { status: 200, headers: {}, body: "[]" } : null) }).ext.feeds(), /no server of yours/);
});

test("direct server setting skips plex.tv and drops the trailing slash", async () => {
  const { ext, calls } = run(direct);
  const feeds = await ext.feeds();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://192.168.1.10:32400/library/sections");
  assert.equal(calls[0].headers["X-Plex-Token"], "FAKE-USER-TOKEN");
  assert.equal(calls[0].headers.accept, "application/json");
  assert.ok(feeds.length > 0);
});

test("missing token is an error before any request", async () => {
  const { ext, calls } = run({ server: "http://192.168.1.10:32400" });
  await assert.rejects(ext.feeds(), /set your Plex token/);
  await assert.rejects(ext.search("x", null), /set your Plex token/);
  assert.equal(calls.length, 0);
});

test("feeds: continue watching plus the movie, show and music libraries", async () => {
  const { ext } = run(direct);
  assert.deepEqual(await ext.feeds(), [
    { id: "continue", title: "Continue watching", type: "video" },
    { id: "next", title: "Next up", type: "video" },
    { id: "playlists", title: "Playlists" },
    { id: "lib:1", title: "Movies", type: "video" },
    { id: "lib:2", title: "TV Shows", type: "video" },
    { id: "lib:3", title: "Music", type: "music" },
  ]);
});

test("feed: movies, shows as series cards, albums for a music library", async () => {
  const { ext, calls } = run(direct);
  const movies = await ext.feed(null, "lib:1");
  assert.equal(movies.items[0].type, "video");
  assert.equal(movies.items[0].kind, "work");
  assert.equal(movies.items[0].id, "192.168.1.10:32400/1");
  assert.equal(movies.items[0].durationSeconds, 10);
  assert.match(movies.items[0].thumbnail, /^http:\/\/192\.168\.1\.10:32400\/photo\/:\/transcode\?.*url=%2Flibrary%2Fmetadata%2F1%2Fthumb%2F\d+&X-Plex-Token=FAKE-USER-TOKEN$/);
  assert.equal(movies.nextCursor, null);
  assert.equal(calls.at(-1).headers["X-Plex-Container-Start"], "0");
  assert.equal(calls.at(-1).headers["X-Plex-Container-Size"], "30");
  const shows = await ext.feed(null, "lib:2");
  assert.equal(shows.items[0].kind, "series");
  const albums = await ext.feed(null, "lib:3");
  assert.equal(albums.items[0].type, "music");
  assert.equal(albums.items[0].kind, "series");
  assert.deepEqual(albums.items[0].creator, { id: "192.168.1.10:32400/6", name: "Test Artist" });
  assert.ok(calls.some((c) => c.url.endsWith("/library/sections/3/albums")));
});

test("feed: a movie with no release date shows its year, never the day it was added", async () => {
  const added = Date.UTC(2026, 4, 1) / 1000;
  const metadata = [
    { ratingKey: "1", type: "movie", title: "A", year: 1954, addedAt: added },
    { ratingKey: "2", type: "movie", title: "B", year: 1954, addedAt: added, originallyAvailableAt: "1955-03-02" },
    { ratingKey: "3", type: "movie", title: "C", addedAt: added },
    { ratingKey: "4", type: "episode", title: "D", addedAt: added },
  ];
  const body = JSON.stringify({ MediaContainer: { size: 4, totalSize: 4, Metadata: metadata } });
  const { ext } = run(direct, { answer: (u) => (u.endsWith("/library/sections/1/all") ? { status: 200, headers: {}, body } : null) });
  const page = await ext.feed(null, "lib:1");
  assert.deepEqual(page.items.map((i) => i.publishedAtMillis), [Date.UTC(1954, 0, 1), Date.UTC(1955, 2, 2), null, added * 1000]);
});

test("feed: paging uses the container offset and total", async () => {
  const body = JSON.stringify({ MediaContainer: { size: 1, totalSize: 45, Metadata: [{ ratingKey: "9", type: "movie", title: "M" }] } });
  const { ext, calls } = run(direct, { answer: (u) => (u.endsWith("/library/sections/1/all") ? { status: 200, headers: {}, body } : null) });
  const p = await ext.feed(null, "lib:1");
  assert.equal(p.nextCursor, "1");
  await ext.feed("30", "lib:1");
  assert.equal(calls.at(-1).headers["X-Plex-Container-Start"], "30");
});

test("feed: continue watching lists episodes with their series", async () => {
  const { ext } = run(direct);
  const p = await ext.feed(null, "continue");
  assert.equal(p.items[0].title, "Episode 1");
  assert.equal(p.items[0].kind, undefined);
  assert.equal(p.items[0].entry.seriesId, "192.168.1.10:32400/2");
  assert.equal(p.items[0].entry.sectionId, "3");
  assert.equal(p.items[0].entry.number, 1);
});

test("feed: continue watching falls back to onDeck; an unknown feed throws", async () => {
  const { ext, calls } = run(direct, { answer: (u) => (u.includes("continueWatching") ? { status: 404, headers: {}, body: "" } : u.includes("/library/onDeck") ? { status: 200, headers: {}, body: fx("continue") } : null) });
  const p = await ext.feed(null, null);
  assert.ok(calls.some((c) => c.url.includes("/library/onDeck")));
  assert.equal(p.items[0].title, "Episode 1");
  await assert.rejects(run(direct).ext.feed(null, "nope"), /no feed/);
});

test("search: movies, shows, albums, episodes and tracks from the hubs", async () => {
  const { ext, calls } = run(direct);
  const p = await ext.search("test", null);
  assert.deepEqual(p.items.map((i) => [i.type, i.kind ?? "media", i.title]), [
    ["video", "series", "Test Drive (2019)"],
    ["music", "series", "Test Album"],
    ["video", "work", "VPT uat 2"],
  ]);
  assert.ok(calls[0].url.includes("/hubs/search?query=test&limit=30"));
  assert.equal(p.nextCursor, null);
});

test("search: a later page asks for a larger hub limit and slices", async () => {
  const search = JSON.parse(fx("search_test"));
  const shows = search.MediaContainer.Hub.find((h) => h.type === "show");
  const extra = Array.from({ length: 30 }, (_, i) => ({ ...shows.Metadata[0], ratingKey: String(100 + i), title: `Extra ${i}` }));
  shows.Metadata = [...shows.Metadata, ...extra];
  const { ext, calls } = run(direct, { answer: (u) => (u.includes("/hubs/search") ? { status: 200, headers: {}, body: JSON.stringify(search) } : null) });
  const first = await ext.search("test", null);
  assert.equal(first.items.length, 30);
  assert.equal(first.nextCursor, "30");
  const second = await ext.search("test", "30");
  assert.ok(calls.some((c) => c.url.includes("limit=60")));
  assert.ok(second.items.length > 0);
});

test("series: a show's seasons are its sections, the episodes come from section()", async () => {
  const { ext } = run(direct);
  const s = await ext.series("192.168.1.10:32400/2");
  assert.equal(s.title, "Test Drive (2019)");
  assert.equal(s.type, "video");
  assert.equal(s.sectionLabel, "season");
  assert.deepEqual(s.sections.map((x) => [x.id, x.title, x.number, x.entryCount]), [["3", "Season 1", 1, 2]]);
  const eps = await ext.section("192.168.1.10:32400/2", "3", null);
  assert.deepEqual(eps.items.map((i) => [i.id, i.entry.number]), [["192.168.1.10:32400/4", 1], ["192.168.1.10:32400/5", 2]]);
  assert.equal(eps.items[0].durationSeconds, 6);
});

test("series: an album is a music series with one tracks section; the artist lists albums", async () => {
  const { ext } = run(direct);
  const s = await ext.series("192.168.1.10:32400/7");
  assert.equal(s.type, "music");
  assert.equal(s.entryLabel, "track");
  assert.deepEqual(s.sections.map((x) => x.id), ["tracks"]);
  assert.equal(s.creator.name, "Test Artist");
  const tracks = await ext.section("192.168.1.10:32400/7", "tracks", null);
  assert.deepEqual(tracks.items.map((i) => [i.title, i.type, i.entry.number]), [["First Song", "music", 1], ["Second Song", "music", 2]]);
  const albums = await ext.uploads("192.168.1.10:32400/6", null);
  assert.deepEqual(albums.items.map((i) => [i.title, i.kind]), [["Test Album", "series"]]);
});

test("detail: a movie's item and summary; a bad id throws", async () => {
  const { ext } = run(direct);
  const d = await ext.detail("192.168.1.10:32400/1");
  assert.equal(d.item.title, "VPT uat 2");
  assert.equal(d.item.type, "video");
  assert.equal(d.item.kind, "work");
  assert.equal(d.year, null);
  assert.deepEqual(d.genres, []);
  await assert.rejects(ext.detail("nohost"), /bad id/);
  await assert.rejects(ext.detail("10.0.0.1:32400/1"), /server not configured/);
});

test("detail: chapters and similar titles when Plex has them", async () => {
  const movie = JSON.parse(fx("movie"));
  movie.MediaContainer.Metadata[0].Chapter = [
    { tag: "Open", startTimeOffset: 0 },
    { tag: "Close", startTimeOffset: 5000 },
  ];
  const similar = { MediaContainer: { Metadata: [{ ratingKey: "9", type: "movie", title: "Other" }] } };
  const { ext } = run(direct, {
    answer: (u) => {
      const path = new URL(u).pathname;
      if (path === "/library/metadata/1") return { status: 200, headers: {}, body: JSON.stringify(movie) };
      if (path === "/library/metadata/1/similar") return { status: 200, headers: {}, body: JSON.stringify(similar) };
      return null;
    },
  });
  const d = await ext.detail("192.168.1.10:32400/1");
  assert.deepEqual(d.chapters, [{ title: "Open", startSeconds: 0 }, { title: "Close", startSeconds: 5 }]);
  assert.equal(d.related[0].title, "Other");
});

test("detail: a movie sends year and genres when Plex has them", async () => {
  const movie = JSON.parse(fx("movie"));
  movie.MediaContainer.Metadata[0].year = 2020;
  movie.MediaContainer.Metadata[0].Genre = [{ tag: "Documentary" }, { tag: "Short" }];
  const { ext } = run(direct, { answer: (u) => (new URL(u).pathname === "/library/metadata/1" ? { status: 200, headers: {}, body: JSON.stringify(movie) } : null) });
  const d = await ext.detail("192.168.1.10:32400/1");
  assert.equal(d.item.kind, "work");
  assert.equal(d.year, 2020);
  assert.deepEqual(d.genres, ["Documentary", "Short"]);
});

test("streams: a movie gives direct play, HLS and the sidecar subtitle", async () => {
  const { ext } = run(direct);
  const s = await ext.streams("192.168.1.10:32400/1");
  const [direct1, hls] = s.streams;
  assert.equal(direct1.kind, "progressive");
  assert.equal(direct1.mimeType, "video/mp4");
  assert.equal(direct1.height, 360);
  assert.match(direct1.url, /^http:\/\/192\.168\.1\.10:32400\/library\/parts\/1\/\d+\/file\.mp4\?X-Plex-Token=FAKE-USER-TOKEN$/);
  assert.equal(hls.kind, "hls");
  const u = new URL(hls.url);
  assert.equal(u.pathname, "/video/:/transcode/universal/start.m3u8");
  assert.equal(u.searchParams.get("path"), "/library/metadata/1");
  assert.equal(u.searchParams.get("protocol"), "hls");
  assert.equal(u.searchParams.get("X-Plex-Token"), "FAKE-USER-TOKEN");
  assert.match(u.searchParams.get("session"), /^tyba-/);
  assert.equal(s.playerHeaders["X-Plex-Token"], "FAKE-USER-TOKEN");
  assert.equal(s.subtitles.length, 1);
  assert.deepEqual(s.subtitles[0], { url: "http://192.168.1.10:32400/library/streams/7?X-Plex-Token=FAKE-USER-TOKEN", language: "en", label: "English (SRT External)", format: "srt" });
});

test("streams: a track gives the audio file and an MP3 transcode, no subtitles", async () => {
  const { ext } = run(direct);
  const s = await ext.streams("192.168.1.10:32400/8");
  assert.equal(s.streams[0].kind, "audio-only");
  assert.equal(s.streams[0].mimeType, "audio/mpeg");
  assert.ok(s.streams[0].url.includes("/library/parts/4/"));
  assert.ok(s.streams[1].url.includes("/music/:/transcode/universal/start.mp3?"));
  assert.deepEqual(s.subtitles, []);
});

test("streams: a plex.direct id of the same server uses https and the discovered token", async () => {
  const { ext, calls } = run(viaPlexTv);
  await ext.streams(`${HOST}/8`);
  assert.equal(calls.at(-1).headers["X-Plex-Token"], "FAKE-SERVER-TOKEN");
  assert.ok(calls.at(-1).url.startsWith(`https://${HOST}/library/metadata/8`));
});
