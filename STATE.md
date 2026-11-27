# State

## Working

- Tooling copied from tyba-extensions: typecheck, bundle, offline replay, signing and the Forgejo release workflow.
- Jellyfin extension (#3): feeds, search, series, detail, streams, subtitles, live TV channels, resolveUrl; 21 node tests on recordings from Jellyfin 12.4.0. Needs API 1.32.0, which the host does not implement yet.
- `docs/research/sources.md`: the survey of self-hosted servers and public-domain sources, with a roadmap.

## Not yet

- Plex (#4) waits for tyba's text and secret settings (tyba ADR 0108).
- Jellyfin: nothing runs it end to end until the host takes `server`, `text` and `secret` settings; live TV streaming is untested (no tuner on the test server); the harness `replay` has no Jellyfin recordings because it cannot pass settings.
- Books (Project Gutenberg, Standard Ebooks, OPDS) wait for a book content type and an EPUB reader in tyba.

## Modules

<!-- mstack:begin modules -->
| module | path | stage | since | flag | notes |
|---|---|---|---|---|---|
| `**` | `**` | alpha | 2026-11-27 |  |  |

Release channel: **alpha** (the lowest stage among reachable modules).
<!-- mstack:end modules -->
