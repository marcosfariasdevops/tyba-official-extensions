// Re-records tests/fixtures/*.json against a live Jellyfin: JF_PASSWORD=... node extensions/jellyfin/tests/record.mjs
// It runs the bundled extension with a proxying http, saves each exchange (never the request body, so never the password) and swaps the server address, access token and server id for fixed fake values.
import { build } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";

const LIVE = process.env.JF_SERVER ?? "http://127.0.0.1:18096";
const USER = process.env.JF_USER ?? "tyba";
const PASSWORD = process.env.JF_PASSWORD;
if (!PASSWORD) throw new Error("set JF_PASSWORD");
export const FAKE = "http://jellyfin.test:8096";

const code = (await build({ entryPoints: [new URL("../src/index.ts", import.meta.url).pathname], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const dir = new URL("./fixtures/", import.meta.url);
mkdirSync(dir, { recursive: true });

async function record(name, { password = PASSWORD, token = null } = {}, run) {
  const calls = [];
  const secrets = new Set();
  const data = new Map([["deviceId", "tyba-test-device"]]);
  if (token) data.set(`auth:${LIVE}|${USER}`, JSON.stringify({ token, userId: "stale" }));
  globalThis.store = { get: (k) => data.get(k) ?? null, set: (k, v) => void (v === null ? data.delete(k) : data.set(k, v)) };
  globalThis.settings = { get: (k) => ({ server: LIVE, username: USER, password })[k] ?? null };
  globalThis.grants = { domains: [] };
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      const res = await fetch(url, { method: o.method ?? "GET", headers: o.headers, body: o.body ?? undefined });
      const body = await res.text();
      const m = /"AccessToken":"([0-9a-f]+)"/.exec(body);
      if (m) secrets.add(m[1]);
      calls.push({ method: o.method ?? "GET", url, status: res.status, body });
      return { url, status: res.status, headers: {}, body };
    },
  };
  new Function(code)();
  await run(globalThis.extension).catch((e) => calls.push({ error: String(e.message) }));
  for (const c of calls) if (c.error) console.log(`  ${name} threw: ${c.error}`);
  for (const t of data.values()) { const m = /"token":"([^"]+)"/.exec(t); if (m) secrets.add(m[1]); }
  let text = JSON.stringify(calls.filter((c) => !c.error).map((c) => ({ method: c.method, url: c.url, status: c.status, body: parse(c.body) })), null, 2);
  for (const s of secrets) text = text.replaceAll(s, "TESTTOKEN");
  text = text.replaceAll(LIVE, FAKE).replace(/"ServerId": "[0-9a-f]{32}"/g, '"ServerId": "00000000000000000000000000000000"').replace(/"RemoteEndPoint": "[^"]*"/g, '"RemoteEndPoint": "127.0.0.1"');
  writeFileSync(new URL(`${name}.json`, dir), `${text}\n`);
  console.log(name, calls.length, "exchanges");
}
const parse = (b) => { try { return JSON.parse(b); } catch { return b; } };

let ids = {};
await record("feeds", {}, async (x) => {
  const sections = await x.feeds();
  const by = (t) => sections.find((s) => s.title === t).id;
  const movies = await x.feed(null, by("Movies"));
  const music = await x.feed(null, by("Music"));
  const shows = await x.feed(null, by("Shows"));
  await x.feed(null, "resume");
  ids = { movie: movies.items[0].id, album: music.items[0].id, show: shows.items[0].id };
});
await record("search", {}, async (x) => { await x.search("tone", null); });
await record("series", {}, async (x) => {
  const s = await x.series(ids.show);
  const first = await x.section(ids.show, s.sections[0].id, null);
  ids.episode = first.items[0].id;
  const a = await x.series(ids.album);
  const tracks = await x.section(ids.album, a.sections[0].id, null);
  ids.track = tracks.items[0].id;
});
await record("detail", {}, async (x) => {
  await x.detail(ids.movie);
  await x.detail(ids.episode);
  const d = await x.detail(ids.track);
  await x.creator(d.item.creator.id);
  await x.uploads(d.item.creator.id, null);
});
await record("streams-movie", {}, async (x) => { await x.streams(ids.movie); });
await record("streams-track", {}, async (x) => { await x.streams(ids.track); });
await record("resolve", {}, async (x) => {
  const raw = (id) => id.slice(id.lastIndexOf("/") + 1);
  await x.resolveUrl(`${LIVE}/web/#/details?id=${raw(ids.movie)}`);
  await x.resolveUrl(`${LIVE}/web/#/details?id=${raw(ids.show)}&serverId=x`);
});
await record("reauth", { token: "stale-token" }, async (x) => { await x.feeds(); });
await record("bad-password", { password: "wrong" }, async (x) => { await x.feeds(); });
writeFileSync(new URL("ids.json", dir), `${JSON.stringify(ids, null, 2).replaceAll(LIVE, FAKE)}\n`);
