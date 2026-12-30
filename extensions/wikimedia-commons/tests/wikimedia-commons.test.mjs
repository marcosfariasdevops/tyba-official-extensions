// Runs the bundled extension against real Commons API responses (tests/fixtures, trimmed) with http and store stubbed.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const fixture = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8"));
const UA = "tyba-official-extensions/1.2.0 (wikimedia-commons; +https://github.com/marcosfariasdevops/tyba-official-extensions)";

function run(answer = () => [404, ""]) {
  const log = [];
  const memory = new Map();
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      log.push({ url, headers: o.headers });
      const [status, body, headers] = answer(url);
      return { url, status, headers: headers ?? {}, body: typeof body === "string" ? body : JSON.stringify(body) };
    },
  };
  globalThis.store = { get: (k) => memory.get(k) ?? null, set: (k, v) => (v === null ? memory.delete(k) : memory.set(k, v)) };
  globalThis.settings = { get: () => null };
  new Function(code)();
  return { x: globalThis.extension, log, memory };
}
const one = (page) => ({ query: { pages: [page] } });
const video = fixture("search-video.json").query.pages;
const audio = fixture("search-audio.json").query.pages;
const withLicense = (page, name) => {
  const p = structuredClone(page);
  p.videoinfo[0].extmetadata.LicenseShortName.value = name;
  return p;
};

test("search asks Commons for audio and video files with the User-Agent, maxlag and a gentle page size", async () => {
  const { x, log } = run(() => [200, fixture("search-video.json")]);
  const page = await x.search("solar", null);
  const u = log[0].url;
  assert.match(u, /^https:\/\/commons\.wikimedia\.org\/w\/api\.php\?action=query&generator=search&gsrsearch=solar%20filetype%3Aaudio%7Cvideo&gsrnamespace=6&gsrlimit=30&gsroffset=0&prop=videoinfo&viprop=url\|mediatype\|mime\|size\|extmetadata\|derivatives&viurlwidth=320&format=json&formatversion=2&maxlag=5$/);
  assert.equal(log[0].headers["user-agent"], UA);
  assert.equal(page.nextCursor, "5");
  assert.equal(page.items.length, 3);
});

test("items carry type, duration, artist, date and thumbnail; audio is music", async () => {
  const { x } = run(() => [200, fixture("search-video.json")]);
  const [blast] = (await x.search("solar", null)).items;
  assert.equal(blast.id, "Solar Blast.ogv");
  assert.equal(blast.type, "video");
  assert.equal(blast.title, "Solar Blast");
  assert.equal(blast.url, "https://commons.wikimedia.org/wiki/File:Solar_Blast.ogv");
  assert.equal(blast.durationSeconds, 5);
  assert.equal(blast.publishedAtMillis, Date.UTC(2011, 5, 7));
  assert.deepEqual(blast.creator, { id: "NASA", name: "NASA" });
  assert.match(blast.thumbnail, /^https:\/\/thumb\.wikimedia\.org\//);
  const r = run(() => [200, fixture("search-audio.json")]);
  const items = (await r.x.search("bach", null)).items;
  assert.ok(items.every((i) => i.type === "music"));
});

test("a cursor continues the offset, a bad cursor is refused, and an empty query asks nothing", async () => {
  const { x, log } = run(() => [200, fixture("search-video.json")]);
  await x.search("solar", "30");
  assert.match(log[0].url, /gsroffset=30&/);
  await assert.rejects(() => x.search("solar", "30;drop"), /bad page cursor/);
  assert.deepEqual(await x.search("  ", null), { items: [], nextCursor: null });
  assert.equal(log.length, 1);
});

test("only public domain, CC0, CC BY and CC BY-SA files are kept", async () => {
  const names = ["Public domain", "CC0", "CC0 1.0", "CC BY 4.0", "CC BY-SA 3.0 DE", "CC BY-SA 4.0", "PD-old"];
  const bad = ["CC BY-NC 4.0", "CC BY-ND 2.0", "CC BY-NC-SA 3.0", "GFDL", "GFDL 1.2", "Copyrighted free use", "Fair use", "", "Attribution"];
  const { x } = run(() => [200, { query: { pages: [...names, ...bad].map((n, i) => ({ ...withLicense(video[0], n), title: `File:f${i}.ogv`, index: i })) } }]);
  const page = await x.search("x", null);
  assert.equal(page.items.length, names.length);
});

test("files that are neither video nor audio are dropped", async () => {
  const image = structuredClone(video[0]);
  image.videoinfo[0].mediatype = "BITMAP";
  const { x } = run(() => [200, { query: { pages: [image, video[1]] } }]);
  assert.deepEqual((await x.search("x", null)).items.map((i) => i.id), [video[1].title.slice(5)]);
});

test("feeds list new videos and new audio, newest first", async () => {
  const { x, log } = run(() => [200, fixture("search-audio.json")]);
  assert.deepEqual(await x.feeds(), [{ id: "video", title: "New videos", type: "video" }, { id: "audio", title: "New audio", type: "music" }]);
  await x.feed(null, "audio");
  assert.match(log[0].url, /gsrsearch=filetype%3Aaudio&.*&gsrsort=create_timestamp_desc&/);
  await assert.rejects(() => x.feed(null, "nope"), /unknown feed/);
});

test("detail shows the description with the author, licence and source", async () => {
  const { x, log } = run(() => [200, one(video[0])]);
  const d = await x.detail("Solar Blast.ogv");
  assert.match(log[0].url, /titles=File%3ASolar%20Blast\.ogv&/);
  assert.equal(d.item.title, "Solar Blast");
  assert.match(d.description, /^The Sun unleashed an M-2 \(medium-sized\) solar flare/);
  assert.doesNotMatch(d.description, /<a /);
  assert.match(d.description, /By NASA\nLicence: Public domain\nSource: http:\/\/www\.nasa\.gov/);
});

test("detail on a CC BY-SA file names the licence and its URL", async () => {
  const p = structuredClone(video[1]);
  const { x } = run(() => [200, one(p)]);
  const d = await x.detail("2019-12-26 Annular Solar Eclipse, Liwa, Abu Dhabi, UAE.webm");
  assert.match(d.description, /Licence: CC BY-SA 4\.0 \(https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\)/);
});

test("detail and streams refuse a file whose licence is not an open one, and a missing file", async () => {
  const { x } = run(() => [200, one(withLicense(video[0], "CC BY-NC 4.0"))]);
  await assert.rejects(() => x.detail("Solar Blast.ogv"), /not under an open licence/);
  await assert.rejects(() => x.streams("Solar Blast.ogv"), /not under an open licence/);
  const gone = run(() => [200, { query: { pages: [{ title: "File:Nope.ogv", missing: true }] } }]);
  await assert.rejects(() => gone.x.streams("Nope.ogv"), /not found/);
  await assert.rejects(() => gone.x.streams("a|b.ogv"), /bad id/);
});

test("video streams: transcodes by height, then the original", async () => {
  const { x } = run(() => [200, one(video[0])]);
  const s = await x.streams("Solar Blast.ogv");
  assert.deepEqual(s.streams.map((t) => [t.kind, t.height, t.mimeType]), [
    ["progressive", 480, "video/webm"],
    ["progressive", 360, "video/quicktime"],
    ["progressive", 240, "video/webm"],
    ["progressive", null, "application/ogg"],
  ]);
  assert.match(s.streams[0].url, /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/transcoded\//);
  assert.match(s.streams[3].url, /Solar_Blast\.ogv\?/);
  assert.equal(s.playerHeaders["user-agent"], UA);
});

test("audio streams are audio-only", async () => {
  const { x } = run(() => [200, one(audio[0])]);
  const s = await x.streams("x.ogg");
  assert.ok(s.streams.every((t) => t.kind === "audio-only"));
  assert.equal(s.streams[0].mimeType, "audio/mpeg");
  assert.equal(s.streams.at(-1).mimeType, "application/ogg");
});

test("429, 503 and a maxlag answer stop all requests until Retry-After has passed", async () => {
  for (const reply of [[429, "", { "Retry-After": "120" }], [503, "", { "retry-after": "120" }], [200, { error: { code: "maxlag", info: "lagged" } }, { "retry-after": "120" }]]) {
    const r = run(() => reply);
    await assert.rejects(() => r.x.search("x", null), /asks to wait; try again in 120 s/);
    await assert.rejects(() => r.x.search("x", null), /asks to wait/);
    assert.equal(r.log.length, 1);
  }
  const r = run(() => [429, ""]);
  await assert.rejects(() => r.x.search("x", null), /in 30 s/);
});

test("other HTTP errors and API errors are reported", async () => {
  await assert.rejects(() => run(() => [500, ""]).x.search("x", null), /HTTP 500/);
  await assert.rejects(() => run(() => [200, { error: { code: "x", info: "bad thing" } }]).x.search("x", null), /bad thing/);
});

test("resolveUrl maps Commons file links to ids and ignores everything else", async () => {
  const { x } = run();
  const expect = "Solar Blast.ogv";
  for (const u of [
    "https://commons.wikimedia.org/wiki/File:Solar_Blast.ogv",
    "https://commons.m.wikimedia.org/wiki/File:Solar_Blast.ogv#filehistory",
    "https://commons.wikimedia.org/w/index.php?title=File:Solar_Blast.ogv",
    "https://commons.wikimedia.org/wiki/File:Solar%20Blast.ogv",
  ]) assert.deepEqual(await x.resolveUrl(u), { kind: "item", id: expect }, u);
  for (const u of ["https://commons.wikimedia.org/wiki/Category:Videos", "https://commons.wikimedia.org/wiki/File:NoExtension", "https://en.wikipedia.org/wiki/File:A.ogv", "https://example.com/"]) {
    assert.equal(await x.resolveUrl(u), null, u);
  }
});

test("a dual-licensed file is kept when any one of its licences is allowed, a strict match still holds for the names", async () => {
  const dual = ["GFDL, CC BY-SA 3.0", "CC BY-SA 3.0, GFDL 1.2", "GFDL or CC BY 2.5", "CC BY-SA 3.0, 2.5, 2.0, 1.0"];
  const bad = ["GFDL, CC BY-NC 3.0", "CC BY-NC-SA 4.0 or GFDL", "CC BY-NCX 4.0"];
  const { x } = run(() => [200, { query: { pages: [...dual, ...bad].map((n, i) => ({ ...withLicense(video[0], n), title: `File:f${i}.ogv`, index: i })) } }]);
  assert.equal((await x.search("x", null)).items.length, dual.length);
});

test("an expired back-off lets requests through, and an HTTP-date Retry-After is read", async () => {
  const r = run(() => [200, fixture("search-video.json")]);
  r.memory.set("backoffUntil", String(Date.now() - 1000));
  assert.equal((await r.x.search("x", null)).items.length, 3);
  r.memory.set("backoffUntil", String(Date.now() + 60000));
  await assert.rejects(() => r.x.search("x", null), /asks to wait/);
  const date = new Date(Date.now() + 90000).toUTCString();
  const d = run(() => [429, "", { "Retry-After": date }]);
  await assert.rejects(() => d.x.search("x", null), /try again in (89|90|91) s/);
});

test("detail and streams follow redirects of the File: page", async () => {
  const { x, log } = run(() => [200, one(video[0])]);
  await x.detail("Solar Blast.ogv");
  await x.streams("Solar Blast.ogv");
  assert.ok(log.every((l) => /&redirects=1&/.test(l.url)));
});

test("attribution falls back to the file page when Credit is empty", async () => {
  const p = structuredClone(video[0]);
  p.videoinfo[0].extmetadata.Credit.value = "";
  const { x } = run(() => [200, one(p)]);
  const d = await x.detail("Solar Blast.ogv");
  assert.match(d.description, /Source: https:\/\/commons\.wikimedia\.org\/wiki\/File:Solar_Blast\.ogv$/);
});

test("a description with one block per language keeps the reading language, else English, else the first", async () => {
  const p = structuredClone(video[0]);
  p.videoinfo[0].extmetadata.ImageDescription.value =
    '<div class="description mw-content-ltr fr" lang="fr">Eruption solaire</div><div class="description mw-content-ltr en" lang="en">Solar flare</div><div class="description mw-content-ltr de" lang="de">Sonneneruption</div>';
  for (const [langs, want] of [[["de-AT"], "Sonneneruption"], [["pt", "fr"], "Eruption solaire"], [["pt"], "Solar flare"], [undefined, "Solar flare"]]) {
    const { x } = run(() => [200, one(p)]);
    if (langs) globalThis.readingLanguages = langs; else delete globalThis.readingLanguages;
    assert.match((await x.detail("Solar Blast.ogv")).description, new RegExp("^" + want + "\\n"));
  }
  delete globalThis.readingLanguages;
  p.videoinfo[0].extmetadata.ImageDescription.value = '<div lang="fr">Un</div><div lang="de">Zwei</div>';
  const { x } = run(() => [200, one(p)]);
  assert.match((await x.detail("Solar Blast.ogv")).description, /^Un\n/);
});

test("nested or broken tags in a description leave no tag behind, and keep I <3 cats", async () => {
  const p = structuredClone(video[0]);
  for (const bad of ["<scr<script>ipt>alert(1)</script>", "<<b>script>x"]) {
    p.videoinfo[0].extmetadata.ImageDescription.value = bad;
    const { x } = run(() => [200, one(p)]);
    const text = (await x.detail("Solar Blast.ogv")).description.split("\n\n")[0];
    assert.doesNotMatch(text, /<\/?[A-Za-z]/, bad);
  }
  p.videoinfo[0].extmetadata.ImageDescription.value = "<scr<script>ipt>alert(1)</script>";
  assert.match((await run(() => [200, one(p)]).x.detail("Solar Blast.ogv")).description, /^alert\(1\)\n/);
  p.videoinfo[0].extmetadata.ImageDescription.value = "1 &lt; 2";
  assert.match((await run(() => [200, one(p)]).x.detail("Solar Blast.ogv")).description, /^1 < 2\n/);
  p.videoinfo[0].extmetadata.ImageDescription.value = "I <3 cats";
  assert.match((await run(() => [200, one(p)]).x.detail("Solar Blast.ogv")).description, /^I <3 cats\n/);
  p.videoinfo[0].extmetadata.ImageDescription.value = "a < b <i";
  assert.match((await run(() => [200, one(p)]).x.detail("Solar Blast.ogv")).description, /^a < b <i\n/);
});
