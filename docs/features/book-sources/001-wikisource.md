---
id: 001.2
title: Wikisource extension (every language edition, EPUB from WS Export)
wave: 001
depends_on: []
---

## Goal
Add `extensions/wikisource`: transcribed texts from every Wikisource language edition. It queries the wiki of each of the user's reading languages, in the user's order. Each work opens as the EPUB that Wikimedia's WS Export tool builds.

## Scope
In scope:
- `search`, `detail`, `book`, `resolveUrl` for `type: "book"`.
- The manifest `languages` lists the Wikisource editions, following the MangaDex multi-language pattern in `../tyba-extensions/extensions/mangadex` (manifest `languages` plus the `readingLanguages` global).
- Item id `<wiki>:<title>`, e.g. `en:Alice's Adventures in Wonderland (1866)`.
- `book` = `https://ws-export.wmcloud.org/?lang=<wiki>&page=<title>&format=epub`. Checked 2026-11-30: it answers `200 application/epub+zip` directly, with no redirect.

Out of scope:
- Feeds: Wikisource has no cross-language "popular" or "new" listing. Browse stays empty, and the README says so.
- The multilingual `wikisource.org` (mul).
- Logging in, and PDF/MOBI formats.

## Files
- `extensions/wikisource/manifest.json`, `src/index.ts` (new)
- `extensions/wikisource/tests/wikisource.test.mjs`, `tests/fixtures/{search-en.json,search-en-end.json,parse-en.json,parse-fr.json}` (new, real responses trimmed)
- `extensions/wikisource/tests/{search.json,detail.json,book.json}` (new harness recordings)

- `extensions/wikisource/NOTES.md` (new; wave 002 moves it into README.md, STATE.md and scripts/icon.mjs, then deletes it)

## Steps
0. **Shared files belong to wave 002.** Do not edit `README.md`, `STATE.md` or `scripts/icon.mjs`. Where a step below says to add an `ICONS` entry, a README section or a STATE line, write that text instead into `extensions/wikisource/NOTES.md` under the headings `## Icon` (the ICONS entry line), `## README` (the full section, markdown) and `## STATE` (the line, plus any edit to an existing line). Leave the manifest without `icon`; wave 002 generates it.
1. **Read the model and the pattern.** Read `extensions/gutenberg/` (shape, `get()` error mapping, id and cursor checks, test harness) and `sdk/tyba.d.ts`. Read `readingKeys()` and `mangadexKey()` in `../tyba-extensions/extensions/mangadex/src/api.ts` (around lines 80-130); they show how to turn `readingLanguages` into source keys.
2. **Manifest.**
   ```json
   {
     "id": "wikisource", "name": "Wikisource", "version": "1.0.0", "minApi": "1.34.0",
     "domains": ["wikisource.org", "wmcloud.org", "wikimedia.org"],
     "types": ["book"], "capabilities": ["search", "detail"],
     "languages": [ ...WIKIS mapped to BCP 47... ]
   }
   ```
   - The domains are needed because the host follows redirects hop by hop against `domains` (tyba `sharedLogic/.../extension/Http.kt`, `AllowlistedHttp`): `Special:FilePath` redirects to `upload.wikimedia.org`, and the EPUB comes from `ws-export.wmcloud.org`.
   - `WIKIS`: the open Wikisource editions from the sitematrix (`https://meta.wikimedia.org/w/api.php?action=sitematrix&smtype=language&format=json&formatversion=2`, closed wikis dropped), as of 2026-11-30:
     `ar as az ban bcl be bg bn br bs ca cs cy da de el en eo es et eu fa fi fo fr gl gu he hi hr hu hy id is it ja jv ka kn ko la li lij lt mad min mk ml mr ms my nan nap nl no or pa pl pms pt ro ru sa sah sk sl sr su sv ta tcy te th tl tr uk ur vec vi wa yi zh`
   - In the manifest `languages`, write `no` as `nb`; every other code is already a valid BCP 47 tag.
3. **Constants and the language mapping.**
   - `UA = \`tyba-official-extensions/${manifest.version} (wikisource; +https://github.com/marcosfariasdevops/tyba-official-extensions)\``. Wikimedia's User-Agent policy asks for contact information, hence the repo URL after the Gutenberg pattern.
   - `wikiOf(tag)`: lowercase, `_` → `-`, take the primary subtag; map `nb`/`nn` → `no`. Return it if it is in `WIKIS`, else null.
   - `wikis()`: `readingLanguages` (guard `typeof readingLanguages === "undefined"` in try/catch, as MangaDex does) mapped through `wikiOf`, de-duplicated, in the user's order. When the result is empty, use `["en"]`.
   - `bcp47(wiki)`: `no` → `nb`, else unchanged.
4. **HTTP and rate limits.**
   - `api(wiki, params)` builds `https://${wiki}.wikisource.org/w/api.php?` + params + `&format=json&formatversion=2`, after checking that `wiki` is in `WIKIS`.
   - Backoff before each request: if `Number(store.get("backoffUntil")) > Date.now()`, throw "Wikisource asks to wait; try again in N s" without making a request.
   - Status mapping:
     - 429/503: read `retry-after` (seconds, or an HTTP date; default 60 s), `store.set("backoffUntil", String(until))`, then throw that message;
     - 404 → not found;
     - other non-200 → `Wikisource: HTTP n`.
   - A JSON `error` object → throw `Wikisource: ${error.info}`.
   - One request per call, never parallel (Wikimedia asks for low concurrency).
5. **Search.**
   - Request: `generator=search&gsrsearch=<q>&gsrnamespace=0&gsrlimit=20&gsroffset=<n>&prop=pageimages|pageprops&piprop=thumbnail&pithumbsize=320&ppprop=disambiguation`.
   - Parse `query.pages[]`, sorted by `index`:
     - drop pages that have `pageprops.disambiguation`;
     - map subpage titles to their root work (`title.split("/")[0]`) and de-duplicate within the page;
     - keep `thumbnail.source` only for pages that are their own root.
   - Item: `{ id: \`${wiki}:${root}\`, type:"book", title: root, url: pageUrl(wiki, root), thumbnail, language: bcp47(wiki), creator: null }`.
   - `pageUrl(wiki, title)` = `https://${wiki}.wikisource.org/wiki/` + `encodeURIComponent(title.replace(/ /g, "_"))`, with `%2F` turned back into `/` and `%3A` into `:`.
   - **Cursor** `"<wiki>:<offset>"`:
     - validate it with `/^([a-z-]{2,8}):(\d{1,5})$/` and check that the wiki is in `wikis()`;
     - null means the first wiki at offset 0;
     - next = `continue.gsroffset` on the same wiki; when there is no `continue`, the next wiki in `wikis()` at 0; else null.

     Pages thus run through the user's languages in order.
   - An empty `query` (no `query.pages`) on a wiki moves on to the next wiki in the same way, returning an empty page with that cursor.
6. **Detail.**
   - `parseId(id)`: split at the first `:` into wiki and title. The wiki must be in `WIKIS`; the title must be non-empty, at most 255 characters, and free of `[]{}|#<>` and control characters. Otherwise throw "bad id".
   - Request: `action=parse&page=<title>&prop=text|properties|displaytitle&section=0&redirects=1&disablelimitreport=1`.
   - Read the microformat that WS Export itself uses:
     - the inner text (tags stripped, decoded) of the first element with `id="ws-author"` or `class="ws-author"`. en uses `<span id="ws-author">Lewis Carroll</span>`; fr uses `<span class="ws-author"><a …>Victor Hugo</a></span>`;
     - `ws-year` the same way;
     - `ws-title` the same way, else `displaytitle` with tags stripped.
   - Thumbnail: `properties.page_image_free` (formatversion=2 returns `properties` as an object) → `https://${wiki}.wikisource.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=320`.
   - `Detail`:
     - `item`: `{ id, type:"book", title, url, thumbnail, creator: author ? {id: author, name: author} : null, publishedAtMillis: year ? Date.UTC(year,0,1) : null, language: bcp47(wiki) }`;
     - `description: null`;
     - `category: null`.
   - The redirect target title (`parse.title`) is what the URL uses.
7. **`book(id)`.** `{ epub: \`https://ws-export.wmcloud.org/?lang=${wiki}&page=${encodeURIComponent(title)}&format=epub\`, headers: {"user-agent": UA} }`, with no request (like Gutenberg).
8. **`resolveUrl(url)`.** Accept:
   - `https?://<wiki>(.m)?.wikisource.org/wiki/<Title>`;
   - `https?://<wiki>(.m)?.wikisource.org/w/index.php?title=<Title>`.

   Decode `%xx`, turn `_` into a space, and drop the `#fragment`. Keep subpages exactly as given (WS Export exports them). The wiki must be in `WIKIS`, and the title must not start with a namespace prefix: reject `Special:`, `Author:`, `Auteur:`, `Index:`, `Page:`, `Category:`, `Wikisource:`, `Help:`, `File:`, `Portal:`, i.e. any `Xxx:` prefix whose `Xxx` contains no space. Return `{kind:"item", id: \`${wiki}:${title}\`}` or null, without a request.
9. **Icon.** Add `wikisource: { bg: [0x33, 0x66, 0x99], fg: [0xff, 0xff, 0xff] }` to `ICONS` in `scripts/icon.mjs` and run `node scripts/icon.mjs`. Check that the gutenberg manifest is unchanged.
10. **Fixtures and node tests.**
    - **Fixtures:** fetch with the extension's UA, about four requests, keeping 3-5 pages per search fixture.
      - `search-en.json`: `gsrsearch=alice wonderland` on en, offset 0, which has a `continue`.
      - `search-en-end.json`: the same query at a high offset, with no `continue`.
      - `parse-en.json`: `Alice's Adventures in Wonderland (1866)` on en. Trim `parse.text` to the `ws-data` div plus some text.
      - `parse-fr.json`: `Les Misérables` on fr. Trim `text` to the header span block; the raw response is about 540 KB.
    - In `run()`, stub `http`, `store` (a Map), `readingLanguages` (configurable) and `settings`.
    - **Cases:**
      1. With `readingLanguages = ["pt-BR", "en"]`, search asks `pt.wikisource.org` first; with `["xx"]` or undefined it asks `en`.
      2. Subpages fold into their root, and disambiguation pages are dropped.
      3. Cursors: on the same wiki via `gsroffset`; on to the next wiki when one runs out; null at the end; a bad or foreign-wiki cursor throws before any request.
      4. `detail` reads the en id-microformat and the fr class-microformat (author, year, thumbnail via `Special:FilePath`).
      5. A bad id throws before any request.
      6. `book` builds the WS Export URL with the title encoded (apostrophe, parentheses, `/`) and makes no request.
      7. A 429 with `retry-after: 120` sets `backoffUntil`, and the next call throws with no request.
      8. `resolveUrl`: desktop, mobile, `index.php?title=`, and a subpage resolve; `Author:` / `Special:` pages and other hosts give null.
      9. Every request carries the UA, including the contact URL.
11. **Harness recordings** (network needed; not part of acceptance). With `--grant=wikisource.org --grant=wikimedia.org` (or as the harness requires), record `search` (one page, query "alice wonderland"), `detail` (`en:Alice's Adventures in Wonderland (1866)`) and `book` (the same id; no exchanges). The harness probably does not set `readingLanguages`, so the recordings exercise the `en` fallback. Say so in the test case name.
12. **README section.** Add only `### Wikisource (\`wikisource\`)`:
    - Search across the user's reading languages (any of the ~80 editions), work details, EPUBs built by WS Export; no Browse feeds.
    - **Why it belongs here:**
      - Wikimedia's own Action API and WS Export tool.
      - An identifying User-Agent with contact, one request at a time, and `Retry-After` honoured.
      - The texts are public domain or freely licensed (CC BY-SA); each edition states the licence on the work's page.
13. **STATE.md.** Add one "Working" line: `- Wikisource (\`wikisource\`): search across the user's reading languages, details, EPUBs from WS Export; no feeds.`

## Acceptance
```sh
npx tsc
node --test extensions/wikisource/tests/*.test.mjs
node -e "const m=JSON.parse(require('fs').readFileSync('extensions/wikisource/manifest.json','utf8'));if(m.id!=='wikisource'||m.minApi!=='1.34.0'||!m.types.includes('book')||!m.languages.includes('en')||!m.domains.includes('wmcloud.org'))process.exit(1)"
sh scripts/build.sh
```

## Risks
- WS Export builds the EPUB on request; large works can take tens of seconds, and the host's download timeout may cut it off. Note it in STATE if seen in the app.
- `action=parse&section=0` can return up to about 0.5 MB for works kept on one page (fr *Les Misérables*). Acceptable for one detail view, but not for listings, so listings never parse.
- The microformat (`ws-author`, `ws-year`) is a WS Export convention that not every wiki fills; `creator` and date are then null.
- Search hits on en "Versions" pages (lists of editions) are not marked as disambiguation, so their EPUB is a list of links.
- The UA has a contact URL, which differs from Gutenberg's pattern. Wikimedia policy needs it; confirm the URL with the maintainer.
- **Shared files:** README.md, STATE.md and scripts/icon.mjs are also touched by 001.1, 001.3 and 001.4. Add only your own section, line or entry; when merging, keep both sides.
