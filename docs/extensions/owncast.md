# Owncast

Code: [`extensions/owncast`](../../extensions/owncast).

Serves the live stream of one [Owncast](https://owncast.online) server the user enters, with its chat; it holds no content and has no default server. Needs tyba API 2.0.0 (the `server` setting; saving the address grants its host). Audience `general`: a server marked nsfw is never served. Tested on answers recorded from a throwaway Owncast 0.3.0 in podman (2026-12-09).

- Settings: server address (`https://live.example.org`).
- Why it belongs here: Owncast is a self-hosted streaming server. The extension serves either your own Owncast server (the first kind in the README's admission rule), or a streamer's own Owncast server that publishes its stream openly to any viewer (the public-feed kind that PR #52 adds to that rule: feeds a publisher offers to any app). It holds no content and points at no host of its own; the owner of the server decides what it streams.
- Filtering: a server whose `/api/config` says `nsfw` is not served, as in PeerTube: the feed hides it and `detail`, `streams` and `chat` throw a clear error. Nothing else is filtered.
- Browse: one feed, "Live", holding the server's single stream. It shows the stream title (or the server name plus "(offline)" when off air), the logo and a thumbnail from `/thumbnail.jpg`. There is no search.
- The creator page is the server: name, summary, tags and logo from `/api/config`, one "live" tab.
- Detail: summary, tags and the viewer count from `/api/status` (left out when the owner hides it).
- Server address: only its origin (scheme, host, port) is used; a path or query in the setting is dropped, because Owncast serves its API from the site root.
- Streams: `/hls/stream.m3u8`, the master playlist with every quality. The playlist answers even while the stream is off, so `/api/status` (`online`) decides; an offline stream is an error.
- Chat: the extension registers a guest with `POST /api/chat/register`, keeps the token in the extension store (checked with `GET /api/chat`, replaced only on a 401 or 403, any other status is an error), and opens `ws(s)://<server>/ws?accessToken=...`. `CHAT` frames become messages (the HTML body is reduced to text and custom emoji become emotes); `PING` is answered with `PONG`. The recent history from `GET /api/chat` is the first batch the host gets (the extension keeps it from `chat()` and hands it to the first `chatParse` call). Chat is reported unavailable when the server turned it off (`chatDisabled`) or requires a sign-in (`chatRequireAuthentication`). The extension cannot send messages (the API has no send call yet) and does not map Owncast's user colours.
- Chat host: tyba ADR 0121 says saving a `server` setting grants its host, and chat sockets must be on a granted host, so the websocket host should be covered by `userDomains`; the ADR does not mention websockets, so chat is not yet tested in the app.
- Ids: the server address is the id of both the stream and its channel; an id from another server is refused. `resolveUrl` claims any link on the user's server.
- Requests: every one sends the User-Agent `tyba-official-extensions/<version> (owncast)`. A feed takes two requests (`/api/status`, `/api/config`); opening chat takes three or four. Owncast publishes no rate limits for these endpoints, and the request count is small.
- Tests: `extensions/owncast/tests/owncast.test.mjs` runs the bundle against fixtures in `tests/fixtures/`, recorded from the throwaway server while it was fed a generated test pattern. `replay` does not cover them: the harness cannot pass the `server` setting yet.
