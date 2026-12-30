# Writing an extension

This repo is the official extension repo of [tyba](https://github.com/marcosfariasdevops/tyba), and it is also meant to be copied: everything here works the same in a repo of your own. This page is the guide; [`own-repo.md`](own-repo.md) covers publishing a repo; [`quick-extension-prompt.md`](quick-extension-prompt.md) is a prompt that has an AI assistant write a throwaway two-file extension for a quick test; [`sdk/tyba.d.ts`](../sdk/tyba.d.ts) is the reference for every type and call. The host side is described in tyba's [`docs/extensions.md`](https://github.com/marcosfariasdevops/tyba/blob/dev/docs/extensions.md).

> [!NOTE]
> Whether an extension may live in *this* repo is decided by the ["What belongs here"](../README.md#what-belongs-here) rule. That rule is this repo's own; a repo of yours sets its own. The sandbox, the domain allowlist and the signing below apply to every repo alike.

## Start

```sh
npm ci
sh scripts/new-extension.sh my-source            # a JSON API: search, feeds, detail, streams (templates/starter)
sh scripts/new-extension.sh my-player webview    # a page that builds its media address in the browser (templates/webview)
sh scripts/check.sh                              # typecheck, node tests, bundle, replay recordings
```

The script copies [`templates/starter`](../templates/starter) or [`templates/webview`](../templates/webview) to `extensions/<id>/` and renames it. Both templates are built and tested by the gate, so they stay current with the SDK. Read the template's `src/index.ts` first: the comments say why each part is there.

An extension is a folder:

| File | What it is |
|---|---|
| `manifest.json` | What the extension is and may reach. Signed with the bundle. |
| `src/index.ts` | The code. Ends with `globalThis.extension = { ... }`. esbuild bundles it into `dist/index.js`, one plain script. |
| `tests/*.test.mjs` | Node tests: the bundle run against fake `http`, `settings` and `store`. |
| `tests/*.json` | Optional recordings of real HTTP exchanges, replayed offline by the tyba harness. |

## The sandbox

The bundle runs in QuickJS with 64 MB of memory and a 30 s limit per call. It sees only these globals (typed in `sdk/tyba.d.ts`):

- `http.get` / `http.fetch`: text bodies, or base64 with `binary: true`. Up to 20 MiB a body, 5 redirects, and every hop is checked against the allowlist. The host rate-limits per host. `timeoutMillis` (API 2.5.0) bounds one request. Two calls can run at once, each in its own engine, so keep no state in variables between calls.
- `html.select(source, css)`: the host's HTML parser; use it instead of parsing in JS.
- `store`: a small key-value store of your own, kept on the device.
- `playback` (API 2.6.0): only while `streams` runs, see [Playing well](#playing-well).
- `settings.get(key)`: what the user chose for a setting of the manifest. Extensions read settings and never write them.
- `grants.domains`: the hosts the user added; `contentLanguage`, `keptLanguages`, `readingLanguages`, `contentRatings`: the user's language and age-rating choices (`undefined` on an older host).
- `webview`: only with the capability of that name, see [WebView](#webview).

There is no `fetch`, no timers, no DOM, no Node. A `manifest.json` import is the one way to read your own version, for the User-Agent.

## The manifest

```json
{
  "id": "example-library",
  "name": "Example Library",
  "version": "0.1.0",
  "minApi": "2.0.0",
  "domains": ["api.example.org", "media.example.org"],
  "types": ["video", "audiobook"],
  "capabilities": ["search", "feed", "detail", "streams"],
  "audience": "general",
  "settings": [{ "key": "quality", "type": "choice", "title": "Preferred quality", "options": [{ "value": "720", "title": "720p" }, { "value": "1080", "title": "1080p" }], "default": "720" }],
  "sources": [{ "id": "films", "name": "Films", "types": ["video"] }, { "id": "audiobooks", "name": "Audiobooks", "types": ["audiobook"] }],
  "strings": { "pt-BR": { "Films": "Filmes", "Audiobooks": "Audiolivros" } }
}
```

- **`minApi`** is the newest API any field or call you use needs, and at least `2.0.0`: a 2.x app refuses a 1.x extension and asks for an update of the extension, and refuses one whose `minApi` is newer than its own API with an update prompt for the app. The table under [API versions](#api-versions) says where each feature starts. `minApi` is not a promise about calls: a call the host can check for (`resolveUrl`, `comments`, `series`, `pages`, `book`, `resolveHandle`) needs no capability.
- **`domains`** are the only hosts the extension may reach, signed with it, so a repo cannot widen them without signing again. A domain also covers its subdomains (`archive.org` covers `ia800.us.archive.org`), so name the registrable domain, not a wildcard. A version that asks for more domains needs the user's approval again. Ask for as few as you can.
- **`userDomains: true`** is for a source on a host only the user knows (a self-hosted server, a federated instance). `domains` may then be empty. The user adds hosts, or enters a `server` setting, and the host is granted when they save it. See Jellyfin, Plex, Owncast and PeerTube.
- **`capabilities`**: `search`, `feed`, `creator`, `detail`, `streams`, `live`, `segments`, `chat`, `timed-comments`, `progress`, `webview`. A capability promises the calls it names.
- **Settings** types: `region`, `choice`, `toggle`, and from API 1.33.0 `server` (an http(s) URL; needs `userDomains`; one per extension), `text` (one line) and `secret` (masked, stored on the device, never in logs, plain backups or recordings, no `default`).
- **`strings`**: the bundle and the manifest stay in English; this maps a language tag to translations of the texts the host shows (section titles, setting labels, source names).
- **`icon`**: a square PNG as a `data:image/png;base64,...` URI, at most 64 KiB. `scripts/icon.mjs` draws the ones in this repo; the host never fetches icons.
- **`idSpace`**: extensions with the same one use the same item ids, so the host shows one result per id (two front ends of one service).
- **`audience`** (API 2.0.0, required): who the source is for. `general`: no adult works; an unrated item counts as `safe`. `mixed`: a general source that also hosts adult works, rated per item; an unrated item counts as `suggestive`, and the app labels the extension "Mixed content". `adult`: mostly adult works; an unrated item counts as `erotica`, and the source is listed only when the user's age limit allows erotica and SFW mode is off. A source can override it with its own `audience`. An unknown value reads as `adult`, and a manifest without one is refused.
- **`languages`** (API 1.28.0): the languages the source publishes in. `origin` (`{name, url}`) credits an upstream project.

## What each item is: content types

An item says what it is in `Item.type`: `video`, `live`, `podcast`, `music`, `comic`, `book` or `audiobook`. The host opens it in the matching player or reader, so **the type belongs to the item, not to the extension**: one extension can list a film, a book and an audiobook side by side (see [Internet Archive](extensions/internet-archive.md)). Three more places declare a type, so the host can file things before it has loaded an item:

| Where | Since | What it says |
|---|---|---|
| `Manifest.types` | 1.31.0 | The types the extension offers, for the whole extension. |
| `SourceSpec.types` | 1.31.0 | The same for one of its sources; overrides the manifest's. |
| `FeedSection.type` | 1.31.0 | What one feed lists. Return it from `feeds()`. |

All three are hints for Browse. If they are missing, the host uses the source's only type, or the most common type of the first page. `Item.type` is what plays. Name only types the extension really returns; an item whose type is not declared still opens, but is easy to lose in Browse.

How each type is served:

| Type | Calls | Example |
|---|---|---|
| `video`, `live` | `detail`, `streams` (`live: true` and an HLS stream for a live one), optional `chat` | [peertube](extensions/peertube.md), [owncast](extensions/owncast.md), [jellyfin](extensions/jellyfin.md) |
| `music`, `podcast` | `detail`, `streams` with `audio-only` streams; albums and shows are `series` | [opensubsonic](extensions/opensubsonic.md), [rss](extensions/rss.md) |
| `audiobook` (1.35.0) | `Detail.parts` are the chapters, one stream each, `narrators`; optional capability `progress` | [internet-archive](extensions/internet-archive.md) (LibriVox) |
| `comic` (1.26.0) | `pages(itemId)` returns the page images; `series` gives the chapters and a reading mode | [pepper-carrot](extensions/pepper-carrot.md), [opds](extensions/opds.md) |
| `book` (1.34.0) | `book(itemId)` returns one EPUB URL or an HTML fragment | [gutenberg](extensions/gutenberg.md), [wikisource](extensions/wikisource.md) |

**Series.** A work with sections and entries (seasons and episodes, volumes and chapters, albums and tracks) is a `kind: "series"` item whose id goes to `series(id)`; `section(seriesId, sectionId, cursor)` pages the entries, each an item with `entry` set. `sectionLabel` and `entryLabel` name them.

**Whole works.** A film or other item that is a whole work in one piece is `kind: "work"` in lists and in `detail`. Its id still goes to `detail(id)` and `streams(id)`. The host shows an upright cover, so send one in `thumbnail`, with the first release in `publishedAtMillis`. `Detail` can add the work's `year` and `genres`; leave them out of the description. An older host reads an unknown kind as `media`, so this needs no higher `minApi`. A home video, a clip, an advert or an episode stays `media`.

**Parts.** A non-empty `Detail.parts` makes the host play `streams(part.id)`, never `streams(item.id)`; it is how an audiobook, an album without a series page or a multi-file film is played. Keep a part id checkable (`<item>/<file>`) and verify it against the item's data again in `streams`, so a made-up id never gets a URL.

## Sources

A manifest with `sources` is several sources in one extension, each its own entry in Browse, search and filters, with its own name, icon, capabilities, `types`, `languages` and `audience`. The host then passes the source id as **one extra last argument of every call** (`search(query, cursor, source)`, `feed(cursor, section, source)`, `detail(id, source)`); with no source in context it is `null`, which means the first. When the manifest lists `commentSorts`, `comments` takes the sort before the source. Use sources when the same code serves distinct catalogues a user would browse separately (a mirror family, a site with a films and a books section); use one source with several feeds when they are the same catalogue. `templates/starter` shows both ways of declaring the type: per source and per feed, and per item in the code.

## The calls

Every call is optional and returns plain JSON. The ones most extensions need:

| Call | Returns | Notes |
|---|---|---|
| `search(query, cursor, source?)` | `Page<Item>` | `cursor` is `null` for the first page; `nextCursor: null` ends the list. A cursor is yours to define; keep it small and check it when it comes back. |
| `feeds(source?)`, `feed(cursor, section, source?)` | `FeedSection[]`, `Page<Item>` | The host lists the sections on Browse; the section id comes back to `feed`. |
| `detail(id, source?)` | `Detail` | Description, chapters, `related`, `parts`. |
| `streams(id, source?)` | `Streams` | `progressive`, `hls`, `dash`, `video-only`, `audio-only`; subtitles in vtt, srt, ass, ttml or bcc; `playerHeaders` for the player. |
| `creator`, `uploads`, `playlists`, `playlist`, `posts`, `tabItems` | channel pages | For a source with channels. |
| `resolveUrl(url)` | `UrlTarget \| null` | A pasted link; `null` means not mine, a throw means mine but failed. API 1.17.0. |
| `resolveHandle(handle)` | `UrlTarget \| null` | A tapped `@handle`. API 1.36.0. |
| `comments`, `timedComments`, `suggestions` | | Comments, time-synced comments (capability `timed-comments`), search completions. |
| `chat`, `chatParse` | | Live chat over a websocket (capability `chat`). |
| `localizedText`, `localizedSeriesText` | `LocalizedText \| null` | A title and description in the language the user asks for. API 2.1.0 / 2.2.0. |
| `segments(from, itemId, url)` | `Segment[]` | Parts to skip in another source's item (capability `segments`, `segmentSources` in the manifest). |
| `progress`, `setProgress` | `ListeningProgress`, nothing | Listening position of an audiobook, synced both ways (capability `progress`, 1.35.0). |

`sdk/tyba.d.ts` has the exact shape of each, with the API version a field arrived in. A field the host does not know is ignored, and an unknown enum value reads as the safest one (an unknown `ContentType` as `video`, an unknown `ContentRating` as `pornographic`).

**Content rating.** Rate what you can: `Item.contentRating` and `Series.contentRating` are `safe`, `suggestive`, `erotica` or `pornographic`. The host uses the item's own rating first, then, for an entry listed in a series section, the series' rating (API 2.0.0), then the source audience's default. So rate a series once and leave its entries unrated unless one differs. Items above the user's limit are dropped from every list, and `contentRatings` tells you which ratings the user allows, so you can filter at the source too.

## Playing well

- Return every quality, audio language and subtitle: the app picks, and a change of quality asks for nothing.
- Do not request subtitle files to check them: a dead one costs only that track. Several in one language are grouped, so give each a `label`.
- While `streams` runs, `globalThis.playback` (API 2.6.0) says what will play, so check that server first. It is absent in an older app and `null` for a download. After a playback that failed or stalled the app asks once more with the dead addresses in `failedUrls`: answer with another server.
- With several servers to try, ask them together, each with `timeoutMillis`, and drop the ones that fail.
- Let an error from `http` through: the app recognizes a browser check or a sign-in wall and, for an extension with `webview`, offers to open the site.

## WebView

API 1.39.0 adds the capability `webview` and a frozen `webview` global, for the two cases `http` cannot serve: a page whose content or media address is built by its own script in the browser, and a sign-in the user has to do in a browser window.

```ts
const res = await webview.load("https://player.example.org/watch/1", {
  waitForSelector: "video",   // wait until the page has built what you need
  script: "document.title",   // run in the page after that; the string result comes back in scriptResult
  intercept: [".m3u8"],       // report sub-resource requests matching these (substring, or /regex/i)
  timeoutMillis: 20_000,      // capped by the 30 s call limit
});
// res: { url, html, scriptResult, scriptError, intercepted: [{ url, method, headers }], userAgent }
```

From API 2.7.0, when `webview.load` gives nothing you can tell why: `scriptError` holds what `script` threw, a load that ends on a Cloudflare check page throws as a `fetch` does (so the app offers to open the site), and with `captureResponseBody` each intercepted entry has the `responseHeaders` the page could read, never `set-cookie`. `initScript` runs before the page's own scripts, in the hidden browser only. An older app ignores `initScript` and returns neither field, so set `minApi` to `2.7.0` if you cannot work without them.

Also `webview.cookies(url)`, `webview.userAgent()` and `webview.clearCookies()`.

- **It is not free.** It needs the device's own engine (Android WebView, WebKitGTK on Linux, WebView2 on Windows, WKWebView on macOS), is slower than `http`, and `load` throws where there is none. Prefer `http` and the source's own API. Test `typeof webview !== "undefined"` and fail with a message the user can act on, as `templates/webview` does.
- **The allowlist holds in every layer.** The page URL, every redirect, every sub-resource and every cookie must be on the manifest's `domains` or the user's grants; the rest is dropped, and the traffic goes through the app's network settings. The page is capped at 8 MiB of HTML and 500 intercepted requests.
- **Cookies stay on the device.** What a page earns (a clearance cookie, a session) is kept per extension, never synced, never in a plain backup, wiped on uninstall or with "Clear browser data", and `http` sends it to the host it belongs to. Load once, then use `http.get`.
- **A sign-in is the user's.** The extension's settings page opens a sign-in window at `webViewUrl` (a host of `domains`; default the first). The user types into the browser window, not into a field of the extension; the extension reads only the cookies the sign-in left.
- **Not a way round a protection.** A WebView is for what a normal browser shows the user. It is not for getting past a paywall, a DRM or a sign-in the user did not do themselves, and this repo accepts no extension that does; a repo of your own answers to the law and the source's terms, not to this guide.
- **Test with a fake.** The harness cannot drive a real engine, so tests put a fake `webview` in place and answer `load` themselves, as `templates/webview/tests` does. Run the extension by hand in the app (or desktop build) once before you ship it.

## Tests

1. **Node tests** (`tests/*.test.mjs`) are where the logic is checked. Every extension here bundles `src/index.ts` with esbuild, puts fake `http`, `settings` and `store` globals in place, runs the bundle and calls `globalThis.extension`. A fake `http` that records the URLs it was asked for and fails the test on one it was not given catches a request that goes to the wrong place. Test the failures: a 429 with `Retry-After`, a bad id before any request, an item the filter drops.
2. **Recordings** (`tests/*.json`) are real HTTP exchanges plus the expected output, replayed offline by the tyba harness against the real bundle and the real sandbox. Record against the live source once: `tyba-harness record --grant=<host> extensions/<name> <call> <case> [args]`, then read the file and strip tokens, user names, server ids and addresses before you commit it. For a site behind a sign-in or a browser check, `--cookies='<host>:<name>=<value>; <name>=<value>'` (or `--cookies=@env:NAME`) and `--user-agent=` record with your own browser session; the harness saves a placeholder in place of each value of six characters or more. The harness cannot pass settings or random ids, so extensions that need a `server` or a device id are covered by node tests instead (their pages say so). The extension's version is part of a recorded User-Agent: after a version bump, the recordings are updated with it.
3. **`sh scripts/check.sh`** runs the typecheck, every node test, the bundle and the replay. CI runs the same.

Use trimmed real responses as fixtures, and say in the test's first lines where they came from and when. A hand-written fixture is allowed when there is no way to get a real one; say that too.

## Behave on someone else's server

- Send a descriptive `User-Agent` with a contact URL (`tyba-official-extensions/<version> (<id>; +<url>)`, or your own name in your own repo).
- Honour `429` and `503` and their `Retry-After`; spend one request per user action where you can; cache what the user would otherwise fetch twice.
- Ask for the fewest domains and the least data. Never put a secret in a URL you log or a message you throw.
- Check an id or a cursor before it goes into a URL (`/^[\w-]{1,64}$/`, a known prefix); an id comes from the host, which got it from you, but a pasted link or a restored backup can carry anything.
- Throw an `Error` with a message that names the extension and says what the user can do. The host shows it.

## API versions

The version of `:extension-api` the SDK mirrors is in the first line of `sdk/tyba.d.ts` (now 2.8.0). Within a major version changes only add; 2.0.0 is the one break so far. What each version brought, from the ones the extensions here rely on:

| API | Adds |
|---|---|
| 1.14.0 | `sources`, `parts`, timed comments, binary chat and HTTP, subtitle format |
| 1.17.0 / 1.18.0 | `resolveUrl` / `comments` |
| 1.24.0 – 1.25.0 | `series`, `section`, entries and sections |
| 1.26.0 | `comic`, `pages` |
| 1.27.0 – 1.30.0 | `externalIds`, languages, `nsfw` (removed in 2.0.0) and content rating, item stats and `unavailable`, `tags` and `tagged` |
| 1.31.0 | content `types` on the manifest, a source and a feed |
| 1.33.0 | settings `server`, `text`, `secret` |
| 1.34.0 | `book` |
| 1.35.0 | `audiobook`, `narrators`, `progress` |
| 1.36.0 / 1.37.0 / 1.38.0 | `resolveHandle` / `creators` / `thumbnailVariants` |
| 1.39.0 | `webview` |
| 1.40.0 | optional `audience` (replaced by 2.0.0) |
| 2.0.0 | `audience` required, `nsfw` removed, 1.x manifests refused; unrated series entries take the series' rating |
| 2.1.0 / 2.2.0 | translated titles: `originalTitle`, `textLanguages`, `keptLanguages`, `localizedText` / the same for a series; `releaseKind` for music |
| 2.3.0 | `webview.load` waits for a script's Promise and can capture response bodies |
| 2.4.0 | scrambled comic pages (`PageImage.descramble`), which need `minApi` 2.4.0 |
| 2.5.0 | `timeoutMillis` on one `http` request |
| 2.6.0 | the `playback` hint while `streams` runs |
| 2.7.0 | `webview.load`: `initScript`, `scriptError`, `responseHeaders` on captured responses, and a browser check reported as one |
| 2.8.0 | whole works: `kind: "work"`, with `year` and `genres` on `Detail` |

### Moving from 1.x

A 2.x app refuses an extension that targets 1.x. To move one: set `"minApi": "2.0.0"`, add an `audience` (`nsfw: true` becomes `adult`; otherwise `general`, or `mixed` when the source also hosts adult works), remove `nsfw` from the manifest and its sources, raise `version`, and update the User-Agent in your recordings to the new version. Nothing else changed in the calls.

## Before you open a pull request here

See [CONTRIBUTING.md](../CONTRIBUTING.md): the admission rule first, then a row in the README table, a page in `docs/extensions/` (what it serves, how it filters, why it belongs) and a line in [STATE.md](../STATE.md).
