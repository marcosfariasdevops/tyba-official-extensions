# State

## Working

- Plex (`extensions/plex`, #4): libraries, continue watching, search, series (seasons, albums), detail, direct and HLS streams, sidecar subtitles. Tested offline against answers recorded from a real unclaimed Plex Media Server; plex.tv discovery is tested with hand-written answers. Needs tyba API 1.32.0 (settings `server`, `secret`).
- Tooling copied from tyba-extensions: typecheck, bundle, offline replay, signing and the Forgejo release workflow.
- `docs/research/sources.md`: the survey of self-hosted servers and public-domain sources, with a roadmap.

## Not yet

- Jellyfin (#3) is not done. Plex cannot run in the app until tyba ships the `server` and `secret` settings (tyba ADR 0108); there is no PIN sign-in, so the user pastes the token.
- Plex: not played against a signed-in server, plex.tv discovery never run live, `/hubs/continueWatching/items` and the MP3 transcode checked only on the unclaimed server.
- Books (Project Gutenberg, Standard Ebooks, OPDS) wait for a book content type and an EPUB reader in tyba.

## Modules

<!-- mstack:begin modules -->
| module | path | stage | since | flag | notes |
|---|---|---|---|---|---|
| `**` | `**` | alpha | 2026-11-27 |  |  |

Release channel: **alpha** (the lowest stage among reachable modules).
<!-- mstack:end modules -->
