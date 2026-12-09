---
id: 001.1
title: Standard Ebooks extension (open New Releases feed; search and full catalog with a Patrons Circle email)
wave: 001
depends_on: []
---

## Goal
Add `extensions/standard-ebooks`: books from Standard Ebooks (standardebooks.org). Without settings it shows the open "New Releases" Atom feed (the 15 newest). With an optional Patrons Circle email (a manifest `secret` setting), it also searches and browses the full catalog through the OPDS feed. Each book opens in tyba's reader as the EPUB linked from the feed.

## Scope
In scope:
- `feeds`, `feed`, `search`, `detail`, `book`, `resolveUrl` for `type: "book"` items.
- Feeds: `new` ("New releases", always) from `https://standardebooks.org/feeds/atom/new-releases` (no auth), and `all` ("All ebooks", listed only when the email is set) from the OPDS catalog.
- Search only with the email, through the OPDS search URL that Standard Ebooks itself publishes in its OpenSearch description (linked from the open feed): `https://standardebooks.org/feeds/opds/all?query={q}&per-page={n}&page={p}`.
- HTTP Basic auth for OPDS calls only: user = the email, blank password (`Basic base64(email + ":")`). The server answers 401 with `WWW-Authenticate: Basic realm="Enter your Patrons Circle email address and leave the password empty."` without it.
- English only: every item gets `language: "en"`; the manifest has `"languages": ["en"]`.

Out of scope:
- Scraping any HTML page (`/ebooks?query=` HTML search, book pages): forbidden by the README admission rule.
- **Following or building any standardebooks.org URL that does not come from a feed or from the OpenSearch template.** robots.txt has a `/honeypot` trap that bans IPs. Only these URLs are ever requested: the Atom feed, the OPDS `all` URL built from the OpenSearch template, and the EPUB `href`s exactly as the feeds give them.
- The Kepub, azw3, "Advanced epub" and XHTML enclosures.

## Files
- `extensions/standard-ebooks/manifest.json` (new)
- `extensions/standard-ebooks/src/index.ts` (new)
- `extensions/standard-ebooks/tests/standard-ebooks.test.mjs` (new)
- `extensions/standard-ebooks/tests/fixtures/new-releases.atom` (new, real response, trimmed)
- `extensions/standard-ebooks/tests/fixtures/opds-search.xml` (new, hand-written, see Steps)
- `extensions/standard-ebooks/tests/feed-new.json`, `tests/book.json` (new harness recordings)

- `extensions/standard-ebooks/NOTES.md` (new; wave 002 moves it into README.md, STATE.md and scripts/icon.mjs, then deletes it)

## Steps
0. **Shared files belong to wave 002.** Do not edit `README.md`, `STATE.md` or `scripts/icon.mjs`. Where a step below says to add an `ICONS` entry, a README section or a STATE line, write that text instead into `extensions/standard-ebooks/NOTES.md` under the headings `## Icon` (the ICONS entry line), `## README` (the full section, markdown) and `## STATE` (the line, plus any edit to an existing line). Leave the manifest without `icon`; wave 002 generates it.
1. **Read the model.** Read `extensions/gutenberg/` in full (manifest, `src/index.ts`, `tests/gutenberg.test.mjs`, `tests/book.json`), plus `sdk/tyba.d.ts` (`BookContent`, `settings.get`, `store`, `http`). Copy Gutenberg's shape:
   - `decode`, `attr`, `texts`, `links`, `parseFeed` regex Atom parsing;
   - a `get()` with status → message mapping;
   - cursor validation and id validation that throw before any request;
   - `// why:` comments (the repo's comment marker) and `// shortcut:` for known debts.
2. **Manifest.**
   ```json
   {
     "id": "standard-ebooks", "name": "Standard Ebooks", "version": "1.0.0", "minApi": "1.34.0",
     "domains": ["standardebooks.org"], "types": ["book"], "capabilities": ["search", "feed", "detail"],
     "languages": ["en"],
     "settings": [{ "key": "patronEmail", "type": "secret", "title": "Patrons Circle email",
       "hint": "Optional. The email of your Standard Ebooks Patrons Circle membership unlocks search and the full catalog. Leave empty for the New Releases feed only." }]
   }
   ```
   `secret` exists since API 1.33.0 (tyba ADR 0121); minApi 1.34.0 covers it. Add the icon in Step 9.
3. **Constants.**
   - `SITE = "https://standardebooks.org"`
   - `UA = \`tyba-official-extensions/${manifest.version} (standard-ebooks)\``
   - `NEW = SITE + "/feeds/atom/new-releases"`
   - `OPDS = SITE + "/feeds/opds/all"`
   - `PER_PAGE = 48`
4. **Parsing.** `parseFeed(xml)` → entries with these fields:
   - `id` from `<id>`: e.g. `https://standardebooks.org/ebooks/david-hume/an-enquiry-concerning-the-principles-of-morals`;
   - `title`;
   - `authors` (`<author><name>`): names are already "First Last", so do not reorder them;
   - `published`;
   - `summary` (`<summary type="text">`);
   - `content` (entity-escaped HTML: decode it once, then strip tags into paragraphs joined by "\n\n");
   - `categories` (`<category scheme term>`);
   - `thumbnail` (`<media:thumbnail url=...>`; in OPDS also accept `<link rel="http://opds-spec.org/image/thumbnail" href>`);
   - `links` (rel, href, type, title).

   Real Atom entry links, as served on 2026-11-30:
   - `rel="alternate"` (the book page; never fetched);
   - `rel="enclosure" type="application/epub+zip" title="Recommended compatible epub" href=".../downloads/<author>_<title>.epub?source=feed"`;
   - `title="Advanced epub"` (`..._advanced.epub`);
   - `type="application/kepub+zip"`, `azw3`, and `XHTML` (`.../text/single-page`).

   OPDS entries are expected to carry the same files as `rel="http://opds-spec.org/acquisition/open-access"`. Treat any link with `type="application/epub+zip"` as a candidate whatever its rel.
5. **Ids.**
   - The item id is the path after `/ebooks/`, e.g. `david-hume/an-enquiry-concerning-the-principles-of-morals`. Translated or illustrated works have more segments.
   - `checkId`: `/^[a-z0-9-]+(?:\/[a-z0-9-]+){1,4}$/`.
   - `idOf(entryId)` strips `https://standardebooks.org/ebooks/` and returns null if the rest fails `checkId`. Skip entries without a valid id.
6. **Items and detail.**
   - **`listing` item:** `{ id, type: "book", title, url: entry.id (the feed's own URL), thumbnail, creator: {id: name, name}, publishedAtMillis, language: "en" }`.
   - **`record(entry)` → `Detail`:**
     - `item` as above;
     - `description`: the decoded `content` paragraphs, else `summary`;
     - `category`: the first category whose scheme is `https://standardebooks.org/vocab/subjects`, else the first LCSH term;
     - `views: null`.
   - **`epubOf(entry)`:** the epub+zip link titled "Recommended compatible epub". Otherwise the first epub+zip link whose href has no `_advanced.` and no `.kepub.`. Use the href exactly as given.
7. **HTTP.**
   - `get(url, auth)`: send `user-agent` and `accept: application/atom+xml`. Add `authorization` only when `auth` is true, and only for URLs that start with `OPDS + "?"`.
   - Status mapping:
     - 401 → "Standard Ebooks did not accept the Patrons Circle email";
     - 404 → "Standard Ebooks: not found";
     - 429/503 → "Standard Ebooks is busy; try again later";
     - other non-200 → `Standard Ebooks: HTTP ${status}`.
   - Write a small `base64(s)` that UTF-8-encodes, then base64-encodes (QuickJS has no `btoa`; see `../tyba-extensions/extensions/bilibili/src/bytes.ts` for the same reason). Test it against Node's `Buffer`.
   - `email()` = `settings.get("patronEmail")` trimmed. Wrap the call in try/catch like MangaDex's `setting()` and return null when it is empty.
   - Never put the email in an error message.
8. **Calls.**
   - **`feeds()`:** `[{id:"new", title:"New releases"}]`, plus `{id:"all", title:"All ebooks"}` when `email()`.
   - **`feed(cursor, section)`:**
     - `"new"` (default): fetch `NEW`, return `listing` with `nextCursor: null`.
     - `"all"` without an email: throw "Standard Ebooks: the full catalog needs a Patrons Circle email".
     - `"all"` with an email: page `p` = cursor (validate `/^\d{1,4}$/`, else throw "bad page cursor"; null → 1). Fetch `${OPDS}?query=&per-page=48&page=${p}` with auth. `nextCursor = String(p + 1)` when the page had 48 entries, else null.
   - **`search(query, cursor)`:**
     - Without an email: throw "Searching Standard Ebooks needs a Patrons Circle email (extension settings)".
     - With one: fetch `${OPDS}?query=${encodeURIComponent(query.trim())}&per-page=48&page=${p}` with auth, using the same cursor rule as the `all` feed.
   - **`findEntry(id)`:**
     - fetch `NEW` and look for the entry whose id is `SITE + "/ebooks/" + id`;
     - if it is missing and an email is set, search OPDS with `query` = the last id segment with `-` replaced by spaces, `per-page=48`, `page=1`, and match by id;
     - if it is still missing, throw "Standard Ebooks: this book is not in the New Releases feed; a Patrons Circle email opens the rest of the catalog".
   - **`detail(id)`:** `record(await findEntry(checkId(id)))`.
   - **`book(id)`:** `{ epub: epubOf(entry), headers: { "user-agent": UA } }`, using the entry from `findEntry`. The download is open, so send no auth header. If the entry has no EPUB, throw.
   - **`resolveUrl(url)`:**
     - match `^https?://(?:www\.)?standardebooks\.org/ebooks/(.+)$`;
     - cut the path at the first `?` or `#`, and at the first segment in `downloads|text|images|dist`;
     - return `{kind:"item", id}` if what remains passes `checkId`, else null;
     - make no request.
9. **Icon.** Add `"standard-ebooks": { bg: [0x1d, 0x3a, 0x4a], fg: [0xff, 0xff, 0xff] }` to `ICONS` in `scripts/icon.mjs` and run `node scripts/icon.mjs`. It rewrites the icon in each manifest; check that `git diff extensions/gutenberg` stays empty.
10. **Fixtures and node tests** (`tests/standard-ebooks.test.mjs`).
    - Copy Gutenberg's test harness: esbuild IIFE plus ESM bundle, and `run(table)` stubbing `http`. Extend `run` to stub `globalThis.settings = { get: k => opts.settings?.[k] ?? null }`, `globalThis.store` (a Map-backed get/set) and `globalThis.readingLanguages`.
    - **Fixtures:**
      - `new-releases.atom`: fetch it once with `curl -A "tyba-official-extensions/1.0.0 (standard-ebooks)" https://standardebooks.org/feeds/atom/new-releases`; keep the feed head and 2 entries.
      - `opds-search.xml`: hand-written in the same entry shape, with OPDS acquisition links and `<dc:language>en</dc:language>`. Mark it `// shortcut: hand-written; no Patrons Circle account at hand; replace with a real response`.
    - **Cases:**
      1. The new feed lists items with the feed's own URL and thumbnail, an author creator, `language: "en"` and the right UA; no `authorization` header is sent.
      2. `feeds()` without and with an email.
      3. Search without an email throws and makes no request. Search with an email sends `authorization: Basic ` + base64("a@b.c:") to exactly the `OPDS?query=...&per-page=48&page=1` URL, and pages to `"2"`.
      4. A bad cursor throws before any request.
      5. 401 maps to the email message, and the message does not contain the email.
      6. `detail` from the new feed: description, category, date.
      7. `detail` of an id missing from the feed throws the patron message without an email, and falls back to OPDS with one.
      8. `book` returns the "Recommended compatible epub" href exactly as in the feed (`...epub?source=feed`).
      9. `resolveUrl` accepts book pages, `/downloads/...` and `/text/...` links; author-only pages and other hosts give null.
      10. `base64` matches `Buffer.from(s).toString("base64")` for ASCII and non-ASCII input.
      11. No requested URL ever leaves the allowed set. Assert every logged URL equals `NEW`, starts with `OPDS + "?"`, or is an epub href taken from a fixture.
11. **Harness recordings** (needs the network and the harness; not part of acceptance). Run `tyba-harness record --grant=standardebooks.org extensions/standard-ebooks feed-new feed - new` and `... book book <id of an entry in the current feed>`. Do not record patron calls: the harness keeps a derived Basic header as it is (ADR 0121), so the base64 email would leak. If the harness is missing or recording fails, skip the recordings and say so in the STATE line (`book` needs one feed request, so a hand-written case with no exchanges does not work).
12. **README section.** Under "## Extensions", add only `### Standard Ebooks (\`standard-ebooks\`)`, in the Gutenberg section's style:
    - What it shows: New Releases, plus search and All ebooks with a Patrons Circle email.
    - **Why it belongs here:**
      - Standard Ebooks' own feeds only, one request per user action.
      - The full catalog uses the login that Standard Ebooks itself offers feed readers: the Patrons Circle email in a `secret` setting, never sent to anything but `/feeds/opds`.
      - No HTML scraping; only links taken from the feeds are followed (the site has a honeypot for crawlers).
      - Standard Ebooks' work is CC0 and the texts are public domain in the USA.
13. **STATE.md.** Add the line `- Standard Ebooks (\`standard-ebooks\`): New Releases feed; search and full catalog with a Patrons Circle email (OPDS fixtures hand-written, no account to record them).` under "Working". Edit the "Not yet" line to `- Generic OPDS catalogs.`. Touch nothing else.

## Acceptance
```sh
npx tsc
node --test extensions/standard-ebooks/tests/*.test.mjs
node -e "const m=JSON.parse(require('fs').readFileSync('extensions/standard-ebooks/manifest.json','utf8'));if(m.id!=='standard-ebooks'||m.minApi!=='1.34.0'||!m.types.includes('book')||m.settings[0].type!=='secret')process.exit(1)"
sh scripts/build.sh
```

## Risks
- **The OPDS response shape and paging are unverified** (no Patrons Circle account): the `per-page`/`page` parameters with an empty `query`, the acquisition rels, and whether entries carry `media:thumbnail` or OPDS image links. The parser accepts both link styles, and the fixture is marked as a shortcut. The first patron to try it should confirm.
- **Honeypot**: any code path that builds a standardebooks.org URL other than the four listed patterns is a bug. Test 11 guards this.
- Without an email, `detail`/`book` only work for the 15 newest books. Library entries added earlier stop opening once they leave the feed. The error message says why.
- **Shared files:** README.md, STATE.md and scripts/icon.mjs are also touched by 001.2–001.4. Add only your own section, line or ICONS entry; when merging, keep both sides.
