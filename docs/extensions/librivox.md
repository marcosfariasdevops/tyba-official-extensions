# LibriVox

Code: [`extensions/librivox`](../../extensions/librivox). Needs tyba API 2.0.0 or later. Audience `general`: LibriVox recordings are volunteer readings of public-domain texts.

Public-domain audiobooks from the [LibriVox catalog API](https://librivox.org/api/info). No key. Each book is one `audiobook` item; its chapters are `Detail.parts`, played as one continuous work. Narrators come from the chapter readers.

- **Search:** title first. If the first title page is empty, the same query is tried as an author name. `limit` is capped at 50 per page (the API allows at most 500).
- **Feed:** Latest, newest project ids first (`sort_order=desc`).
- **Playback:** chapter MP3s on archive.org, from the catalog's `listen_url`. A chapter id is `<book>/<section>` and is checked against the book again in `streams`.
- **Relation to Internet Archive:** the Internet Archive extension already lists LibriVox titles from collection `librivoxaudio` as plain audiobooks, without narrators. This extension uses LibriVox's own catalogue, search and reader names. Both can stay: IA is the Archive's copy of the files; LibriVox is the publisher's catalogue.
- **Why it belongs here:** recordings are dedicated to the public domain by the readers ([LibriVox public domain](https://librivox.org/pages/public-domain/)). The extension uses the publisher's API, sends a descriptive User-Agent, honours `Retry-After`, and asks for at most 50 records at a time. LibriVox asks clients to leave a delay between requests; the host already spaces calls per host.
- **Not set:** listening progress (LibriVox has no account). Node tests use responses trimmed from the live API. There is no harness recording yet. Not yet run in the app.
