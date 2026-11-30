# Notes for wave 002

## Icon

Add to `ICONS` in `scripts/icon.mjs`, then run `node scripts/icon.mjs` (check `git diff extensions/gutenberg` stays empty):

```js
"standard-ebooks": { bg: [0x1d, 0x3a, 0x4a], fg: [0xff, 0xff, 0xff] },
```

## README

Under "## Extensions":

### Standard Ebooks (`standard-ebooks`)

Books from Standard Ebooks: the New Releases feed (the 15 newest), and, with a Patrons Circle email set in the extension settings, search and the All ebooks feed. Each book opens in the reader as the EPUB linked from the feed. English only.

Why it belongs here:

- It uses Standard Ebooks' own feeds only, one request per user action.
- The full catalog uses the login that Standard Ebooks itself offers feed readers: the Patrons Circle email in a `secret` setting, never sent to anything but `/feeds/opds`.
- No HTML scraping; only links taken from the feeds are followed (the site has a honeypot for crawlers).
- Standard Ebooks' work is CC0 and the texts are public domain in the USA.

## STATE

Add under "Working":

- Standard Ebooks (`standard-ebooks`): New Releases feed; search and full catalog with a Patrons Circle email (OPDS fixtures hand-written, no account to record them; no harness recordings yet: the installed tyba-harness reports API 1.31.0 and refuses a 1.34.0 extension, so `tests/feed-new.json` and `tests/book.json` are missing).

Edit the "Not yet" line to: `- Generic OPDS catalogs.`
