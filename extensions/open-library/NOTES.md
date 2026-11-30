# open-library notes (wave 002 moves these into the shared files, then deletes this file)

## Icon

Add to `ICONS` in scripts/icon.mjs, run `node scripts/icon.mjs`, and check the gutenberg manifest is unchanged:

```js
"open-library": { bg: [0x1f, 0x4e, 0x79], fg: [0xff, 0xff, 0xff] }
```

## README

### Open Library (`open-library`)

Search and a Popular feed of public editions, details, and EPUBs of their Internet Archive scans, filtered to the user's reading languages.

**How it filters:** only editions that Open Library marks `ebook_access: public` (free to read without borrowing); lending and print-disabled scans never show. Public means the Internet Archive offers the scan openly, which for some scans rests on the law of the country where it was made; check the law where you are. The extension does not judge where the user is: every public edition is shown and opened.

**Why it belongs here:** it uses Open Library's own search and books APIs, and archive.org's metadata API and downloads, with a descriptive User-Agent, `Retry-After` honoured, and one or two requests per user action.

## STATE

Working line to add:

- Open Library (`open-library`): public editions only, search, Popular feed, details, EPUBs from archive.org; some public scans have no EPUB, and some public editions have no scan at all (then `detail` and `book` say so). Tested with node tests on real, trimmed responses; no harness recordings yet: the installed tyba-harness reports API 1.31.0 and refuses a minApi 1.34.0 extension, so `tyba-harness record` needs a rebuilt harness.
