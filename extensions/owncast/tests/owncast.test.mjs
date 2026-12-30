// Runs the bundled extension against answers recorded from a throwaway Owncast 0.3.0 (podman, fed a generated test pattern over RTMP, 2026-12-09).
// The harness cannot pass settings yet, so replay does not cover these; the exchanges live in tests/fixtures.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const SERVER = "http://127.0.0.1:18080";
const code = (await build({ entryPoints: [new URL("../src/index.ts", import.meta.url).pathname], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;
const raw = (n) => readFileSync(new URL("./fixtures/" + n, import.meta.url), "utf8");
const fixture = (n) => JSON.parse(raw(n + ".json"));
const { version } = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
const UA = `tyba-official-extensions/${version} (owncast)`;

/** Answers http from a "METHOD url" -> [status, body] table; anything else is a 404 listed in "missed". */
function run(table = {}, { server = SERVER, saved = {} } = {}) {
  const log = [];
  const missed = [];
  const kv = { ...saved };
  globalThis.settings = { get: (k) => (k === "server" ? server : null) };
  globalThis.store = { get: (k) => kv[k] ?? null, set: (k, v) => { if (v === null) delete kv[k]; else kv[k] = v; } };
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      const key = (o.method ?? "GET") + " " + url;
      log.push({ key, headers: o.headers });
      const hit = table[key];
      if (!hit) missed.push(key);
      return { url, status: hit ? hit[0] : 404, headers: {}, body: hit ? (typeof hit[1] === "string" ? hit[1] : JSON.stringify(hit[1])) : "" };
    },
  };
  new Function(code)();
  return { x: globalThis.extension, log, missed, kv };
}

const ONLINE = { ["GET " + SERVER + "/api/status"]: [200, fixture("status-online")], ["GET " + SERVER + "/api/config"]: [200, fixture("config")] };
const OFFLINE = { ...ONLINE, ["GET " + SERVER + "/api/status"]: [200, fixture("status-offline")] };

test("the Live feed is the one stream, with the stream title, logo and thumbnail", async () => {
  const { x, log, missed } = run(ONLINE);
  assert.deepEqual(await x.feeds(), [{ id: "live", title: "Live" }]);
  const page = await x.feed(null, "live");
  assert.deepEqual(missed, []);
  assert.ok(log.every((l) => l.headers["User-Agent"] === UA));
  assert.equal(page.nextCursor, null);
  assert.deepEqual(page.items, [{
    id: SERVER, type: "live", title: "Test pattern: 440 Hz tone", url: SERVER,
    creator: { id: SERVER, name: "Throwaway Owncast", avatar: SERVER + "/logo" },
    thumbnail: SERVER + "/thumbnail.jpg", publishedAtMillis: Date.parse("2026-12-09T16:49:38Z"),
  }]);
});

test("an offline stream is still listed, marked offline, with no thumbnail", async () => {
  const { x } = run(OFFLINE);
  const [it] = (await x.feed(null, "live")).items;
  assert.equal(it.title, "Throwaway Owncast (offline)");
  assert.equal(it.thumbnail, null);
  assert.equal(it.publishedAtMillis, null);
});

test("a trailing slash in the setting makes no difference", async () => {
  const { x, missed } = run(ONLINE, { server: SERVER + "/" });
  assert.equal((await x.feed(null)).items[0].id, SERVER);
  assert.deepEqual(missed, []);
});

test("the setting is cut to its origin: path, query and trailing slash go", async () => {
  const { x, missed } = run(ONLINE, { server: "HTTP://127.0.0.1:18080/live/?x=1" });
  assert.equal((await x.feed(null)).items[0].id, SERVER);
  assert.deepEqual(missed, []);
});

test("no server set, or one without http(s), is an error", async () => {
  await assert.rejects(run({}, { server: "" }).x.feed(null), /set the server address/);
  await assert.rejects(run({}, { server: "owncast.example" }).x.feed(null), /must start with http/);
});

test("a failing server answer is reported with its status", async () => {
  const { x } = run({ ["GET " + SERVER + "/api/status"]: [503, ""], ["GET " + SERVER + "/api/config"]: [200, fixture("config")] });
  await assert.rejects(x.feed(null), /\/api\/status answered 503/);
});

test("creator reads name, summary, tags and logo from /api/config", async () => {
  const { x } = run(ONLINE);
  const c = await x.creator(SERVER);
  assert.equal(c.name, "Throwaway Owncast");
  assert.equal(c.description, "A local test server streaming a generated test pattern.");
  assert.deepEqual(c.tags, ["test", "generated"]);
  assert.equal(c.avatar, SERVER + "/logo");
  assert.deepEqual(c.tabs, ["live"]);
  assert.equal((await x.tabItems(SERVER, "live", null)).items.length, 1);
  assert.deepEqual((await x.tabItems(SERVER, "shorts", null)).items, []);
  assert.deepEqual((await x.uploads(SERVER, null)).items, []);
});

test("an id from another server is refused", async () => {
  const { x } = run(ONLINE);
  await assert.rejects(x.detail("https://other.example"), /is not http:\/\/127\.0\.0\.1:18080/);
});

test("detail carries the summary, tags and the viewer count", async () => {
  const { x } = run(ONLINE);
  const d = await x.detail(SERVER);
  assert.equal(d.item.type, "live");
  assert.equal(d.views, 1);
  assert.equal(d.description, "A local test server streaming a generated test pattern.\n\nTags: test, generated");
});

test("detail of an offline stream says so and has no viewers", async () => {
  const d = await run(OFFLINE).x.detail(SERVER);
  assert.equal(d.views, null);
  assert.match(d.description, /offline/);
});

test("streams: the HLS master playlist when online, an error when offline", async () => {
  const s = await run(ONLINE).x.streams(SERVER);
  assert.deepEqual(s.streams, [{ url: SERVER + "/hls/stream.m3u8", kind: "hls", mimeType: "application/vnd.apple.mpegurl" }]);
  assert.equal(s.live, true);
  await assert.rejects(run(OFFLINE).x.streams(SERVER), /offline/);
});

test("resolveUrl claims links on the user's server only", async () => {
  const { x } = run(ONLINE);
  assert.deepEqual(await x.resolveUrl(SERVER + "/"), { kind: "item", id: SERVER });
  assert.deepEqual(await x.resolveUrl(SERVER), { kind: "item", id: SERVER });
  assert.equal(await x.resolveUrl("http://127.0.0.1:18081/"), null);
  assert.equal(await x.resolveUrl(SERVER + ".evil.example/"), null);
});

test("chat registers a guest, keeps its token and opens the ws endpoint", async () => {
  const reg = { ["POST " + SERVER + "/api/chat/register"]: [200, { ...fixture("register"), accessToken: "a+b/c=" }], ["GET " + SERVER + "/api/chat?accessToken=a%2Bb%2Fc%3D"]: [200, fixture("chat-history")] };
  const a = run({ ...ONLINE, ...reg });
  const ep = await a.x.chat(SERVER);
  assert.deepEqual(a.missed, []);
  assert.equal(ep.url, "ws://127.0.0.1:18080/ws?accessToken=a%2Bb%2Fc%3D");
  assert.equal(a.kv["chatToken:" + SERVER], "a+b/c=");
  // a saved token the server still knows is reused: no register call
  const b = run({ ...ONLINE, ["GET " + SERVER + "/api/chat?accessToken=a%2Bb%2Fc%3D"]: [200, fixture("chat-history")] }, { saved: { ["chatToken:" + SERVER]: "a+b/c=" } });
  assert.equal((await b.x.chat(SERVER)).url, ep.url);
  assert.deepEqual(b.missed, []);
  // one it rejects (401 or 403) is replaced
  const d = run({ ...ONLINE, ...reg, ["GET " + SERVER + "/api/chat?accessToken=old"]: [403, "forbidden"] }, { saved: { ["chatToken:" + SERVER]: "old" } });
  assert.equal((await d.x.chat(SERVER)).url, ep.url);
  // any other status is an error and makes no new guest
  const e = run({ ...ONLINE, ...reg, ["GET " + SERVER + "/api/chat?accessToken=old"]: [500, ""] }, { saved: { ["chatToken:" + SERVER]: "old" } });
  await assert.rejects(e.x.chat(SERVER), /answered 500/);
  assert.equal(e.kv["chatToken:" + SERVER], "old");
  assert.ok(!e.log.some((l) => l.key.startsWith("POST")));
  // (401 case)
  const c = run({ ...ONLINE, ...reg, ["GET " + SERVER + "/api/chat?accessToken=old"]: [401, "unauthorized"] }, { saved: { ["chatToken:" + SERVER]: "old" } });
  assert.equal((await c.x.chat(SERVER)).url, ep.url);
});

test("chat over https uses wss", async () => {
  const S = "https://live.example.org";
  const { x } = run({ ["GET " + S + "/api/config"]: [200, fixture("config")], ["POST " + S + "/api/chat/register"]: [200, fixture("register")] }, { server: S });
  assert.equal((await x.chat(S)).url, "wss://live.example.org/ws?accessToken=TOKEN");
});

test("chat is reported unavailable when the server turned it off or wants a sign-in", async () => {
  const off = run({ ["GET " + SERVER + "/api/config"]: [200, fixture("config-chat-off")] });
  assert.match((await off.x.chat(SERVER)).unavailable, /turned off/);
  assert.deepEqual(off.log.map((l) => l.key), ["GET " + SERVER + "/api/config"]);
  const auth = run({ ["GET " + SERVER + "/api/config"]: [200, { ...fixture("config"), chatRequireAuthentication: true }] });
  assert.match((await auth.x.chat(SERVER)).unavailable, /sign-in/);
});

test("chatParse turns CHAT frames into messages, emoji into emotes, and answers PING", async () => {
  const { x } = run({});
  const frames = fixture("chat-frames");
  const b = await x.chatParse(frames);
  assert.equal(b.messages.length, 1);
  const m = b.messages[0];
  assert.equal(m.id, "q_3Y-0kdg");
  assert.equal(m.author, "xenodochial-mccarthy");
  assert.equal(m.timeMillis, Date.parse("2026-12-09T16:50:39.070323698Z"));
  assert.deepEqual(m.parts, [
    { text: "hello world " },
    { emote: { name: ":blobwave:", image: SERVER + "/img/emoji/blob/blobwave.png" } },
    { text: " & <3" },
  ]);
  assert.deepEqual(b.reply, ['{"type":"PONG"}']);
});

test("chatParse strips nested tags until none is left", async () => {
  const { x } = run({});
  const b = await x.chatParse([JSON.stringify({ type: "CHAT", id: "n", body: "<p><scr<script>ipt>alert(1)</scr</script>ipt> a < b</p>", timestamp: "2026-12-09T16:50:15Z" })]);
  const text = b.messages[0].parts.map((p) => p.text).join("");
  assert.equal(text, "alert(1) a < b");
  assert.ok(!/<script/i.test(text));
});

test("chatParse ignores join messages, garbage and empty bodies, and reads several lines in one frame", async () => {
  const { x } = run({});
  const chatLine = (id, body) => JSON.stringify({ type: "CHAT", id, body, timestamp: "2026-12-09T16:50:15Z", user: { displayName: "ann" } });
  const b = await x.chatParse(["not json", JSON.stringify({ type: "USER_JOINED", id: "j" }), chatLine("1", "<p>one</p>") + "\n" + chatLine("2", "<p>two &#39;x&#39;</p>"), chatLine("3", "<p></p>")]);
  assert.deepEqual(b.messages.map((m) => [m.id, m.parts]), [["1", [{ text: "one" }]], ["2", [{ text: "two 'x'" }]]]);
  assert.deepEqual(b.reply, []);
});

test("an nsfw server is hidden from the feed and refused by detail, streams and chat", async () => {
  const nsfw = { ...ONLINE, ["GET " + SERVER + "/api/config"]: [200, { ...fixture("config"), nsfw: true }] };
  const { x } = run(nsfw);
  assert.deepEqual((await x.feed(null)).items, []);
  assert.deepEqual((await x.tabItems(SERVER, "live", null)).items, []);
  await assert.rejects(x.detail(SERVER), /nsfw/);
  await assert.rejects(x.streams(SERVER), /nsfw/);
  await assert.rejects(x.chat(SERVER), /nsfw/);
});

test("chat hands the history to the first chatParse, once, before the live frames", async () => {
  const { x } = run({ ...ONLINE, ["POST " + SERVER + "/api/chat/register"]: [200, fixture("register")], ["GET " + SERVER + "/api/chat?accessToken=TOKEN"]: [200, fixture("chat-history")] });
  await x.chat(SERVER);
  const hist = fixture("chat-history");
  const first = await x.chatParse(["not json"]);
  assert.deepEqual(first.messages.map((m) => m.id), hist.map((h) => h.id));
  assert.deepEqual((await x.chatParse(["not json"])).messages, []);
});

test("a chat message with no user falls back to the author guest", async () => {
  const { x } = run({});
  const line = (id, user) => JSON.stringify({ type: "CHAT", id, body: "<p>hi</p>", timestamp: "2026-12-09T16:50:15Z", user });
  const b = await x.chatParse([line("a", null), line("b", {}), line("c", { displayName: "ann" })]);
  assert.deepEqual(b.messages.map((m) => m.author), ["guest", "guest", "ann"]);
});
