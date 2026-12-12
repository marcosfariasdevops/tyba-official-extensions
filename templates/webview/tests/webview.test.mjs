// Runs the bundled extension with a fake `webview`: the host's real one needs a WebView engine, so tests answer load() themselves.
import { build } from "esbuild";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", target: "es2023" })).outputFiles[0].text;

const PAGE = '<html><h1 id="title"> A Talk </h1><video></video></html>';

/** load answers by URL; calls records every request. html.select is the host's; a one-selector stand-in is enough here. */
function run(answers, { withWebView = true } = {}) {
  const calls = [];
  globalThis.html = { select: (_, css) => (css === "#title" ? [{ text: " A Talk ", html: "", attrs: {} }] : []) };
  if (withWebView) {
    globalThis.webview = {
      load: async (url, opts) => {
        calls.push({ url, opts });
        const hit = answers[url];
        if (!hit) throw new Error("not allowed: " + url);
        return hit;
      },
      cookies: () => [],
      userAgent: () => null,
      clearCookies: () => {},
    };
  } else delete globalThis.webview;
  new Function(code)();
  return { x: globalThis.extension, calls };
}

const WATCH = "https://player.example.org/watch/talk-1";

test("detail reads the title after the page has built it", async () => {
  const { x, calls } = run({ [WATCH]: { url: WATCH, html: PAGE, intercepted: [] } });
  const d = await x.detail("talk-1");
  assert.equal(d.item.title, "A Talk");
  assert.equal(calls[0].opts.waitForSelector, "#title");
});

test("streams return the playlist the page asked for, with the headers the player needs", async () => {
  const m3u8 = "https://cdn.example.org/talk-1/master.m3u8?token=abc";
  const { x, calls } = run({ [WATCH]: { url: WATCH, html: PAGE, userAgent: "Engine/1.0", intercepted: [{ url: "https://cdn.example.org/ad.js" }, { url: m3u8 }] } });
  const s = await x.streams("talk-1");
  assert.deepEqual(s.streams, [{ url: m3u8, kind: "hls" }]);
  assert.deepEqual(s.playerHeaders, { "user-agent": "Engine/1.0", referer: "https://player.example.org/" });
  assert.deepEqual(calls[0].opts.intercept, [".m3u8"]);
});

test("a page that asks for no playlist is an error in words", async () => {
  const { x } = run({ [WATCH]: { url: WATCH, html: PAGE, intercepted: [] } });
  await assert.rejects(() => x.streams("talk-1"), /asked for no playlist/);
});

test("a bad id never reaches the WebView", async () => {
  const { x, calls } = run({});
  await assert.rejects(() => x.streams("../etc"), /bad id/);
  assert.equal(calls.length, 0);
});

test("a host without WebView support says so", async () => {
  const { x } = run({}, { withWebView: false });
  await assert.rejects(() => x.detail("talk-1"), /no WebView support/);
});
