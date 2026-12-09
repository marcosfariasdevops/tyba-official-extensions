// Runs the bundled extension against responses trimmed from a live PeerTube (framatube.org, fetched 2026-12-09, with the filters the extension sends).
// The harness cannot pass settings yet, so replay does not cover these; the exchanges live in tests/fixtures.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const SERVER = "https://framatube.org";
const code = (await build({ entryPoints: [new URL("../src/index.ts", import.meta.url).pathname], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const fixture = (n) => JSON.parse(readFileSync(new URL("./fixtures/" + n + ".json", import.meta.url), "utf8"));

const { version } = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
const UA = `tyba-official-extensions/${version} (peertube)`;
const FILTER = "licenceOneOf=1&licenceOneOf=2&licenceOneOf=7&isLocal=true&nsfw=false";
const UUID = "1f73af74-ab83-4f76-ab9a-e6efa4e213ab";
const CHANNEL = "fsf_channel";

/** Answers http from a URL -> [status, body, headers?] table; anything else is a 404 listed in "missed". */
function run(table = {}, server = SERVER) {
  const log = [];
  const missed = [];
  globalThis.settings = { get: (k) => (k === "server" ? server : null) };
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      log.push({ url, headers: o.headers });
      const hit = table[url];
      if (!hit) missed.push(url);
      const body = hit ? (typeof hit[1] === "string" ? hit[1] : JSON.stringify(hit[1])) : "";
      return { url, status: hit ? hit[0] : 404, headers: hit?.[2] ?? {}, body };
    },
  };
  new Function(code)();
  return { x: globalThis.extension, log, missed };
}

const listUrl = (q, start = 0) => SERVER + "/api/v1/videos?" + q + "&count=30&start=" + start + "&" + FILTER;

test("recent feed asks for the open licences, local, non-nsfw videos and maps them to items", async () => {
  const url = listUrl("sort=-publishedAt");
  const { x, log, missed } = run({ [url]: [200, fixture("list")] });
  const page = await x.feed(null, "recent");
  assert.deepEqual(missed, []);
  assert.equal(log[0].url, url);
  assert.equal(log[0].headers["User-Agent"], UA);
  assert.equal(page.items.length, 3);
  const it = page.items[0];
  assert.equal(it.id, SERVER + "/" + UUID);
  assert.equal(it.type, "video");
  assert.equal(it.title, "Bruce Schneier introduces FSF EncryptFest");
  assert.equal(it.url, SERVER + "/videos/watch/" + UUID);
  assert.equal(it.durationSeconds, 119);
  assert.equal(it.publishedAtMillis, Date.parse("2026-10-28T19:28:59.546Z"));
  assert.equal(it.thumbnail, SERVER + "/lazy-static/thumbnails/0db943ad-2c3c-4526-975d-c4853fd27183.jpg");
  assert.deepEqual(it.creator, { id: SERVER + "/" + CHANNEL, name: "Free Software Foundation channel", avatar: SERVER + "/lazy-static/avatars/eac9ff65-d761-4cfe-8cf9-c0442b0063e6.png" });
  assert.equal(it.language, "en");
});

test("the cursor is the next start offset until the total is reached", async () => {
  const body = fixture("list");
  const { x, missed } = run({ [listUrl("sort=-publishedAt")]: [200, body], [listUrl("sort=-publishedAt", 3)]: [200, { ...body, total: 6 }] });
  const first = await x.feed(null, "recent");
  assert.equal(first.nextCursor, "3");
  const second = await x.feed("3", "recent");
  assert.deepEqual(missed, []);
  assert.equal(second.nextCursor, null);
});

test("an empty page ends the listing", async () => {
  const { x } = run({ [listUrl("sort=-publishedAt&isLive=true")]: [200, fixture("live")] });
  assert.deepEqual(await x.feed(null, "live"), { items: [], nextCursor: null });
});

test("feeds lists recent, trending and live; trending sorts by -trending", async () => {
  const { x, missed } = run({ [listUrl("sort=-trending")]: [200, fixture("list")] });
  assert.deepEqual((await x.feeds()).map((f) => f.id), ["recent", "trending", "live"]);
  await x.feed(null, "trending");
  assert.deepEqual(missed, []);
});

test("videos with no licence, a non-open licence or nsfw are dropped even if the instance sends them", async () => {
  const body = fixture("list");
  const [a, b, c] = body.data;
  const bad = [{ ...a, licence: null }, { ...b, licence: { id: 4, label: "Attribution - Non Commercial" } }, { ...c, nsfw: true }, { ...c, uuid: "keep", licence: { id: 7, label: "Public Domain Dedication" } }];
  const { x } = run({ [listUrl("sort=-publishedAt")]: [200, { total: 4, data: bad }] });
  const page = await x.feed(null);
  assert.deepEqual(page.items.map((i) => i.id), [SERVER + "/keep"]);
});

test("a live video is a live item without a duration", async () => {
  const body = fixture("list");
  const { x } = run({ [listUrl("sort=-publishedAt&isLive=true")]: [200, { total: 1, data: [{ ...body.data[0], isLive: true, duration: 0 }] }] });
  const [it] = (await x.feed(null, "live")).items;
  assert.equal(it.type, "live");
  assert.equal(it.durationSeconds, null);
});

test("search goes to the local search endpoint with the same filter", async () => {
  const url = SERVER + "/api/v1/search/videos?searchTarget=local&search=blender%20open&count=30&start=0&" + FILTER;
  const { x, missed } = run({ [url]: [200, fixture("search")] });
  const page = await x.search("  blender open ", null);
  assert.deepEqual(missed, []);
  assert.equal(page.items.length, 3);
});

test("detail adds the description, licence, tags and category", async () => {
  const { x, missed } = run({ [SERVER + "/api/v1/videos/" + UUID]: [200, fixture("detail")] });
  const d = await x.detail(SERVER + "/" + UUID);
  assert.deepEqual(missed, []);
  assert.equal(d.item.title, "Bruce Schneier introduces FSF EncryptFest");
  assert.match(d.description, /^Video introducing FSF's EncryptFest/);
  assert.match(d.description, /Licence: Attribution/);
  assert.equal(d.category, "Activism");
  assert.equal(d.views, 477);
});

test("detail and streams refuse a video without an open licence", async () => {
  const url = SERVER + "/api/v1/videos/" + UUID;
  const { x } = run({ [url]: [200, { ...fixture("detail"), licence: null }] });
  await assert.rejects(x.detail(SERVER + "/" + UUID), /no Creative Commons or public-domain licence/);
  await assert.rejects(x.streams(SERVER + "/" + UUID), /no Creative Commons or public-domain licence/);
});

test("streams gives the HLS playlist first, then the web video files, and the captions", async () => {
  const { x, missed } = run({
    [SERVER + "/api/v1/videos/" + UUID]: [200, fixture("detail")],
    [SERVER + "/api/v1/videos/" + UUID + "/captions"]: [200, fixture("captions")],
  });
  const s = await x.streams(SERVER + "/" + UUID);
  assert.deepEqual(missed, []);
  assert.equal(s.streams[0].kind, "hls");
  assert.match(s.streams[0].url, /-master\.m3u8$/);
  assert.ok(s.streams.slice(1).every((f) => f.kind === "progressive" || f.kind === "audio-only"));
  assert.equal(s.live, false);
  assert.deepEqual(s.subtitles, [{ url: SERVER + "/lazy-static/video-captions/d7ef3f39-aa5e-410d-a9bf-e79ba0151457-en.vtt", language: "en", label: "English", auto: true, format: "vtt" }]);
});

test("a failing captions call does not fail the streams", async () => {
  const { x } = run({ [SERVER + "/api/v1/videos/" + UUID]: [200, fixture("detail")] });
  const s = await x.streams(SERVER + "/" + UUID);
  assert.ok(s.streams.length > 0);
  assert.deepEqual(s.subtitles, []);
});

test("a live video streams its HLS playlist, flagged live, and asks for no captions", async () => {
  const live = { ...fixture("detail"), isLive: true, files: [] };
  const { x, log } = run({ [SERVER + "/api/v1/videos/" + UUID]: [200, live] });
  const s = await x.streams(SERVER + "/" + UUID);
  assert.equal(s.live, true);
  assert.deepEqual(s.streams.map((f) => f.kind), ["hls"]);
  assert.equal(log.length, 1);
});

test("creator reads the channel; uploads and the live tab use the channel's video list", async () => {
  const q = "?sort=-publishedAt&";
  const { x, missed } = run({
    [SERVER + "/api/v1/video-channels/" + CHANNEL]: [200, fixture("channel")],
    [SERVER + "/api/v1/video-channels/" + CHANNEL + "/videos" + q + "isLive=false&count=30&start=0&" + FILTER]: [200, fixture("channel-videos")],
    [SERVER + "/api/v1/video-channels/" + CHANNEL + "/videos" + q + "isLive=true&count=30&start=0&" + FILTER]: [200, fixture("live")],
  });
  const id = SERVER + "/" + CHANNEL;
  const c = await x.creator(id);
  assert.equal(c.name, "Free Software Foundation channel");
  assert.equal(c.subscribers, 432);
  assert.deepEqual(c.tabs, ["videos", "live"]);
  assert.match(c.avatar, /eac9ff65.*\.png$/);
  assert.equal((await x.uploads(id, null)).items.length, 2);
  assert.deepEqual((await x.tabItems(id, "live", null)).items, []);
  assert.deepEqual(missed, []);
});

test("resolveUrl claims links to the user's instance only", async () => {
  const { x } = run({ [SERVER + "/api/v1/videos/4Tg9KUhgBQSYB383W7VUKV"]: [200, fixture("detail")] });
  assert.deepEqual(await x.resolveUrl(SERVER + "/w/4Tg9KUhgBQSYB383W7VUKV"), { kind: "item", id: SERVER + "/" + UUID });
  assert.deepEqual(await x.resolveUrl(SERVER + "/c/" + CHANNEL + "/videos"), { kind: "creator", id: SERVER + "/" + CHANNEL });
  assert.equal(await x.resolveUrl("https://other.example/w/abc"), null);
  assert.equal(await x.resolveUrl(SERVER + "/about"), null);
});

test("without the setting there is no default instance; resolveUrl just declines", async () => {
  const { x, log } = run({}, null);
  await assert.rejects(x.feed(null), /set the instance address/);
  assert.equal(await x.resolveUrl(SERVER + "/w/abc"), null);
  assert.equal(log.length, 0);
});

test("an address that is not http(s), and an id from another instance, are refused", async () => {
  await assert.rejects(run({}, "ftp://x").x.feed(null), /must start with http/);
  const { x } = run({});
  await assert.rejects(x.detail("https://other.example/" + UUID), /not on https:\/\/framatube\.org/);
});

test("a trailing slash on the address is dropped", async () => {
  const { x, missed } = run({ [listUrl("sort=-publishedAt")]: [200, fixture("list")] }, SERVER + "//");
  await x.feed(null);
  assert.deepEqual(missed, []);
});

test("a 429 says the instance is rate limiting and when to retry", async () => {
  const { x } = run({ [listUrl("sort=-publishedAt")]: [429, "", { "retry-after": "7" }] });
  await assert.rejects(x.feed(null), /rate limiting.*retry in 7 s/);
});

test("any other failing status throws with the status", async () => {
  const { x } = run({ [listUrl("sort=-publishedAt")]: [503, ""] });
  await assert.rejects(x.feed(null), /answered 503/);
});

test("a page the filter empties is followed by the next page, at most three", async () => {
  const body = fixture("list");
  const nc = { ...body.data[0], licence: { id: 4, label: "Attribution - Non Commercial" } };
  const page = (start) => ({ total: 500, data: start === 60 ? body.data : [nc] });
  const { x, log } = run({ [listUrl("sort=-publishedAt", 0)]: [200, page(0)], [listUrl("sort=-publishedAt", 1)]: [200, page(1)], [listUrl("sort=-publishedAt", 2)]: [200, page(2)] });
  const empty = await x.feed(null);
  assert.equal(log.length, 3);
  assert.deepEqual(empty, { items: [], nextCursor: "3" });
});

test("a page that keeps some videos is returned as it is", async () => {
  const { x, log } = run({ [listUrl("sort=-publishedAt")]: [200, fixture("list")] });
  await x.feed(null);
  assert.equal(log.length, 1);
});

test("a playlist link is not claimed", async () => {
  const { x, log } = run({});
  assert.equal(await x.resolveUrl(SERVER + "/w/p/abc123"), null);
  assert.equal(log.length, 0);
});

test("a creator id from another instance rejects instead of throwing", async () => {
  const { x } = run({});
  await assert.rejects(x.uploads("https://other.example/" + CHANNEL, null), /not on/);
  await assert.rejects(x.tabItems("https://other.example/" + CHANNEL, "live", null), /not on/);
});
