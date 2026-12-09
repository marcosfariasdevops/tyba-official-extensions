# Grill: book-sources (#10)

Four book extensions on top of the Project Gutenberg branch (feat/8, SDK 1.34.0 `book` type).

## Decisions (asked and answered on 2026-11-30)

1. **Base branch**: the batch branch `feat/10-book-sources` starts from `feat/8-gutenberg-extension` (dev is still at the initial commit; the scaffold and the 1.34.0 SDK live there). The MR needs #8 merged first.
2. **Standard Ebooks**: the open "New Releases" Atom feed (https://standardebooks.org/feeds/atom/new-releases, 15 newest) always. With an optional Patrons Circle email (a manifest `secret` setting, API 1.33.0, ADR 0121 in tyba), search and the full catalog through the OPDS feed (https://standardebooks.org/feeds/opds, HTTP Basic: email as user, blank password; 401 without it). The user said: login only because the extension API already has it (it does: `secret` since 1.33.0). Scraping the HTML search is not allowed (README admission rule). EPUBs: the feed's own enclosure links (`...downloads/<file>.epub?source=feed`, "Recommended compatible epub"). Note robots.txt has a /honeypot trap; never follow links not taken from the feeds.
3. **Internet Archive**: books only. `mediatype:texts` items that are public domain or openly licensed, have an EPUB derivative, and are not lending items (`access-restricted-item:true` excluded). Use the advancedsearch/scrape API and the metadata API; descriptive User-Agent, honour 429/Retry-After (https://archive.org/developers/bots.html). Audio and video are out of scope (separate extensions later).
4. **Wikisource**: every language edition, like the manga/comic extensions (MangaDex in ../tyba-extensions uses manifest `languages` plus the `readingLanguages` global). Manifest `languages` lists the Wikisource editions; calls query the wiki of each of the user's reading languages, in the user's order. Item id `<lang>:<title>`. The book is the EPUB from Wikimedia's WS Export tool (https://ws-export.wmcloud.org/?lang=<lang>&page=<title>&format=epub). `resolveUrl` for `<lang>.wikisource.org/wiki/...` links. Wikimedia API rules: identifying User-Agent, low concurrency.
5. **Open Library**: only `ebook_access=public` editions; EPUB from archive.org (the edition's `ocaid` / work's `ia` ids); both domains in the manifest. Overlap with Internet Archive accepted.
6. **Languages**: Internet Archive and Open Library also filter by `readingLanguages` (when defined). Standard Ebooks is English only.
7. **Tests**: node tests with fixtures taken from real responses (like gutenberg.test.mjs), plus harness recordings (tests/*.json) of a few calls (search, detail, book) against the public sites, with few requests and the extension's User-Agent. Strip tokens/emails from recordings.
8. **Delivery**: one umbrella issue (#10), four extensions built in parallel worktrees, merged into the batch branch, one MR into dev. The Brazilian sources survey goes in as `docs/research/brazilian-sources.md`.
9. **Brazilian sources**: none built for now (user decision).

## Assumptions

- Each extension follows the Gutenberg extension's shape: `extensions/<name>/{manifest.json,src/index.ts,tests/}`, version 1.0.0, minApi 1.34.0, `types: ["book"]`, User-Agent `tyba-official-extensions/<version> (<name>)`, a README section and a STATE line per extension.
- README and STATE edits are shared files: each feature adds its own section; merge conflicts there are resolved by keeping both.
- Manifest icons: generated with `scripts/icon.mjs` like Gutenberg's.

## Round 2 (2026-11-30, after planning)

- **Internet Archive**: uploader-declared licences (`licenseurl`) are not trusted. Only `possible-copyright-status: NOT_IN_COPYRIGHT` or the `americana` collection count as open.
- **Open Library**: every `ebook_access: public` edition is shown and opened (e.g. *Animal Farm*); the extension does not judge the user's jurisdiction.
- **Shared files** (README, STATE, scripts/icon.mjs) move to wave 002; wave 001 features leave their text in `extensions/<name>/NOTES.md`.
