# Internet Archive

Code: [`extensions/internet-archive`](../../extensions/internet-archive). Needs tyba API 2.0.0 or later. Audience `general`: the collections it serves hold no adult works.

Books, films and audio from [archive.org](https://archive.org). Search covers books only; films and recordings are browsed through their own feeds.

| Feed | Content | What it lists |
| --- | --- | --- |
| Popular, Recently added | Books | Open texts with an EPUB, filtered to the user's reading languages |
| Prelinger Archives films (and recently added) | Video | Collection `prelinger`: advertising, educational and industrial films, MP4 or OGV |
| LibriVox recordings (and recently added) | Audiobooks | Collection `librivoxaudio`, filtered to the reading languages. Items of type `audiobook`: one item per book, each chapter an MP3 part (`Detail.parts`), also when there is only one. Narrators and listening progress are not set: the Archive has no narrator field and no account |
| Old Time Radio (and recently added) | Music | Collection `oldtimeradio`, only items with an open licence (below), MP3 parts |

- **Type per item and per feed:** one extension, four types. Each item says its own `type` (`book`, `video`, `audiobook`, `music`), and each feed names what it lists (`FeedSection.type`), so Browse files the feeds under Books, Videos, Audiobooks and Music. Search lists books only. [`docs/writing-an-extension.md`](../writing-an-extension.md#what-each-item-is-content-types) explains the three levels.
- **How it filters books:** only texts with an EPUB that are not lending or restricted items (`access-restricted-item`, and the `inlibrary`, `printdisabled` and `lendinglibrary` collections), and that are either marked not in copyright by the Archive's scanning centres (`possible-copyright-status: NOT_IN_COPYRIGHT`) or in the American Libraries (`americana`) collection. Uploader-declared licences (`licenseurl`) are not trusted for books, so items that rely only on one are left out.
- **How it filters films and audio:** only the three curated collections above, never restricted items, and a listed item must carry the source's collection. A licence the uploader declares must be public domain (`publicdomain`, `publicdomain/mark`, `publicdomain/zero`), CC BY or CC BY-SA; any NC or ND licence drops the item. Prelinger and LibriVox items that declare no licence stay (the collections are curated as public domain); an Old Time Radio item needs an open `licenseurl` or a `rights` note saying public domain. The same check runs again on the item's metadata when it is opened. `feature_films`, `classic_tv` and `etree` are not included (non-commercial or per-band terms).
- **Streams:** from `/download/<id>/<file>`: derived MP4 first (tallest first), then OGV for films (the uploaded originals and the HiRes edits are not offered); MP3 for audio (the 64 kbps derivative when there is one, else the listed MP3 format with the most files). A chapter plays from its part id (`<item>/<file>`); the item's metadata is checked again first, so a made-up id gets no URL.
- **Why it belongs here:** it uses the Archive's own scrape (search) and metadata APIs, sends a descriptive User-Agent, honours `Retry-After` (a 429 or 503 pauses the extension until it passes) and spends one request per user action (a feed page, a detail, a stream list, a chapter).
- **Known quirk:** for a sorted request the scrape API answers from a cache that ignores `q` when the sort, field list and count match (seen 2026-12-09), so each source asks for its own field order. A feed of one source can still be answered for another user's language clause until that cache entry expires.
