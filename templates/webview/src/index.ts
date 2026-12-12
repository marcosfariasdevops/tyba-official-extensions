import manifest from "../manifest.json";

// A starting point for a source whose player page builds its media address in the browser (a script computes it, a cookie decides it),
// so a plain http.get never sees it. Read docs/writing-an-extension.md#webview first: the WebView is a last resort, slower and heavier than http,
// and it is not a way past a paywall, DRM or a sign-in the user did not do themselves.
//
// The source below is made up: https://player.example.org/watch/<id> shows <h1 id="title"> and a <video> whose script requests a .m3u8.
// The capability "webview" and minApi 1.39.0 in the manifest are what make the global `webview` exist; the manifest's domains bound it:
// the page, every redirect, every sub-resource and every cookie must be on them, or they are dropped.

const SITE = "https://player.example.org";
const UA = `example-webview/${manifest.version} (+https://example.org/contact)`;
const ID = /^[\w-]{1,64}$/;

function checkId(id: string): string {
  if (!ID.test(id)) throw new Error("Example WebView: bad id");
  return id;
}

// why: the global only exists with the capability, and load() throws on a device with no WebView engine; say it in words the user can act on
function needWebView(): typeof webview {
  if (typeof webview === "undefined") throw new Error("Example WebView: this tyba has no WebView support, update the app");
  return webview;
}

/** The title the page shows, from its HTML (html.select is the host's parser, faster than a regex in the sandbox). */
export function titleOf(page: string): string | null {
  return html.select(page, "#title")[0]?.text.trim() || null;
}

/** The first intercepted request that is a playlist, or null. */
export function playlistOf(res: WebViewResult): InterceptedRequest | null {
  return res.intercepted.find((r) => /\.m3u8(?:$|\?)/i.test(r.url)) ?? null;
}

const extension: Extension = {
  async detail(id) {
    const wv = needWebView();
    const res = await wv.load(`${SITE}/watch/${checkId(id)}`, { waitForSelector: "#title", timeoutMillis: 20_000 });
    const title = titleOf(res.html);
    if (!title) throw new Error("Example WebView: no title on the page");
    return { item: { id, type: "video", title, url: `${SITE}/watch/${id}` } };
  },

  async streams(id) {
    const wv = needWebView();
    // waitForSelector: wait until the player exists. intercept: report the sub-resource requests that match; a string is a substring, "/regex/i" a regex.
    const res = await wv.load(`${SITE}/watch/${checkId(id)}`, { waitForSelector: "video", intercept: [".m3u8"], timeoutMillis: 20_000 });
    const playlist = playlistOf(res);
    if (!playlist) throw new Error("Example WebView: the page asked for no playlist");
    // The cookies and the User-Agent the page earned stay with the extension, and http.get sends them to the host they belong to.
    // The player is another matter: give it the headers it needs, here the same User-Agent and a Referer.
    return {
      streams: [{ url: playlist.url, kind: "hls" }],
      playerHeaders: { "user-agent": res.userAgent ?? UA, referer: `${SITE}/` },
    };
  },
};

globalThis.extension = extension;
