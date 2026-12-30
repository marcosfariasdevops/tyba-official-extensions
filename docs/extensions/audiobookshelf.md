# Audiobookshelf

Code: [`extensions/audiobookshelf`](../../extensions/audiobookshelf). Needs tyba API 2.0.0 or later. Audience `general`: the library is the user's own.

The user's own [Audiobookshelf](https://www.audiobookshelf.org) server. The extension holds no content and points at no host of its own.

- **Settings:** server address and API token (Bearer). Audiobookshelf 3 returns the login token as `user.accessToken`; a user API token works the same way.
- **Browse:** Continue listening, then one feed per library. Book libraries list audiobooks; podcast libraries list shows as series.
- **Search:** each library's `/search`. One page.
- **Playback:** an audiobook's tracks are `Detail.parts`. Playing a track or an episode starts a play session (`POST /api/items/<id>/play`). File URLs carry the token as a query, because the player does not send the Authorization header. Expect the token in the server's access logs.
- **Progress:** `progress` and `setProgress` read and write `/api/me/progress/<id>`. The host's chapter position is mapped onto the book's `currentTime`.
- **Why it belongs here:** it talks only to the server the user enters. Tested against a throwaway Audiobookshelf 3.0.1 in podman (libraries, items, search, detail, tracks, progress). Not yet run in the app.
