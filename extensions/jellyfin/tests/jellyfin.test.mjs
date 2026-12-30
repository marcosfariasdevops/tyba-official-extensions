// Runs the bundled extension against exchanges recorded from a live Jellyfin 12.4.0 (tests/fixtures, made by record.mjs; the harness cannot pass settings yet, so replay does not cover them).
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const SERVER = "http://jellyfin.test:8096";
const code = (await build({ entryPoints: [new URL("../src/index.ts", import.meta.url).pathname], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const fixture = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), "utf8"));
const ids = fixture("ids");
const raw = (id) => id.slice(id.lastIndexOf("/") + 1);

/** Answers http from the named fixtures by method and URL; anything else is a 404 and is listed in `missed`. */
function run(names, { cfg = { server: SERVER, username: "tyba", password: "secret-pw" }, saved = {} } = {}) {
  const table = new Map();
  for (const n of names) for (const c of fixture(n)) table.set(`${c.method} ${c.url}`, c);
  const log = [];
  const missed = [];
  const data = new Map(Object.entries(saved));
  globalThis.store = { get: (k) => data.get(k) ?? null, set: (k, v) => void (v === null ? data.delete(k) : data.set(k, v)) };
  globalThis.settings = { get: (k) => cfg[k] ?? null };
  globalThis.grants = { domains: [] };
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      const method = o.method ?? "GET";
      log.push({ method, url, headers: o.headers, body: o.body });
      const hit = table.get(`${method} ${url}`);
      if (!hit) {
        // why: Next up, playlists and similar are new; older recordings do not hold them, and an empty list is a valid server answer
        if (/\/Shows\/NextUp|includeItemTypes=Playlist|\/Similar\?|\/Playlists\//.test(url)) {
          return { url, status: 200, headers: {}, body: JSON.stringify({ Items: [], TotalRecordCount: 0 }) };
        }
        missed.push(`${method} ${url}`);
        return { url, status: 404, headers: {}, body: "" };
      }
      return { url, status: hit.status, headers: {}, body: typeof hit.body === "string" ? hit.body : JSON.stringify(hit.body) };
    },
  };
  new Function(code)();
  return { x: globalThis.extension, log, missed, data };
}

test("signs in once with the MediaBrowser header, keeps only token and user id, and reuses the token", async () => {
  const { x, log, missed, data } = run(["feeds"]);
  await x.feeds();
  await x.feeds();
  assert.deepEqual(missed, []);
  const logins = log.filter((l) => l.url.endsWith("/Users/AuthenticateByName"));
  assert.equal(logins.length, 1);
  assert.equal(logins[0].method, "POST");
  assert.deepEqual(JSON.parse(logins[0].body), { Username: "tyba", Pw: "secret-pw" });
  assert.equal(logins[0].headers.Authorization, 'MediaBrowser Client="tyba", Device="tyba", DeviceId="' + data.get("deviceId") + '", Version="1.3.0"');
  assert.match(data.get("deviceId"), /^[0-9a-f]{32}$/);
  const saved = data.get(`auth:${SERVER}|tyba`);
  assert.deepEqual(JSON.parse(saved), { token: "TESTTOKEN", userId: "a2e87b79f1a6428bb1c376ed4e0d04a6" });
  assert.ok(![...data.values()].some((v) => v.includes("secret-pw")));
  const after = log.filter((l) => !l.url.endsWith("/Users/AuthenticateByName"));
  assert.ok(after.length > 0 && after.every((l) => l.headers.Authorization.endsWith(', Token="TESTTOKEN"')));
});

test("a saved token is used without signing in", async () => {
  const saved = { deviceId: "d", [`auth:${SERVER}|tyba`]: JSON.stringify({ token: "TESTTOKEN", userId: "a2e87b79f1a6428bb1c376ed4e0d04a6" }) };
  const { x, log } = run(["feeds"], { saved });
  await x.feeds();
  assert.ok(!log.some((l) => l.url.endsWith("/Users/AuthenticateByName")));
});

test("a 401 signs in again once and retries (recorded from a revoked token)", async () => {
  const saved = { deviceId: "tyba-test-device", [`auth:${SERVER}|tyba`]: JSON.stringify({ token: "stale-token", userId: "stale" }) };
  const { x, log, missed } = run(["reauth"], { saved });
  const sections = await x.feeds();
  assert.deepEqual(missed, []);
  assert.ok(sections.length >= 3);
  assert.equal(log.filter((l) => l.url.endsWith("/Users/AuthenticateByName")).length, 1);
  assert.ok(log[0].headers.Authorization.includes('Token="stale-token"'));
});

test("a wrong password says so, and a second 401 does not loop", async () => {
  const { x, log } = run(["bad-password"]);
  await assert.rejects(x.feeds(), /refused the user name or password/);
  assert.equal(log.length, 1);
});

test("missing settings ask for server, user name and password", async () => {
  for (const cfg of [{}, { server: SERVER, username: "tyba" }, { username: "u", password: "p" }]) {
    await assert.rejects(run([], { cfg }).x.feeds(), /set the server address, user name and password/);
  }
  await assert.rejects(run([], { cfg: { server: "jellyfin.test", username: "u", password: "p" } }).x.feeds(), /http:\/\/ or https:\/\//);
});

test("a trailing slash on the server address changes nothing", async () => {
  const { x, missed } = run(["feeds"], { cfg: { server: `${SERVER}/`, username: "tyba", password: "p" } });
  await x.feeds();
  assert.deepEqual(missed, []);
});

test("feeds: Continue watching first, then one section per user view", async () => {
  const { x } = run(["feeds"]);
  const sections = await x.feeds();
  assert.deepEqual(sections.map((s) => s.title), ["Continue watching", "Movies", "Music", "Shows"]);
  assert.equal(sections[0].id, "resume");
  assert.match(sections[1].id, /^movies:[0-9a-f]{32}$/);
});

test("feed: view items newest first, typed by what they are", async () => {
  const { x, log, missed } = run(["feeds"]);
  const sections = await x.feeds();
  const movies = await x.feed(null, sections[1].id);
  const music = await x.feed(null, sections[2].id);
  const shows = await x.feed(null, sections[3].id);
  assert.deepEqual(missed, []);
  assert.ok(log.some((l) => /parentId=[0-9a-f]{32}&recursive=true&includeItemTypes=Movie&sortBy=DateCreated&sortOrder=Descending&startIndex=0&limit=30/.test(l.url)));
  assert.equal(movies.items.length, 1);
  assert.equal(movies.nextCursor, null);
  const m = movies.items[0];
  assert.equal(m.id, ids.movie);
  assert.equal(m.type, "video");
  assert.equal(m.kind, "work");
  assert.equal(m.durationSeconds, 20);
  assert.equal(m.url, `${SERVER}/web/#/details?id=${raw(ids.movie)}`);
  assert.match(m.thumbnail, new RegExp(`^${SERVER}/Items/${raw(ids.movie)}/Images/Primary\\?maxWidth=480&tag=[0-9a-f]+$`));
  assert.equal(music.items[0].id, ids.album);
  assert.deepEqual([music.items[0].type, music.items[0].kind, music.items[0].creator.name], ["music", "series", "Tyba Tones"]);
  assert.deepEqual([shows.items[0].id, shows.items[0].type, shows.items[0].kind], [ids.show, "video", "series"]);
});

test("feed: Continue watching lists the started movie; no section picks the first", async () => {
  const { x } = run(["feeds"]);
  const movie = (await x.feed(null, "resume")).items[0];
  assert.equal(movie.id, ids.movie);
  assert.equal(movie.kind, "work");
});

test("search: one query over the playable types", async () => {
  const { x, log, missed } = run(["search"]);
  const page = await x.search("tone", null);
  assert.deepEqual(missed, []);
  assert.ok(log.some((l) => l.url.includes("searchTerm=tone&recursive=true&includeItemTypes=Movie,Series,Episode,MusicAlbum,Audio,MusicVideo")));
  assert.deepEqual(page.items.map((i) => [i.title, i.type]), [["Tone 1", "music"], ["Tone 2", "music"]]);
  assert.equal(page.nextCursor, null);
});

test("search: a movie is a whole work", async () => {
  const { x } = run([]);
  globalThis.http.fetch = async (url) => ({
    url, status: 200, headers: {},
    body: JSON.stringify(url.includes("Authenticate") ? { AccessToken: "t", User: { Id: "u" } } : { Items: [{ Id: "1".padStart(32, "0"), Name: "Film", Type: "Movie", ProductionYear: 1999 }], TotalRecordCount: 1 }),
  });
  const page = await x.search("film", null);
  assert.deepEqual([page.items[0].type, page.items[0].kind, page.items[0].title], ["video", "work", "Film"]);
});

test("pagination: the cursor is the next startIndex while the server has more", async () => {
  const { x } = run([]);
  const items = Array.from({ length: 30 }, (_, i) => ({ Id: String(i).padStart(32, "0"), Name: `m${i}`, Type: "Movie" }));
  globalThis.http.fetch = async (url) => ({ url, status: 200, headers: {}, body: JSON.stringify(url.includes("Authenticate") ? { AccessToken: "t", User: { Id: "u" } } : { Items: items, TotalRecordCount: 75, StartIndex: 0 }) });
  const first = await x.search("m", null);
  assert.equal(first.nextCursor, "30");
  const last = await x.search("m", "60");
  assert.equal(last.nextCursor, null);
});

test("series: a show's seasons are sections and its episodes the entries", async () => {
  const { x, missed } = run(["series"]);
  const s = await x.series(ids.show);
  assert.deepEqual(missed, []);
  assert.equal(s.type, "video");
  assert.equal(s.sections.length, 1);
  assert.deepEqual([s.sections[0].title, s.sections[0].number, s.sections[0].entryCount], ["Season 1", 1, null]);
  assert.equal(s.sectionLabel, "season");
  const page = await x.section(ids.show, s.sections[0].id, null);
  assert.equal(page.items.length, 2);
  assert.deepEqual(page.items.map((i) => i.entry.number), [1, 2]);
  assert.deepEqual([page.items[0].entry.seriesId, page.items[0].entry.sectionId, page.items[0].entry.section], [ids.show, s.sections[0].id, 1]);
  assert.equal(page.items[0].type, "video");
  assert.equal(page.items[0].kind, "media");
  assert.equal(page.items[0].id, ids.episode);
});

test("series: an album is one section of tracks in order", async () => {
  const { x } = run(["series"]);
  const a = await x.series(ids.album);
  assert.deepEqual([a.type, a.title, a.entryLabel, a.creator.name, a.sections.map((s) => s.id)], ["music", "Sine Album", "track", "Tyba Tones", ["tracks"]]);
  const page = await x.section(ids.album, "tracks", null);
  assert.deepEqual(page.items.map((i) => [i.title, i.type, i.entry.number, i.entry.seriesTitle]), [["Tone 1", "music", 1, "Sine Album"], ["Tone 2", "music", 2, "Sine Album"]]);
  assert.equal(page.items[0].durationSeconds, 10);
  assert.equal(page.items[0].id, ids.track);
});

test("detail: a movie carries overview and director; year and genres are fields, not lines", async () => {
  const { x, missed } = run(["detail"]);
  const d = await x.detail(ids.movie);
  assert.deepEqual(missed, []);
  assert.equal(d.item.id, ids.movie);
  assert.equal(d.item.kind, "work");
  assert.match(d.description, /^Part of The Process Tapes\n\nDirector: Peer Bode$/);
  assert.equal(d.item.publishedAtMillis, Date.UTC(1977, 11, 21));
  assert.equal(d.year, 1977);
  assert.deepEqual(d.genres, []);
});

test("detail: a movie sends the genres Jellyfin lists", async () => {
  const saved = { deviceId: "d", [`auth:${SERVER}|tyba`]: JSON.stringify({ token: "TESTTOKEN", userId: "a2e87b79f1a6428bb1c376ed4e0d04a6" }) };
  const { x } = run(["detail"], { saved });
  const inner = globalThis.http.fetch;
  globalThis.http.fetch = async (url, o = {}) => {
    const res = await inner(url, o);
    if (!url.includes(`/Items/${raw(ids.movie)}?`)) return res;
    const body = JSON.parse(res.body);
    body.Genres = ["Documentary", "Short"];
    return { ...res, body: JSON.stringify(body) };
  };
  const d = await x.detail(ids.movie);
  assert.equal(d.year, 1977);
  assert.deepEqual(d.genres, ["Documentary", "Short"]);
  assert.doesNotMatch(d.description, /Year:|Genres:/);
});

test("a movie with no premiere date shows its production year, never the day it was added", async () => {
  const added = "2026-05-01T00:00:00Z";
  const of = async (it) => {
    const { x } = run([]);
    globalThis.http.fetch = async (url) => ({
      status: 200, headers: {}, url,
      body: JSON.stringify(url.includes("Authenticate") ? { AccessToken: "t", User: { Id: "u" } } : { Items: [{ Id: "1".padStart(32, "0"), Name: "X", DateCreated: added, ...it }], TotalRecordCount: 1 }),
    });
    return (await x.search("x", null)).items[0].publishedAtMillis;
  };
  assert.equal(await of({ Type: "Movie", ProductionYear: 1954 }), Date.UTC(1954, 0, 1));
  assert.equal(await of({ Type: "Movie", ProductionYear: 1954, PremiereDate: "1955-03-02T00:00:00Z" }), Date.UTC(1955, 2, 2));
  assert.equal(await of({ Type: "Movie" }), null);
  assert.equal(await of({ Type: "Episode" }), Date.parse(added));
});

test("detail: an episode and a track name their series and album", async () => {
  const { x } = run(["detail"]);
  const e = await x.detail(ids.episode);
  assert.deepEqual([e.item.entry.seriesId, e.item.entry.number], [ids.show, 1]);
  assert.equal(e.item.kind, "media");
  assert.equal(e.year, undefined);
  assert.equal(e.genres, undefined);
  const t = await x.detail(ids.track);
  assert.deepEqual([t.item.type, t.item.entry.seriesId, t.item.entry.seriesTitle], ["music", ids.album, "Sine Album"]);
  assert.equal(t.item.creator.name, "Tyba Tones");
});

test("creator and uploads: an artist lists their albums", async () => {
  const { x, missed } = run(["detail"]);
  const t = await x.detail(ids.track);
  const c = await x.creator(t.item.creator.id);
  assert.equal(c.name, "Tyba Tones");
  const up = await x.uploads(t.item.creator.id, null);
  assert.deepEqual(missed, []);
  assert.deepEqual(up.items.map((i) => i.id), [ids.album]);
});

test("streams: a movie direct plays, falls back to HLS, and lists its text subtitles", async () => {
  const { x, missed } = run(["streams-movie"]);
  const s = await x.streams(ids.movie);
  assert.deepEqual(missed, []);
  const id = raw(ids.movie);
  assert.deepEqual(s.streams.map((t) => [t.kind, t.mimeType, t.height ?? null]), [["progressive", "video/mp4", 360], ["hls", "application/vnd.apple.mpegurl", null]]);
  assert.equal(s.streams[0].url, `${SERVER}/Videos/${id}/stream?static=true&mediaSourceId=${id}&ApiKey=TESTTOKEN`);
  assert.equal(s.streams[1].url, `${SERVER}/Videos/${id}/master.m3u8?mediaSourceId=${id}&ApiKey=TESTTOKEN`);
  assert.deepEqual(s.subtitles, [{ url: `${SERVER}/Videos/${id}/${id}/Subtitles/0/0/Stream.vtt?ApiKey=TESTTOKEN`, language: "en", label: "English - SUBRIP - External", format: "vtt" }]);
  assert.ok(!s.live);
});

test("streams: a track is one audio-only universal stream", async () => {
  const { x } = run(["streams-track"]);
  const s = await x.streams(ids.track);
  assert.equal(s.streams.length, 1);
  assert.deepEqual([s.streams[0].kind, s.streams[0].mimeType], ["audio-only", "audio/mpeg"]);
  assert.match(s.streams[0].url, new RegExp(`^${SERVER}/Audio/${raw(ids.track)}/universal\\?userId=[0-9a-f]{32}&deviceId=[0-9a-f]{32}&container=mp3&ApiKey=TESTTOKEN$`));
  assert.equal(s.subtitles.length, 0);
});

test("resolveUrl: the server's own web links name an item or a series", async () => {
  const { x, missed } = run(["resolve"]);
  assert.deepEqual(await x.resolveUrl(`${SERVER}/web/#/details?id=${raw(ids.movie)}`), { kind: "item", id: ids.movie });
  assert.deepEqual(await x.resolveUrl(`${SERVER}/web/#/details?id=${raw(ids.show)}&serverId=x`), { kind: "series", id: ids.show });
  assert.deepEqual(missed, []);
  assert.equal(await x.resolveUrl("https://example.org/web/#/details?id=" + raw(ids.movie)), null);
  assert.equal(await x.resolveUrl(`${SERVER}/web/#/home`), null);
});

test("resolveUrl: without settings a link is not this source's rather than an error", async () => {
  assert.equal(await run([], { cfg: {} }).x.resolveUrl(`${SERVER}/web/#/details?id=${raw(ids.movie)}`), null);
});

test("feeds: Next up and Playlists appear when the server has them", async () => {
  const saved = { deviceId: "d", [`auth:${SERVER}|tyba`]: JSON.stringify({ token: "TESTTOKEN", userId: "a2e87b79f1a6428bb1c376ed4e0d04a6" }) };
  const { x } = run(["feeds"], { saved });
  const inner = globalThis.http.fetch;
  globalThis.http.fetch = async (url, o = {}) => {
    if (url.includes("/Shows/NextUp") || url.includes("includeItemTypes=Playlist")) {
      return { url, status: 200, headers: {}, body: JSON.stringify({ Items: [{ Id: "p", Name: "x", Type: "Episode" }], TotalRecordCount: 1 }) };
    }
    return inner(url, o);
  };
  const sections = await x.feeds();
  assert.deepEqual(sections.map((s) => s.title).slice(0, 3), ["Continue watching", "Next up", "Playlists"]);
});

test("detail: similar titles become related", async () => {
  const saved = { deviceId: "d", [`auth:${SERVER}|tyba`]: JSON.stringify({ token: "TESTTOKEN", userId: "a2e87b79f1a6428bb1c376ed4e0d04a6" }) };
  const { x } = run(["detail"], { saved });
  const inner = globalThis.http.fetch;
  globalThis.http.fetch = async (url, o = {}) => {
    if (url.includes("/Similar?")) {
      return { url, status: 200, headers: {}, body: JSON.stringify({ Items: [{ Id: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", Name: "Other film", Type: "Movie" }], TotalRecordCount: 1 }) };
    }
    return inner(url, o);
  };
  const d = await x.detail(ids.movie);
  assert.equal(d.related[0].title, "Other film");
  assert.equal(d.related[0].kind, "work");
});

test("an id from another server is refused", async () => {
  const { x } = run([]);
  await assert.rejects(x.detail("http://other.test:8096/" + raw(ids.movie)), /another server/);
  await assert.rejects(x.detail("nonsense"), /bad id/);
});
