# Owncast

Code: [`extensions/owncast`](../../extensions/owncast).

Serves the live stream of one [Owncast](https://owncast.online) server the user enters, with its chat; it holds no content and has no default server. Needs tyba API 1.33.0 (the `server` setting; saving the address grants its host). Tested on answers recorded from a throwaway Owncast 0.3.0 in podman (2026-12-09).

- Settings: server address (`https://live.example.org`).
- Why it belongs here: Owncast is a self-hosted streaming server, so this is the first kind of source in the README's admission rule: the extension points at the server you run or follow, never at a host of its own. It filters nothing, as the server's owner decides what it streams.
- Browse: one feed, "Live", holding the server's single stream. It shows the stream title (or the server name plus "(offline)" when off air), the logo and a thumbnail from `/thumbnail.jpg`. There is no search.
- The creator page is the server: name, summary, tags and logo from `/api/config`, one "live" tab.
- Detail: summary, tags and the viewer count from `/api/status` (left out when the owner hides it).
- Streams: `/hls/stream.m3u8`, the master playlist with every quality. The playlist answers even while the stream is off, so `/api/status` (`online`) decides; an offline stream is an error.
- Chat: the extension registers a guest with `POST /api/chat/register`, keeps the token in the extension store (checked with `GET /api/chat`, replaced on a 401), and opens `ws(s)://<server>/ws?accessToken=...`. `CHAT` frames become messages (the HTML body is reduced to text and custom emoji become emotes); `PING` is answered with `PONG`. Chat is reported unavailable when the server turned it off (`chatDisabled`) or requires a sign-in (`chatRequireAuthentication`). The extension cannot send messages (the API has no send call yet) and does not map Owncast's user colours.
- Ids: the server address is the id of both the stream and its channel; an id from another server is refused. `resolveUrl` claims any link on the user's server.
- Requests: every one sends the User-Agent `tyba-official-extensions/<version> (owncast)`. A feed takes two requests (`/api/status`, `/api/config`).
- Tests: `extensions/owncast/tests/owncast.test.mjs` runs the bundle against fixtures in `tests/fixtures/`, recorded from the throwaway server while it was fed a generated test pattern. `replay` does not cover them: the harness cannot pass the `server` setting yet.
