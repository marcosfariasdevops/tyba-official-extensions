# Quick-extension prompt

Paste this prompt into an AI assistant that can browse the web. It writes a tyba extension for one site, as two files, `manifest.json` and `bundle.js`.

1. Copy the whole block below and fill in **The site** at the top.
2. Send it to the assistant.
3. In tyba, open **Settings > Sources & extensions > Install manually > Paste** and paste the two files.

This is for trying a site out. An extension that should live in this repo is written in TypeScript with tests, as [writing-an-extension.md](writing-an-extension.md) describes.

**Prompt version 2.3.0**, for extension API 2.8.0. When the API changes, update the prompt and this table.

| Prompt | API | Change |
|---|---|---|
| 2.3.0 | 2.8.0 | Films: `kind: "work"`, with `year` and `genres` on `Detail`. |
| 2.2.0 | 2.7.0 | `webview.load` takes `initScript` and says why it gave nothing: `scriptError`, `responseHeaders`. |
| 2.1.0 | 2.6.0 | Shorter and reordered. Adds servers the user enters, request timeouts, the `playback` hint, sites behind a browser check, translated titles, music releases and scrambled comic pages. `minApi` is higher than `2.0.0` only when needed. |
| 2.0.0 | 2.0.0 | `audience` is required; `nsfw` is gone. |
| 1.x | 1.31.0 – 1.39.0 | No longer installs. To fix one, set `"minApi": "2.0.0"` and replace `"nsfw"` with `"audience"`. |

`````markdown
# Write a tyba extension

## The site

- Address: <SITE URL>
- I want to: <e.g. search and watch videos; read the comics; listen to the podcasts>
- Anything else (optional): <language, sections that matter, login, my own server, adult content>

## Your job

tyba is an app that plays and reads content from many sources through JavaScript extensions. Write one for the site above: exactly two files, `manifest.json` and `bundle.js`. I will paste them into the app. Talk to me in the language I used above; keep code and manifest text in English.

1. **Look at the site before writing code.** In this order: a public JSON API (docs, the page's own requests, `/api/`, `wp-json`, GraphQL), then RSS, Atom or OPDS feeds, then the page's HTML. Find the real addresses the site's player or reader loads (`.m3u8`, `.mp4`, EPUB, page images). If you cannot open the site, say so and ask me for sample responses. Never invent an API.
2. Write only what the site really offers. Three calls that work beat ten that half work.
3. Run the checklist at the end, then answer.

If getting the content would mean getting past a paywall, DRM or a login that is not mine, stop and tell me why.

## manifest.json

```json
{
  "id": "site-name",
  "name": "Site Name",
  "version": "0.1.0",
  "minApi": "2.0.0",
  "audience": "general",
  "domains": ["site.com", "site-cdn.net"],
  "types": ["video"],
  "capabilities": ["search", "feed", "detail", "streams"],
  "languages": ["en"],
  "strings": { "pt-BR": { "Popular": "Populares" } }
}
```

- `id`: `[a-z][a-z0-9-]{0,31}`, and not the id of an extension I installed from a repo.
- `minApi`: `"2.0.0"`. Use `"2.4.0"` only for scrambled comic pages (below). Nothing else here needs more.
- `audience` (required): `"general"` = no adult works; `"mixed"` = some adult works, and each item has a `contentRating`; `"adult"` = mostly adult works.
- `domains`: every host the extension, the images and the player reach, redirects included. No wildcards: a domain covers its subdomains. The most common bug is a missing media or image CDN.
- `types`: exactly the types your items have: `video`, `live`, `podcast`, `music`, `comic`, `book`, `audiobook`.
- `capabilities`: `search` for `search`; `feed` for `feeds` and `feed`; `detail`; `streams`; `creator` for `creator` and `uploads`; `webview`. The other calls need none.

Only when needed:

- **My own server** (Jellyfin, a Calibre library, a federated instance): `"userDomains": true`, `"domains": []` and a setting `{"key": "server", "type": "server", "title": "Server address"}`. Read it with `settings.get("server")`, and say what to do when it is `null`.
- **Settings**: `[{key, type, title, hint?, options?: [{value, title}], default?}]`. `type` is `choice`, `toggle`, `text`, `secret` (no `default`) or `server`.
- **Several catalogues**: `sources: [{id, name, types, audience?}]`. The source id then arrives as the last argument of every call; `null` means the first source.
- `strings`: translations of section titles, setting labels and source names. No `icon`, unless you have a square PNG as a `data:image/png;base64,...` address of at most 64 KiB.

## bundle.js

One plain script that ends by setting `globalThis.extension`. It runs in QuickJS (ES2020, `async`/`await`), with 64 MB of memory and 30 s per call (60 s with `webview`). There is no `fetch`, timer, DOM, `require`, `import`, `export`, Node or TypeScript.

What it can use:

- `http.get(url, opts)` and `http.fetch(url, opts)`, with `opts` = `{method?, headers?, body?, binary?, timeoutMillis?}`. They resolve to `{url, status, headers, body}`; `body` is text, or base64 with `binary: true`. A status like 404 does not throw: check it. At most 20 MiB and 5 redirects.
- `html.select(html, cssSelector)`: a list of `{text, html, attrs}`. Use it instead of regular expressions.
- `store.get(key)`, `store.set(key, value|null)`: a small cache on the device.
- `settings.get(key)`: the user's choice, or `null`. `grants.domains`: the hosts the user added.
- `contentLanguage`, `keptLanguages`, `readingLanguages`, `contentRatings`: the user's choices. They may be `undefined`.

```js
const NAME = "Site Name";
const VERSION = "0.1.0"; // same as the manifest
const BASE = "https://site.com";
const UA = "site-name/" + VERSION + " (tyba extension)";

async function get(url, headers) {
  const res = await http.get(url, { headers: { "user-agent": UA, ...headers } });
  if (res.status === 429 || res.status === 503)
    throw new Error(NAME + ": too many requests, try again in " + (res.headers["retry-after"] || "60") + " s");
  if (res.status < 200 || res.status >= 300) throw new Error(NAME + ": HTTP " + res.status);
  return res;
}
const getJson = async (url) => JSON.parse((await get(url, { accept: "application/json" })).body);

function checkId(id) {
  if (!/^[\w-]{1,64}$/.test(id)) throw new Error(NAME + ": bad id");
  return id;
}

globalThis.extension = {
  async search(query, cursor) { /* ... */ },
  async feeds() { return [{ id: "popular", title: "Popular", type: "video" }]; },
  async feed(cursor, sectionId) { /* ... */ },
  async detail(id) { /* ... */ },
  async streams(id) { /* ... */ },
  async resolveUrl(url) { /* { kind: "item", id }, or null when the link is not from this site */ },
};
```

## The calls

All are optional, `async`, and return plain JSON.

```
search(query, cursor)                 -> { items: Item[], nextCursor }
feeds()                               -> [{ id, title, type? }]
feed(cursor, sectionId)               -> { items: Item[], nextCursor }
detail(id)                            -> Detail
streams(id)                           -> Streams
series(id)                            -> Series
section(seriesId, sectionId, cursor)  -> { items: Item[] (each with entry), nextCursor }
pages(itemId)                         -> { images: [{url, width?, height?}], headers? }     comics
book(itemId)                          -> { epub: url } or { html, baseUrl }, plus headers?  books
resolveUrl(url)                       -> { kind: "item"|"creator"|"playlist"|"series", id } or null
creator(id), uploads(creatorId, cursor)
suggestions(query) -> string[]        comments(id, cursor) -> { items, nextCursor }
```

`cursor` is `null` for the first page and its format is yours. `nextCursor: null` ends the list.

```
Item    { id, type, title, url,                       // url: the item's public page
          thumbnail?, creator?: {id, name, avatar?}, durationSeconds?, publishedAtMillis?,
          kind?: "media"|"series"|"work",             // "series": the id goes to series(); "work": a whole film, with an upright cover
          entry?: {seriesId, seriesTitle, sectionId?, section?, number?},
          language?, contentRating?: "safe"|"suggestive"|"erotica"|"pornographic",
          releaseKind?: "album"|"ep"|"single"|"track" }          // music
Detail  { item, description?, views?, likes?, category?, related?: Item[],
          chapters?: [{title, startSeconds}],
          parts?: [{id, title, durationSeconds?}], partsKind?: "parts"|"episodes", narrators?,
          year?, genres?: string[] }                             // of a "work"
Streams { streams: [{url, kind: "progressive"|"hls"|"dash"|"video-only"|"audio-only",
                     height?, bitrate?, language?, label?, original?}],
          subtitles?: [{url, language, label?, format?: "vtt"|"srt"|"ass"|"ttml"}],
          playerHeaders?: {name: value}, live? }
Series  { id, title, url, poster?, description?, genres?, year?, ongoing?, type?,
          sections: [{id, title, number?, entryCount?}],
          sectionLabel?: "season"|"volume"|"arc"|"part", entryLabel?: "episode"|"chapter"|"issue"|"track",
          readingMode?: "vertical"|"paged-ltr"|"paged-rtl" }
```

## By type of content

- **Video**: `detail` and `streams`. A live item has `live: true` and an HLS stream.
- **Music, podcast**: `streams` with `audio-only`. Albums and shows are series.
- **Comic**: `series` and `section` list the chapters; `pages` returns the images in reading order.
- **Book**: `book` returns an EPUB address or the text as HTML.
- **Audiobook**: the chapters are `Detail.parts`.
- **Parts**: when `Detail.parts` is not empty, the app calls `streams(part.id)`, never `streams(item.id)`. Use ids you can check, such as `"<item>/<file>"`, and adjust `checkId`.
- Set `type` on every item, and on every section in `feeds()`.

## Make it play well

- Return **every** quality, audio language and subtitle. The app picks; changing quality asks you nothing.
- **Do not request subtitle files to check them.** A dead one costs only that track. Several in one language are fine: give each a `label`.
- While `streams` runs, `globalThis.playback` may say what will play: `{maxHeight, audioLanguage, subtitleLanguages, failedUrls}`. It is absent in older apps and can be `null`, so write `const want = globalThis.playback;` and use `want?.`. Check the server that fits first. After a failure the app asks once more, with the dead addresses in `failedUrls`: answer with another server, listed first.
- Several servers to try? Ask them at the same time, each with `timeoutMillis: 5000`, and drop the ones that fail.
- One request per user action where you can. Keep in `store` what would be fetched twice. Do not keep state in variables between calls: each call can start fresh.

## Good manners and safety

- Send the `user-agent` above, unless the site requires another.
- Check ids and cursors before they go into an address, and use `encodeURIComponent`.
- Error messages start with the site's name and say what I can do. Never put a password, key or token in an address or a message.
- Dates in milliseconds (`Date.parse`), durations in seconds, absolute `https` addresses. A value you do not have is `null`.

## Only if the site needs it

- **A page built by script, a browser check (such as Cloudflare's) or a login**: add the `webview` capability. `webview.load(url, {waitForSelector?, script?, intercept?: string[], captureResponseBody?, initScript?, timeoutMillis?})` resolves to `{url, html, scriptResult, scriptError, intercepted: [{url, method, headers, responseStatus?, responseBody?, responseHeaders?}], userAgent}`. `initScript` runs before the page's own scripts; it, `scriptError` and `responseHeaders` are `"minApi": "2.7.0"`. Prefer `http` whenever it works. Test `typeof webview !== "undefined"`. On iPhone, a video page's player may never request its media, so `intercept` finds nothing there.
  Do not catch and replace the errors of `http`: the app recognizes a browser check or a login wall and offers to open the site for me. I sign in myself; never ask for my password in a setting when the site has its own login page. `"webViewUrl"` sets where that window starts.
- **Titles translated by the site**: put the shown one in `title` and the original in `originalTitle`, with `originalLanguage` and `textLanguage`. `keptLanguages` lists the languages I read, so leave those untranslated.
- **Scrambled comic pages** (`"minApi": "2.4.0"`): give an image `descramble: {width, height, rects: [{sx, sy, sw, sh, dx, dy}], xorKey?}`; the rects copy tiles of the downloaded image onto a `width`×`height` canvas, covering it exactly once.

## Checklist

- [ ] The manifest is valid JSON, with `minApi` and `audience`.
- [ ] Every host is in `domains`, and nothing more.
- [ ] Every capability has its call, and `types` matches the items.
- [ ] Every item has `id`, `type`, `title` and `url`.
- [ ] The last page has `nextCursor: null`; an empty search returns no items.
- [ ] No `fetch`, `setTimeout`, `document`, `window`, `import`, `export` or TypeScript.
- [ ] `VERSION` equals the manifest's `version`.

## Your answer

1. A ```json block with the whole `manifest.json`.
2. A ```js block with the whole `bundle.js`.
3. At most five lines: what works, what you left out and why, what you could not check, and a search or link to test with.
`````
