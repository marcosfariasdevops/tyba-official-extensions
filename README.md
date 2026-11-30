# tyba-official-extensions

Official extensions for [tyba](https://gitlab.com/marcosFariasDev/tyba): sandboxed TypeScript bundles, signed with this repo's Ed25519 key and published as `index.json` (tyba ADR 0002 and 0003). tyba ships this repo pre-added (tyba ADR 0107). License: Apache-2.0.

## What belongs here

Only two kinds of source:

1. **Servers the user runs with their own content**: Jellyfin, Plex, Subsonic-family music servers, Audiobookshelf, OPDS catalogs (Calibre-Web, Komga, Kavita) and the like. The extension holds no content and points at no host of its own; the user adds their server.
2. **Public-domain or openly licensed media** from the publisher's own API or feed: Project Gutenberg, LibriVox, the public-domain collections of the Internet Archive and so on. When a source mixes licences, the extension filters to the open ones and says how in this README.

No extension scrapes a commercial site, works around a paywall, DRM or sign-in, or ignores a source's terms for automated clients. Anything else goes in a third-party repo such as `tyba-extensions`. `docs/research/sources.md` surveys the candidates and their terms.

Repo key fingerprint (checked on first use in the app): `af9c d552 a3f9 f6f7 da72 41db 3c09 b5fe`.

## Layout and commands

- `extensions/<name>/`: `manifest.json`, `src/index.ts` (bundled to `dist/index.js`), `tests/*.json` (recorded HTTP plus expected output).
- `sdk/tyba.d.ts`: the globals and models an extension sees (`http`, `html`, `store`, `grants`, `settings`).
- Prereqs: Node 22, `npm ci`, and the tyba harness (`./gradlew :harness:installDist` in a tyba checkout beside this one, or set `TYBA_HARNESS`).

```sh
sh scripts/check.sh    # typecheck, node tests, bundle, replay every recording offline
sh scripts/build.sh    # bundle every extension
```

Releases are built on Forgejo: a `v*` tag runs `.forgejo/workflows/release.yml`, which signs the repo with the `EXT_REPO_KEY` secret and attaches `tyba-official-extensions-<version>.zip` (the signed repo) and one zip per extension.

## Extensions

### Project Gutenberg (`gutenberg`)

Books from [Project Gutenberg](https://www.gutenberg.org), the public-domain library of some 75,000 ebooks. Needs tyba with books (API 1.34.0).

- Search, and two feeds: Popular (by downloads) and Latest (by release date). A book's page shows its author, language, release date, summary, download count and first subject. Pasted `gutenberg.org/ebooks/<n>` links open the book.
- Each book is one entry that opens in tyba's reader as the EPUB 3 with images.
- **Why it belongs here:** the catalog comes from Project Gutenberg's own OPDS feed, the one it publishes for reading apps, one request per thing the user does (no prefetching or crawling). EPUBs and covers come from PGLAF's own mirror (`gutenberg.pglaf.org`), which keeps the heavy traffic off gutenberg.org; its robot-access policy points automated clients at mirrors. Every request names the extension in its User-Agent. The books are public domain in the USA; check the law where you are before you share them. "Project Gutenberg" is a trademark, used here only to name the source.

### Standard Ebooks (`standard-ebooks`)

Books from [Standard Ebooks](https://standardebooks.org): the New Releases feed (the 15 newest) and, with a Patrons Circle email set in the extension settings, search and the All ebooks feed. Each book opens in the reader as the EPUB linked from the feed. English only.

- **Why it belongs here:** it uses Standard Ebooks' own OPDS feeds only, one request per user action. The full catalog uses the login that Standard Ebooks offers feed readers: the Patrons Circle email, kept in a `secret` setting and sent only to `/feeds/opds`. It does no HTML scraping and follows only links taken from the feeds (the site has a honeypot for crawlers). Standard Ebooks' work is CC0 and the texts are public domain in the USA.

### Wikisource (`wikisource`)

Transcribed texts from [Wikisource](https://wikisource.org), the free library of the Wikimedia projects, in any of its ~80 language editions. Needs tyba with books (API 1.34.0).

- Search across the user's reading languages: the edition of the first reading language answers first, then the next, in the user's order (English when none has an edition). A work's page shows its author and year when the edition marks them up. Pasted `<lang>.wikisource.org/wiki/<Title>` links open the work. There are no Browse feeds: Wikisource has no listing across languages.
- Each book opens as the EPUB that Wikimedia's WS Export tool builds from the work's page.
- **Why it belongs here:** the catalog comes from Wikimedia's own Action API and the EPUB from its own WS Export tool (`ws-export.wmcloud.org`). Every request carries an identifying User-Agent with a contact URL and runs alone, never in parallel. `Retry-After` is honoured: after a 429 or 503 the extension makes no request until the time has passed. The texts are public domain or freely licensed (CC BY-SA); each edition states the licence on the work's page.

### Internet Archive (`internet-archive`)

Search, Popular and Recently added feeds, details and EPUBs from [archive.org](https://archive.org), filtered to the user's reading languages.

- **How it filters:** only texts with an EPUB that are not lending or restricted items (`access-restricted-item`, and the `inlibrary`, `printdisabled` and `lendinglibrary` collections), and that are either marked not in copyright by the Archive's scanning centres (`possible-copyright-status: NOT_IN_COPYRIGHT`) or in the American Libraries (`americana`) collection. Uploader-declared licences (`licenseurl`) are not trusted, so items that rely only on one are left out.
- **Why it belongs here:** it uses the Archive's own scrape (search) and metadata APIs, sends a descriptive User-Agent, honours `Retry-After` (a 429 or 503 pauses the extension until it passes) and spends one request per user action.

### Open Library (`open-library`)

Search and a Popular feed of public editions, details, and EPUBs of their Internet Archive scans, filtered to the user's reading languages.

- **How it filters:** only editions that Open Library marks `ebook_access: public` (free to read without borrowing); lending and print-disabled scans never show. Public means the Internet Archive offers the scan openly, which for some scans rests on the law of the country where it was made; check the law where you are. The extension does not judge where the user is: every public edition is shown and opened.
- **Why it belongs here:** it uses Open Library's own search and books APIs, and archive.org's metadata API and downloads, with a descriptive User-Agent, `Retry-After` honoured, and one or two requests per user action.

Planned: Jellyfin (#3) and Plex (#4), once tyba's extension API takes a server URL and a secret (tyba ADR 0108).
