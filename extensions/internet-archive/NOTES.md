# internet-archive: text for wave 002

Wave 002 moves these sections into scripts/icon.mjs, README.md and STATE.md, then deletes this file.

## Icon

`"internet-archive": { bg: [0x22, 0x22, 0x22], fg: [0xff, 0xd7, 0x00] },`

Then run `node scripts/icon.mjs` and check that the gutenberg manifest is unchanged. The manifest has no `icon` yet.

## README

### Internet Archive (`internet-archive`)

Search, Popular and Recently added feeds, details and EPUBs from archive.org, filtered to the user's reading languages.

**How it filters.** Only texts with an EPUB that are not lending or restricted items (`access-restricted-item`, and the `inlibrary`, `printdisabled` and `lendinglibrary` collections), and that are either marked not in copyright by IA's scanning centres (`possible-copyright-status: NOT_IN_COPYRIGHT`) or in the American Libraries (`americana`) collection. Uploader-declared licences (`licenseurl`) are not trusted, so items that rely only on one are left out.

**Why it belongs here.** It uses IA's own scrape (search) and metadata APIs, sends a descriptive User-Agent, honours `Retry-After` (a 429 or 503 pauses the extension until it passes) and spends one request per user action.

## STATE

Add one "Working" line:

`- Internet Archive (\`internet-archive\`): open texts with an EPUB (filter in README), search, Popular/Recent feeds, reading-language filter.`

Harness recordings (tests/search.json, detail.json, book.json) are not recorded: the installed tyba-harness build supports API 1.31.0 only ("internet-archive needs API 1.34.0"). Node tests with fixtures trimmed from real responses (2026-11-30) cover the extension; record the three calls once the harness is rebuilt: `tyba-harness record --grant=archive.org extensions/internet-archive search "alice wonderland" -` (and `detail`/`book` with `aliceinwonderlan00carriala`).
