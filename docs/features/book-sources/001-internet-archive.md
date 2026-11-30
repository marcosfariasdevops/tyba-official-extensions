---
id: 001.3
title: Internet Archive extension (public-domain and openly licensed texts with an EPUB)
wave: 001
depends_on: []
---

## Goal
Add `extensions/internet-archive`: books from the Internet Archive. It covers `mediatype:texts` items that are public domain or openly licensed, have an EPUB file, and are not lending items. The extension uses IA's scrape (search) API and its metadata API, filters by the user's reading languages, and opens each book as its EPUB from archive.org.

## Scope
In scope:
- `feeds` (Popular, Recently added), `feed`, `search`, `detail`, `book`, `resolveUrl`, for `type: "book"`.
- A descriptive User-Agent; honour 429/`Retry-After` (https://archive.org/developers/bots.html).

Out of scope:
- Audio, video and other mediatypes.
- Lending items (`access-restricted-item:true`, the `inlibrary`/`printdisabled`/`lendinglibrary` collections), and items with no EPUB.
- PDF/DjVu reading; logging in.

## Files
- `extensions/internet-archive/manifest.json`, `src/index.ts` (new)
- `extensions/internet-archive/tests/internet-archive.test.mjs`, `tests/fixtures/{scrape.json,metadata-open.json,metadata-lending.json,metadata-noepub.json}` (new; real responses, trimmed)
- `extensions/internet-archive/tests/{search.json,detail.json,book.json}` (new harness recordings)

- `extensions/internet-archive/NOTES.md` (new; wave 002 moves it into README.md, STATE.md and scripts/icon.mjs, then deletes it)

## Steps
0. **Shared files belong to wave 002.** Do not edit `README.md`, `STATE.md` or `scripts/icon.mjs`. Where a step below says to add an `ICONS` entry, a README section or a STATE line, write that text instead into `extensions/internet-archive/NOTES.md` under the headings `## Icon` (the ICONS entry line), `## README` (the full section, markdown) and `## STATE` (the line, plus any edit to an existing line). Leave the manifest without `icon`; wave 002 generates it.
1. **Read the model.** Read `extensions/gutenberg/` (shape, `get()`, id and cursor checks, tests) and `sdk/tyba.d.ts`.
2. **Manifest.**
   ```json
   {
     "id": "internet-archive", "name": "Internet Archive", "version": "1.0.0", "minApi": "1.34.0",
     "domains": ["archive.org"], "types": ["book"], "capabilities": ["search", "feed", "detail"]
   }
   ```
   `/download/` redirects to `dnNNN.ca.archive.org` / `iaNNN.us.archive.org`, which `archive.org` covers. Leave out `languages` (the source is multilingual and has no fixed list).
3. **Constants.**
   - `SITE = "https://archive.org"`
   - `SCRAPE = SITE + "/services/search/v1/scrape"`
   - `UA = \`tyba-official-extensions/${manifest.version} (internet-archive)\``
   - `FIELDS = "identifier,title,creator,date,language,licenseurl,possible-copyright-status,collection"`
   - `count = 100` (the scrape API refuses `count < 100`: "min count=100", checked 2026-11-30).
4. **The open-book filter**, server side (the query) plus client side (the predicate), because uploaders set `licenseurl` themselves. `licenseurl` wildcards with `/` do not work in the query (checked), so match the licence precisely in code.

   Base query `OPEN`:
   ```
   mediatype:texts AND format:EPUB AND NOT access-restricted-item:true AND NOT collection:(inlibrary OR printdisabled OR lendinglibrary) AND (possible-copyright-status:NOT_IN_COPYRIGHT OR collection:americana OR licenseurl:*publicdomain* OR licenseurl:*creativecommons*)
   ```
   - `LICENCE_OK = /creativecommons\.org\/(publicdomain\/(zero|mark)\/|licenses\/(by|by-sa)\/)/i`. This leaves out the NC and ND licences, which are not "openly licensed".
   - `isOpen(meta)`, over the scrape doc or the metadata object, where every field may be a string or an array, so normalise:
     ```
     mediatype is "texts" (metadata only)
     && access-restricted-item !== "true"
     && no lending collection
     && (possible-copyright-status === "NOT_IN_COPYRIGHT" || collections include "americana" || LICENCE_OK.test(licenseurl))
     ```
   - Listings drop docs that fail `isOpen`, so a page can hold fewer than 100 items.
5. **Languages.** `LANGS: Record<string, [string, string]>` maps BCP 47 primary subtags to `[MARC code, English name]`:
   `en eng English; fr fre French; de ger German; es spa Spanish; pt por Portuguese; it ita Italian; nl dut Dutch; la lat Latin; ru rus Russian; zh chi Chinese; ja jpn Japanese; ko kor Korean; ar ara Arabic; el gre Greek; pl pol Polish; sv swe Swedish; da dan Danish; nb/nn/no nor Norwegian; fi fin Finnish; cs cze Czech; hu hun Hungarian; tr tur Turkish; he heb Hebrew; hi hin Hindi; ca cat Catalan; ro rum Romanian; uk ukr Ukrainian`.
   - `langClause()`: `readingLanguages` (guarded like MangaDex `readingKeys`) mapped through `LANGS`, unknown tags skipped. With none known, return `""` (no filter); else ` AND language:(eng OR English OR fre OR French …)`.
   - `bcp47Of(value)`: the reverse lookup, case-insensitive on the code or the name; null when unknown.
6. **HTTP.**
   - `get(url)`: before each request, check `store.get("backoffUntil")` and throw "Internet Archive asks to wait; try again in N s" without a request.
   - Status mapping:
     - 429/503: parse `retry-after` (seconds or an HTTP date; default 60), store `backoffUntil`, then throw;
     - 404 → "Internet Archive: not found";
     - other non-200 → `Internet Archive: HTTP n`.
   - Parse the JSON; a scrape body with `error` → throw `Internet Archive: ${error}`.
   - Send `user-agent` and `accept: application/json`.
7. **Listing.**
   - `scrapeUrl(q, sort, cursor)` = `${SCRAPE}?q=${enc(OPEN + langClause() + (q ? " AND (" + q + ")" : ""))}&fields=${FIELDS}&count=100` + (sort ? `&sorts=${enc(sort)}` : "") + (cursor ? `&cursor=${enc(cursor)}` : "").
   - `sanitize(query)`: strip `()[]{}:^~*?\/!"`, collapse whitespace, cap at 200 characters; an empty result → throw "empty search".
   - The response is `{items, count, total, cursor?}`. `nextCursor = body.cursor ?? null`.
   - Cursor validation: `/^[A-Za-z0-9+/=_-]{8,1024}$/`, else throw "bad page cursor" before any request. The search query and the feed section come back as call arguments, so the cursor holds only IA's token.
   - Item:
     - `{ id: identifier, type:"book", title, url: \`${SITE}/details/${id}\`, thumbnail: \`${SITE}/services/img/${id}\` }`;
     - `creator`: the first creator, prettified like Gutenberg's `prettyName` ("Carroll, Lewis, 1832-1898" → strip a trailing `, dddd-dddd` date, then "Lewis Carroll");
     - `publishedAtMillis`: from the first 4 digits of `date`;
     - `language`: `bcp47Of(first language)`.
   - `feeds()`: `[{id:"popular", title:"Popular"}, {id:"recent", title:"Recently added"}]`. Sorts: `downloads desc` and `publicdate desc`. Search uses no sort.
8. **Detail and book.**
   - `checkId`: `/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/`.
   - `item(id)` = GET `${SITE}/metadata/${id}`. An empty object `{}` means not found.
   - `epubFile(files, id)`:
     - files with `format === "EPUB"` and `private !== "true"`;
     - prefer `name === id + ".epub"` (IA's derivative name: e.g. `aliceinwonderlan00carriala.epub`, `bub_gb_FoUyAQAAMAAJ.epub`);
     - else the first.
   - If `!isOpen(metadata)` → throw "Internet Archive: this item is not an open book (lending, restricted or not public domain)". If there is no EPUB → throw "Internet Archive: this item has no EPUB".
   - `detail`:
     - `item`, as above, from the metadata;
     - `description`: `description` (string or array; join with "\n\n", strip tags, decode entities), else null;
     - `category`: the first `subject`;
     - `views: null`.
   - `book`: `{ epub: \`${SITE}/download/${id}/${file.split("/").map(encodeURIComponent).join("/")}\`, headers: {"user-agent": UA} }`, after one metadata request.
9. **`resolveUrl`.** Match `^https?://(?:www\.)?archive\.org/(?:details|download|stream|embed)/([^/?#]+)` and return `{kind:"item", id}` when it passes `checkId`, else null; no request. Openness is checked later, by `detail`.
10. **Icon.** Add `"internet-archive": { bg: [0x22, 0x22, 0x22], fg: [0xff, 0xd7, 0x00] }` to `ICONS` and run `node scripts/icon.mjs`. Check that the gutenberg manifest is unchanged.
11. **Fixtures and node tests.**
    - **Fixtures**, fetched with the extension's UA (about four requests, then trimmed):
      - `scrape.json`: the scrape for `alice wonderland` with `OPEN` + the English clause. Keep 4 items, add one by hand with `licenseurl` `.../licenses/by-nc-nd/4.0/` and no americana collection (it must be dropped), and keep `cursor`.
      - `metadata-open.json`: `/metadata/aliceinwonderlan00carriala`. americana, NOT_IN_COPYRIGHT, has the `.epub` derivative; trim `files` to about 5 entries.
      - `metadata-noepub.json`: `/metadata/aliceinwonderla00carrgoog`. Open, but only `.djvu`/`.gif`/`.pdf`, no EPUB.
      - `metadata-lending.json`: `/metadata/frankensteinormo0000shel_g7b4`, an Open Library lending scan. If it does not show `access-restricted-item: "true"`, pick any item from `collection:inlibrary`.
    - In `run()`, stub `http` (record headers), `store`, `readingLanguages` and `settings`.
    - **Cases:**
      1. Search builds exactly the expected scrape URL (OPEN, `language:(eng OR English)` for `["en-US"]`, `count=100`, no sort). With `readingLanguages` undefined or unknown, there is no language clause.
      2. The NC/ND item is dropped; creators are prettified; thumbnail and URL are right; `nextCursor` is the body's cursor.
      3. A bad cursor or an empty query throws before any request.
      4. The feeds use `downloads desc` and `publicdate desc`.
      5. `detail` of the open item: description, category, date, language `en`.
      6. `detail`/`book` of the lending item and of the no-EPUB item throw their messages.
      7. `book` returns `https://archive.org/download/aliceinwonderlan00carriala/aliceinwonderlan00carriala.epub` with the UA.
      8. A 429 with `retry-after: 30` stores the backoff, and the next call throws with no request.
      9. `resolveUrl` handles details, download, stream and embed links; other hosts and bad ids give null.
      10. Every request carries the UA.
12. **Harness recordings** (network needed; not part of acceptance). With `--grant=archive.org`, record `search` ("alice wonderland", one page; trim the saved response if the harness allows, else accept the size), `detail` and `book` for `aliceinwonderlan00carriala`.
13. **README section.** Add only `### Internet Archive (\`internet-archive\`)`:
    - Search, Popular and Recently added feeds, details, EPUBs from archive.org; filtered to the user's reading languages.
    - **How it filters** (required by the README rule for mixed-licence sources):
      - texts with an EPUB that are not lending or restricted items;
      - and either marked not in copyright by IA's scanning centres (`possible-copyright-status`), in the American Libraries (`americana`) collection, or under CC0, the Public Domain Mark, CC BY or CC BY-SA.
    - **Why it belongs here:** IA's own search and metadata APIs, a descriptive User-Agent, `Retry-After` honoured, and one request per user action.
14. **STATE.md.** Add one "Working" line: `- Internet Archive (\`internet-archive\`): open texts with an EPUB (filter in README), search, Popular/Recent feeds, reading-language filter.`

## Acceptance
```sh
npx tsc
node --test extensions/internet-archive/tests/*.test.mjs
node -e "const m=JSON.parse(require('fs').readFileSync('extensions/internet-archive/manifest.json','utf8'));if(m.id!=='internet-archive'||m.minApi!=='1.34.0'||!m.types.includes('book')||!m.domains.includes('archive.org'))process.exit(1)"
sh scripts/build.sh
```

## Risks
- **Uploader-declared licences are not reliable.** A public-domain mark on a 2009 novel ("What Alice Forgot") passes a licence-only filter. The CC branch of `isOpen` still trusts `licenseurl`. Narrowing it to scanning-centre items only (dropping the licence branch) is a policy call for the maintainer (see the report).
- Items PD only outside the USA (e.g. `toronto` collection scans without a copyright status) are excluded unless they carry a licence; this is deliberately conservative.
- The `language` field is free text (`eng`, `English`, `Eng`); the clause covers the code and the name, but not every variant.
- Scrape pages are 100 docs, so some responses are large. Not verified: whether `sorts=publicdate desc` works with the cursor (`downloads desc` does).
- The host follows the `/download` redirect hop by hop, and each hop must be under `archive.org`. Verified: `dn790000.ca.archive.org`.
- **Shared files:** README.md, STATE.md and scripts/icon.mjs are also touched by 001.1, 001.2 and 001.4. Add only your own part; when merging, keep both sides.
