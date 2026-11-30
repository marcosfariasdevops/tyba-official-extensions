---
id: 001.4
title: Open Library extension (public editions only, EPUB from archive.org)
wave: 001
depends_on: []
---

## Goal
Add `extensions/open-library`: Open Library's catalogue, limited to editions with `ebook_access` "public". Each book opens as the EPUB of the edition's Internet Archive scan (`ocaid`). It filters by the user's reading languages. Overlap with `internet-archive` is accepted.

## Scope
In scope:
- `feeds` (Popular), `feed`, `search`, `detail`, `book`, `resolveUrl` for `type: "book"`.
- The item is the public **edition** (`OL…M`), because the edition carries `ocaid`.

Out of scope:
- Borrowable or printdisabled editions; logins; reading logs.
- Editions whose scan has no EPUB: `book` says so.

## Files
- `extensions/open-library/manifest.json`, `src/index.ts` (new)
- `extensions/open-library/tests/open-library.test.mjs`, `tests/fixtures/{search.json,edition.json,edition-search.json,ia-metadata.json,ia-metadata-noepub.json}` (new; real responses, trimmed)
- `extensions/open-library/tests/{search.json,detail.json,book.json}` (new harness recordings)

- `extensions/open-library/NOTES.md` (new; wave 002 moves it into README.md, STATE.md and scripts/icon.mjs, then deletes it)

## Steps
0. **Shared files belong to wave 002.** Do not edit `README.md`, `STATE.md` or `scripts/icon.mjs`. Where a step below says to add an `ICONS` entry, a README section or a STATE line, write that text instead into `extensions/open-library/NOTES.md` under the headings `## Icon` (the ICONS entry line), `## README` (the full section, markdown) and `## STATE` (the line, plus any edit to an existing line). Leave the manifest without `icon`; wave 002 generates it.
1. **Read the model.** Read `extensions/gutenberg/` and `sdk/tyba.d.ts`.
2. **Manifest.**
   ```json
   {
     "id": "open-library", "name": "Open Library", "version": "1.0.0", "minApi": "1.34.0",
     "domains": ["openlibrary.org", "archive.org"], "types": ["book"], "capabilities": ["search", "feed", "detail"]
   }
   ```
   `covers.openlibrary.org` redirects to archive.org storage, and EPUB downloads come from archive.org.
3. **Constants.**
   - `OL = "https://openlibrary.org"`
   - `IA = "https://archive.org"`
   - `UA = \`tyba-official-extensions/${manifest.version} (open-library)\``
   - `LIMIT = 20`
   - `FIELDS = "key,title,author_name,cover_i,first_publish_year,language,ebook_access,editions,editions.key,editions.title,editions.language,editions.ebook_access,editions.cover_i"`
4. **The public filter. Verified 2026-11-30: the `ebook_access=public` URL parameter is ignored by search.json; the filter only works inside `q`.**
   - `searchUrl(q, page, sort)` = `${OL}/search.json?q=${enc((q ? q + " " : "") + "ebook_access:public")}&fields=${FIELDS}&limit=20&page=${page}` + one `&language=<marc>` per reading language (repeated parameters are ORed; verified) + (sort ? `&sort=${sort}` : "").
   - The `editions` sub-result then holds the best matching public edition in that language. Verified: with `language=fre`, `editions.docs[0]` was the French public edition `OL62713666M`.
   - Languages: the same BCP 47 → MARC table as the internet-archive plan (`en eng, fr fre, de ger, es spa, pt por, it ita, nl dut, la lat, ru rus, zh chi, ja jpn, ko kor, ar ara, el gre, pl pol, sv swe, da dan, nb/nn/no nor, fi fin, cs cze, hu hun, tr tur, he heb, hi hin, ca cat, ro rum, uk ukr`), kept in this extension's own `src/index.ts` (extensions share no code). Unknown tags are skipped; with none known, there is no language parameter. Guard `readingLanguages` like MangaDex's `readingKeys`.
5. **Listing.**
   - For each doc, take `e = doc.editions?.docs?.[0]`, and skip the doc unless `e?.ebook_access === "public"` and `e.key` matches `/^\/books\/(OL\d{1,10}M)$/`.
   - Item:
     - `{ id: "OL…M", type:"book", title: e.title ?? doc.title, url: \`${OL}/books/${id}\` }`;
     - `thumbnail`: `https://covers.openlibrary.org/b/id/${e.cover_i ?? doc.cover_i}-M.jpg`, or null;
     - `creator`: `author_name[0]`;
     - `publishedAtMillis`: `Date.UTC(first_publish_year, 0, 1)`;
     - `language`: the reverse map of `e.language?.[0]`.
   - Cursor = the next page number as a string. Validate with `/^\d{1,4}$/`, else throw "bad page cursor" before any request. `nextCursor = page * 20 < numFound ? String(page + 1) : null`.
   - `feeds()`: `[{id:"popular", title:"Popular"}]`, which is `q` = `ebook_access:public` alone with `sort=readinglog`. Verified: the first results were Pride and Prejudice, The Art of War and Animal Farm.
   - `search`: an empty or trimmed-empty query → throw.
6. **HTTP.**
   - `get(url)`: before each request, check `store.get("backoffUntil")` (Open Library and archive.org share IA's bot rules) and throw without a request.
   - Status mapping:
     - 429/503: parse `retry-after`, store the backoff, then throw "Open Library asks to wait; try again in N s";
     - 404 → "Open Library: not found";
     - other non-200 → `Open Library: HTTP n`.
   - Send `user-agent` and `accept: application/json`.
7. **Detail.**
   - `checkId`: `/^OL\d{1,10}M$/`.
   - Two requests in sequence (low concurrency):
     - `${OL}/books/${id}.json`, which gives `title`, `subtitle`, `publish_date`, `covers[]`, `languages[].key` (`/languages/eng`), `description` (a string or `{value}`), `ocaid` and `works[0].key`;
     - `${OL}/search.json?q=${enc("edition_key:" + id)}&fields=key,author_name,subject,editions,editions.key,editions.ebook_access&limit=1`, which gives the author and the first subject, and **confirms `editions.docs[0].ebook_access === "public"`**.
   - If it is not public or has no `ocaid` → throw "Open Library: this edition has no public scan".
   - `Detail`:
     - `item`: title (+ ": " + subtitle when present), URL, cover `covers[0]`, creator, `publishedAtMillis` from the 4-digit year in `publish_date`, language;
     - `description`;
     - `category`: `subject[0]`.
8. **Book.**
   - `${OL}/books/${id}.json` gives `ocaid`; check it with `/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/`.
   - Then `${IA}/metadata/${ocaid}`. Refuse with "Open Library: the scan of this edition is restricted" when `metadata["access-restricted-item"] === "true"`.
   - Pick the EPUB: files with `format === "EPUB"` and `private !== "true"`, preferring `${ocaid}.epub`. If there is none, throw "Open Library: the scan of this edition has no EPUB". Verified: the public scan `aliceinwonderla00carrgoog` has only DjVu, GIF and PDF.
   - Return `{ epub: \`${IA}/download/${ocaid}/${encoded file name}\`, headers: {"user-agent": UA} }`.
9. **`resolveUrl`.**
   - `^https?://(?:www\.)?openlibrary\.org/books/(OL\d{1,10}M)` → `{kind:"item", id}`, without a request.
   - `^https?://(?:www\.)?openlibrary\.org/works/(OL\d{1,10}W)`: one search request, `q=${enc("key:/works/" + W + " ebook_access:public")}` with the language parameters and `fields=editions,editions.key,editions.ebook_access`. The first public edition gives the item. Return null when there is none, so the host reports the link as not this source's.
   - Other links → null. archive.org links belong to the internet-archive extension.
10. **Icon.** Add `"open-library": { bg: [0x1f, 0x4e, 0x79], fg: [0xff, 0xff, 0xff] }` to `ICONS` and run `node scripts/icon.mjs`. Check that the gutenberg manifest is unchanged.
11. **Fixtures and node tests.**
    - **Fixtures**, fetched with the extension's UA (about five requests, then trimmed):
      - `search.json`: `q=frankenstein ebook_access:public`, `language=fre`, `FIELDS`, `limit=3`. Add one doc by hand whose edition is `"borrowable"` (it must be dropped).
      - `edition.json`: `/books/OL62713666M.json`.
      - `edition-search.json`: `q=edition_key:OL62713666M`.
      - `ia-metadata.json`: the `/metadata/<ocaid>` of that edition. If that scan has no EPUB, use edition `OL20443697M`'s pair for the no-EPUB case, and find a public edition whose ocaid has `<ocaid>.epub`, e.g. via the IA item `frankensteinorm00shelgoog` (its OL edition comes from the item's `openlibrary_edition` metadata).
      - `ia-metadata-noepub.json`: `/metadata/aliceinwonderla00carrgoog`, trimmed.
    - In `run()`, stub `http`, `store`, `readingLanguages` and `settings`.
    - **Cases:**
      1. Search URL: `ebook_access:public` inside `q` (never as a parameter); `language=fre&language=ger` for `["fr-CA", "de"]`; no language parameter for undefined or unknown tags.
      2. Items are editions (`OL…M`) with covers, creator, year and language; the borrowable doc is dropped.
      3. Paging `"2"` at the right `numFound`, null at the end; a bad cursor throws before any request.
      4. The Popular feed URL has `sort=readinglog`.
      5. `detail` merges the edition and the edition-search, and refuses a non-public edition.
      6. `book` returns the archive.org download URL; the no-EPUB and restricted cases throw.
      7. A 429 stores the backoff, and the next call makes no request.
      8. `resolveUrl`: `/books/OL…M[/slug]` without a request; `/works/OL…W` with one search; other hosts give null.
      9. Every request carries the UA.
12. **Harness recordings** (network needed; not part of acceptance). With `--grant=openlibrary.org --grant=archive.org`, record `search` ("frankenstein"), `detail` and `book` for an edition whose scan has an EPUB.
13. **README section.** Add only `### Open Library (\`open-library\`)`:
    - Search and a Popular feed of public editions, details, EPUBs of their Internet Archive scans; filtered to the user's reading languages.
    - **How it filters:** only editions that Open Library marks `ebook_access: public` (free to read without borrowing); lending and print-disabled scans never show. Public means the Internet Archive offers the scan openly, which for some scans rests on the law of the country where it was made; check the law where you are.
    - **Why it belongs here:** Open Library's own search and books APIs, and archive.org's metadata API and downloads, with a descriptive User-Agent, `Retry-After` honoured, and one or two requests per user action.
14. **STATE.md.** Add one "Working" line: `- Open Library (\`open-library\`): public editions only, search, Popular feed, details, EPUBs from archive.org; some public scans have no EPUB.`

## Acceptance
```sh
npx tsc
node --test extensions/open-library/tests/*.test.mjs
node -e "const m=JSON.parse(require('fs').readFileSync('extensions/open-library/manifest.json','utf8'));if(m.id!=='open-library'||m.minApi!=='1.34.0'||!m.types.includes('book')||!['openlibrary.org','archive.org'].every(d=>m.domains.includes(d)))process.exit(1)"
sh scripts/build.sh
```

## Risks
- **"Public" on Open Library is not always US public domain.** The Popular feed's third result, *Animal Farm* (`animalfarm00orwe_0`, a 1946 scan in the `toronto`/University of Alberta collections), is public on IA but under copyright in the USA. The plan follows decision 5 (`ebook_access=public`) and says so in the README. Applying the internet-archive extension's stricter `isOpen` predicate in `book` instead is a policy call for the maintainer.
- Some public editions' scans (old Google scans such as `aliceinwonderla00carrgoog`) have no EPUB. Listings cannot tell, so the item appears and `book` fails with a clear message. Checking each listing against IA would cost an extra request per page.
- search.json is slow (about 3 s Solr time observed).
- **Shared files:** README.md, STATE.md and scripts/icon.mjs are also touched by 001.1–001.3. Add only your own part; when merging, keep both sides.
