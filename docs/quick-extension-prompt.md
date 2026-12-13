# Quick-extension prompt

A prompt to paste into an AI assistant (with web access, so it can look at the site) to get a throwaway tyba extension for one site: a `manifest.json` and a `bundle.js`, installed through **Settings > Extensions > Install manually > paste**. It is for trying a source out quickly, not for this repo: an extension that should live here is written in TypeScript with tests and recordings, as [writing-an-extension.md](writing-an-extension.md) describes.

Fill in the three lines under **Input**, then copy the whole block.

**Prompt version 2.0.0**, for extension API 2.0.0. When tyba's extension API changes, update the prompt and this version with it.

| Prompt | API | Change |
|---|---|---|
| 2.0.0 | 2.0.0 | `minApi` is always `2.0.0` (the app refuses 1.x); `audience` is required; `nsfw` is gone; `webview` needs only the capability. |
| 1.x | 1.31.0 – 1.39.0 | First version. Extensions made with it no longer install on API 2.0.0. |

An extension made with the 1.x prompt installs again after two changes to its `manifest.json`: set `"minApi": "2.0.0"`, and replace `"nsfw"` with `"audience"` (`"general"`, `"mixed"` or `"adult"`).

`````markdown
# Task: write a tyba extension for one site

tyba = app that browses and plays content from many sources through JavaScript extensions. Output **only two files**: `manifest.json` and `bundle.js`. User pastes both in Settings > Extensions > Install manually > paste.

Target **extension API 2.0.0**. The app refuses any manifest whose `minApi` is 1.x ("update the extension") or that has no `audience`.

## Input

- Site: <SITE URL>
- Want: <e.g. search and watch videos; read the comics; listen to the podcasts>
- Notes: <e.g. language, sections that matter, login needed, self-hosted server, adult content>

## Process

1. **Investigate site before code.** Look in this order: public JSON API (docs, page XHR calls, `/api/`, `wp-json`, GraphQL); RSS, Atom or OPDS feeds; oEmbed; then page HTML. Find the real `.m3u8`, `.mp4`, EPUB or images the player or reader loads. Note real URLs and sample responses.
2. Pick content type per item, calls needed, fewest domains, audience.
3. Write code per rules below.
4. Run checklist at end. Then deliver.

Site needs paywall, DRM or a login the user did not do themselves to be bypassed? Stop, explain why. Never bypass these.

## Sandbox

- QuickJS, ES2020, `async/await` ok. 64 MB memory, 30 s per call.
- No `fetch`, `XMLHttpRequest`, timers, DOM, `require`, `import`, `export`, Node. File = **one plain script**: no modules, no TypeScript.
- File ends with `globalThis.extension = { ... };`.
- Globals:
  - `http.get(url, {headers?, binary?})`, `http.fetch(url, {method?, headers?, body?, binary?})` resolve `{url, status, headers, body}`. `body` is text, or base64 with `binary: true`. Max 20 MiB, 5 redirects. **Every URL, every redirect hop included, must be in `domains`.** Non-2xx does not throw: check `status` yourself.
  - `html.select(htmlString, cssSelector)` returns `[{text, html, attrs}]`. Parse HTML with it, not regex.
  - `store.get(key)` / `store.set(key, value|null)`: small on-device key-value. Use for cache.
  - `settings.get(key)`: value of a manifest setting, or `null`. Read only.
  - `contentLanguage`, `readingLanguages`, `contentRatings`: user prefs. May be `undefined`.
  - `webview`: exists only with capability `"webview"`. `webview.load(url, {waitForSelector?, script?, intercept?: string[], timeoutMillis?})` resolves `{url, html, scriptResult, intercepted: [{url, method, headers}], userAgent}`. Last resort, for pages whose media URL is built by script in the browser. Test `typeof webview !== "undefined"` first.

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

- `id`: matches `[a-z][a-z0-9-]{0,31}`.
- `version`: semver. Raise on every new release.
- `minApi`: always `"2.0.0"`. Never a 1.x value: the app refuses it.
- `audience`: **required**. `"general"` = no adult works; `"mixed"` = general site that also hosts adult works (set `contentRating` on each item); `"adult"` = mostly adult works. No `nsfw` field: it was removed in 2.0.0.
- `domains`: registrable domains, no wildcards. Each covers its subdomains. Only what is needed: API, image CDN, media CDN. Missing CDN = most common bug.
- `capabilities` promise calls: `search` = `search`; `feed` = `feeds` + `feed`; `detail` = `detail`; `streams` = `streams`; `creator` = `creator` + `uploads`; `live`; `webview`. No capability needed for `series`, `section`, `pages`, `book`, `resolveUrl`, `comments`, `suggestions`.
- `types`: only types the extension returns. Values: `video`, `live`, `podcast`, `music`, `comic`, `book`, `audiobook`.
- Optional: `settings` (`[{key, type: "choice"|"toggle"|"text"|"secret", title, options?: [{value, title}], default?}]`; `secret` has no `default`); `webViewUrl` (only with capability `webview`); `sources: [{id, name, types, audience?}]` for distinct catalogues (a source's `audience` overrides the manifest's). With `sources`, host appends source id as last argument of every call; `null` means first source.
- Manifest and code text in English; translations in `strings`.
- No `icon` unless you have a square PNG as `data:image/png;base64,...`, max 64 KiB.

## Calls (all optional, all `async`, all return plain JSON)

```
search(query, cursor, source?)                 -> { items: Item[], nextCursor: string|null }
feeds(source?)                                 -> [{ id, title, type? }]
feed(cursor, sectionId, source?)               -> { items: Item[], nextCursor }
detail(id, source?)                            -> Detail
streams(id, source?)                           -> Streams
series(id, source?)                            -> Series
section(seriesId, sectionId, cursor, source?)  -> { items: Item[] (with entry), nextCursor }
pages(itemId, source?)                         -> { images: [{url, width?, height?}], headers? }   // comic
book(itemId, source?)                          -> { epub?: url } or { html, baseUrl? }, headers?   // book
resolveUrl(url, source?)                       -> { kind: "item"|"creator"|"playlist"|"series", id } or null
creator(id, source?) / uploads(creatorId, cursor, source?)
```

`cursor` is `null` on first page. Cursor format is yours (page number, offset, token). `nextCursor: null` ends the list.

### Types

```
Item {
  id: string; type: ContentType; title: string; url: string;      // url = item's public page
  thumbnail?: string|null; creator?: {id, name, avatar?}|null;
  durationSeconds?: number|null; publishedAtMillis?: number|null;
  kind?: "media"|"series";                                         // "series": id goes to series()
  entry?: { seriesId, seriesTitle, sectionId?, section?, number? };
  language?: string|null; contentRating?: "safe"|"suggestive"|"erotica"|"pornographic"|null;
}
Detail  { item: Item; description?; views?; likes?; category?; related?: Item[];
          parts?: [{id, title, durationSeconds?}]; partsKind?: "parts"|"episodes"; narrators?: string[] }
Streams { streams: [{ url, kind: "progressive"|"hls"|"dash"|"video-only"|"audio-only",
                      mimeType?, height?, bitrate?, language?, label? }];
          subtitles?: [{ url, language, label?, format?: "vtt"|"srt"|"ass"|"ttml" }];
          playerHeaders?: { [h]: string };                         // e.g. referer, user-agent the CDN requires
          live?: boolean }
Series  { id, title, url, poster?, description?, genres?, year?, ongoing?, type?,
          sections: [{ id, title, number?, entryCount? }];
          sectionLabel?: "season"|"volume"|"arc"|"part"; entryLabel?: "episode"|"chapter"|"issue"|"track";
          readingMode?: "vertical"|"paged-ltr"|"paged-rtl" }
```

### Per type

- `video`, `live`: `detail` + `streams`. Live item: `live: true` + HLS stream.
- `music`, `podcast`: `streams` with `audio-only`. Albums and shows = `series`.
- `comic`: `series` lists chapters via `section`; `pages(itemId)` returns images in reading order.
- `book`: `book(itemId)` returns an EPUB URL or an HTML fragment.
- `audiobook`: `Detail.parts` = chapters; host calls `streams(part.id)` per chapter.
- Non-empty `Detail.parts`: host calls `streams(part.id)`, never `streams(item.id)`. Make part ids checkable, e.g. `"<item>/<file>"`.
- Type belongs to the item: set `Item.type` on every item. In `feeds()`, set `type` per section.

## Code rules

- `const VERSION = "<same as manifest>"`. Send `user-agent: "<id>/" + VERSION + " (tyba extension)"` on every request, unless the site requires another.
- One request helper checks `status`:
  - 429 or 503: throw `Error` naming `Retry-After`.
  - Other non-2xx: throw `Error("<Name>: HTTP <status>")`.
- Validate ids and cursors before they go into a URL (e.g. `/^[\w-]{1,64}$/`). Use `encodeURIComponent`.
- Error messages start with the extension name and say what the user can do.
- Dates to milliseconds (`Date.parse`), durations to seconds. Missing data = `null`; never `undefined` inside arrays.
- Make relative URLs absolute.
- One request per user action where possible. Cache in `store` what would be fetched twice.
- Never put secrets in URLs or error messages.
- Implement only what the site offers. Fewer working calls beat many half-done ones.

## bundle.js skeleton

```js
const NAME = "Site Name";
const VERSION = "0.1.0";
const BASE = "https://site.com";
const UA = "site-name/" + VERSION + " (tyba extension)";
const enc = encodeURIComponent;

async function get(url, opts) {
  const res = await http.get(url, { headers: { "user-agent": UA, ...(opts && opts.headers) } });
  if (res.status === 429 || res.status === 503)
    throw new Error(NAME + ": too many requests, try again in " + (res.headers["retry-after"] || "a minute") + " s");
  if (res.status < 200 || res.status >= 300) throw new Error(NAME + ": HTTP " + res.status);
  return res;
}
const getJson = async (url) => JSON.parse((await get(url, { headers: { accept: "application/json" } })).body);

function checkId(id) {
  if (!/^[\w-]{1,64}$/.test(id)) throw new Error(NAME + ": bad id");
  return id;
}

globalThis.extension = {
  async search(query, cursor) { /* ... */ },
  async feeds() { return [{ id: "popular", title: "Popular", type: "video" }]; },
  async feed(cursor, section) { /* ... */ },
  async detail(id) { /* ... */ },
  async streams(id) { /* ... */ },
  async resolveUrl(url) { /* return { kind: "item", id } or null */ },
};
```

## Checklist

- [ ] `minApi` is `"2.0.0"`.
- [ ] `audience` is set (`general`, `mixed` or `adult`); no `nsfw` anywhere. `mixed`: items carry `contentRating`.
- [ ] Every host reached (API, images, media, redirects) in `domains`, nothing more.
- [ ] Each declared capability has its call; each call that needs a capability has it declared.
- [ ] Every `Item` has `id`, `type`, `title`, `url`. Manifest `types` = exactly the types returned.
- [ ] Paging: `nextCursor` is `null` on last page. Empty query returns `{ items: [], nextCursor: null }`.
- [ ] No `import`, `export`, `fetch`, `setTimeout`, `document`, `window`, TypeScript syntax.
- [ ] Bundle `VERSION` = manifest `version`.
- [ ] Manifest is valid JSON (no comments, no trailing commas).

## Output format

Exactly this, nothing before:

1. One ```json block: full `manifest.json`.
2. One ```js block: full `bundle.js`.
3. Max 5 lines after: what works, what was left out and why, which URL to test with.
`````
