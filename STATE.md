# State

## Working

- Tooling: typecheck, bundle, offline replay, signing and the release workflow.
- GitHub hosts the code, issues, pull requests, CI (`.github/workflows/ci.yml`) and releases (`.github/workflows/release.yml`); each release also publishes the signed repo to GitHub Pages (`https://marcosfariasdevops.github.io/tyba-official-extensions/index.json`).
- Project Gutenberg (`gutenberg`): search, Popular and Latest feeds, book details, EPUBs from the PGLAF mirror, `gutenberg.org` links. Its node tests run on feeds hand-written after Project Gutenberg's OPDS template, because gutenberg.org was down for maintenance when it was written; only `book` has a harness recording.
- Standard Ebooks (`standard-ebooks`): New Releases feed; search and full catalog with a Patrons Circle email. Its OPDS fixtures are hand-written, as there is no account to record them.
- Wikisource (`wikisource`): search across the user's reading languages, details, EPUBs from WS Export; no feeds. Its node tests run on trimmed real API responses.
- Internet Archive (`internet-archive`): open texts with an EPUB (filter in `docs/extensions/internet-archive.md`), search, Popular and Recent feeds, reading-language filter. Its node tests run on fixtures trimmed from real responses.
- Open Library (`open-library`): public editions only, search, Popular feed, details, EPUBs from archive.org. Some public scans have no EPUB, and some public editions have no scan at all (then `detail` and `book` say so). Its node tests run on real, trimmed responses.
- NASA Image and Video Library (`nasa`): search, Videos and Audio feeds (one year, API order), details, MP4 and audio playback, SRT captions; items that credit a third party are hidden (filter in `docs/extensions/nasa.md`). No Popular feed and no sort by date (the API has neither). Its node tests run on trimmed real responses; search, detail and streams have harness recordings (2026-12-09), the feeds none because they ask for the current year.
- Pepper&Carrot (`pepper-carrot`, #37): one series, episodes as entries, page images via `pages()`, translations by reading language, Browse feed and search. Node tests run on a trimmed real `episodes.json`; harness recordings of `feed`, `series`, `pages` and `detail` (2026-12-09). Not yet run in the app.
- Standard Ebooks, Wikisource, Internet Archive and Open Library have harness recordings (search or feed, detail, book; recorded 2026-11-30 with a 1.34.0 harness). The harness beside the main checkout must be built from a tyba with API 1.34.0 for `sh scripts/check.sh` to replay them (or set `TYBA_HARNESS`). Standard Ebooks' patron calls are not recorded.
- Wikimedia Commons (`wikimedia-commons`, #36): free video and audio (public domain, CC0, CC BY, CC BY-SA only), search, New videos and New audio feeds, details with attribution, transcodes from `videoinfo`. Node tests on trimmed real responses; harness recordings of search, feed, detail and streams (2026-12-09). Not yet run in the app.
- PeerTube (`peertube`, #34): the user's own instance, CC BY, CC BY-SA and public-domain videos only (`licenceOneOf=1,2,7`, `isLocal`, no nsfw; NC and ND videos wait for the repo to decide on them), search, Recent, Trending and Live feeds, channels, HLS and MP4 streams, captions. Its node tests run on fixtures trimmed from framatube.org; no harness recording (the harness cannot pass the `server` setting), and not yet run in the app.
- Jellyfin extension (#3): feeds, search, series, detail, streams, subtitles, live TV channels, resolveUrl; 21 node tests on recordings from Jellyfin 12.4.0. Needs API 1.33.0 (tyba ADR 0121).
- Plex (`extensions/plex`, #4): libraries, continue watching, search, series (seasons, albums), detail, direct and HLS streams, sidecar subtitles. Tested offline against answers recorded from a real unclaimed Plex Media Server; plex.tv discovery is tested with hand-written answers. Needs tyba API 1.33.0 (settings `server`, `secret`, ADR 0121).
- OpenSubsonic (`extensions/opensubsonic`, #32): newest, recent, random and starred feeds, search, albums, artists, original and MP3 streams, password (salted token) or API key login (chosen by whether a user name is set). Node tests run on answers recorded from Navidrome 0.65.0. Run by hand against a throwaway Navidrome 0.65.0 and gonic 0.23.0 in podman (password login, feed, album, artist, search, streams); gonic has no API key login, which gives the "no API key sign-in" hint. `getOpenSubsonicExtensions` is used only to explain a refused API key, not to pick the login. Ampache and LMS are untested, the API key login was only checked for the refusal (Navidrome offers no way to make a key over its API), and it is not yet run in the app. No harness recording (replay cannot pass settings).
- `docs/research/sources.md`: the survey of self-hosted servers and public-domain sources, with a roadmap.

## Not yet

- Plex has no PIN sign-in, so the user pastes the token.
- Plex: not yet run in the app, not played against a signed-in server, plex.tv discovery never run live, `/hubs/continueWatching/items` and the MP3 transcode checked only on the unclaimed server.
- Jellyfin: not yet run in the app; live TV streaming is untested (no tuner on the test server); no harness recordings, because the random device id cannot be replayed.
- Harness recordings of Project Gutenberg's search, feed and detail (record them once gutenberg.org is back up).
- Generic OPDS catalogs.
- Wikisource: WS Export builds the EPUB on request, so a large work can take tens of seconds; the host's download timeout may cut it off (not yet seen in the app).
