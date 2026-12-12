# OPDS catalog

Code: [`extensions/opds`](../../extensions/opds). Needs tyba API 2.0.0 or later. Audience `mixed`: the user's own catalog can hold anything and OPDS rates nothing.

One extension for the user's own OPDS catalog: Calibre-Web, the Calibre content server, Komga, Kavita and Stump. It holds no content and points at no host of its own; you add your server. It reads OPDS 1.x (Atom) and OPDS 2.0 (JSON), told apart by the body.

- **Settings:** the catalog address (the OPDS root, with its key if it has one), an optional user name and a password. A user name turns on HTTP Basic; leave it empty when the address carries the key (Kavita) or the catalog is open. Saving the address grants its host.
  - Komga: `http://host:25600/opds/v1.2/catalog`
  - Calibre-Web: `http://host:8083/opds`
  - Calibre content server: `http://host:8080/opds`
  - Kavita: `http://host:5000/api/opds/<your key>`
  - Stump: `http://host:10801/opds/v1.2/catalog`
- **Feeds:** the navigation entries of the catalog root, one feed each (Komga's Keep Reading, Latest books and so on; Calibre-Web's Hot, Recently added and so on). A feed follows the catalog's own `next` link.
- **Series cards:** a navigation entry inside a feed (an author, a series, a library) is a series card, typed comic when the feed it sits in holds comics and no books, else book; `series()` lists its books as one section and each deeper navigation entry as a section of its own.
- **Search:** the catalog's search link, either an Atom link with `{searchTerms}` (Calibre-Web), an OpenSearch description (Komga) or an OPDS 2.0 templated link (`{?query}`). The template is read once per session.
- **Books:** an entry with an EPUB acquisition link is a book; `book()` returns that link with the credentials.
- **Comics:** an entry with an OPDS-PSE stream link (`http://vaemendis.net/opds-pse/stream`, Komga, Kavita, Stump) is a comic; `pages()` returns one image URL per page (zero-based, as the PSE specification says; checked against Komga, see Tests) with the credentials as headers.
- **Not offered:** entries with neither an EPUB nor a PSE link (a PDF, a MOBI, a CBZ download only). Komga's OPDS 2.0 feed has no page streaming, so use its `/opds/v1.2/` address for comics. Audiobooks are not served (OPDS has no audio acquisition the extension reads).
- **Why it belongs here:** the catalog is yours. Credentials go only to the catalog's own host: a link in a feed that points elsewhere is refused before any request. It sends a User-Agent and makes one request per user action (two for the first search of a session).
- **Ids:** a book id is `<feed address>#<entry id>`, because feed entries have no address that every server serves; `detail`, `book` and `pages` fetch that feed again and find the entry. If the entry is no longer in that feed (a "latest" feed moved on), they say so.
- **Kavita's key:** it is part of the catalog address, so it also ends up in the item ids and links the host stores (they hold the feed address). The extension's own error messages never print an address, only the host of a refused link.
- **Known gap:** thumbnails need the same credentials as the feeds, but the host loads an item's thumbnail without headers, so servers that protect covers with HTTP Basic (Komga) may show none; Kavita (key in the address) and open catalogs show them. Calibre-Web serves covers to a signed-in session and may do the same.
- **Tests:** `extensions/opds/tests/opds.test.mjs` runs the bundle against feeds from a throwaway Komga (2026 release, in rootless podman) and Calibre-Web (linuxserver image), trimmed, hosts renamed, plus 13 recordings (`tests/*.json`, replayed by `sh scripts/check.sh`). The recordings were edited after recording: user name `reader` and an empty password, so the Basic header they hold is the one a replay without secrets sends; cookies, dates and etags were dropped. The page index was checked live on Komga (the throwaway server in these tests): with a three-page CBZ, `pages/0`, `pages/1` and `pages/2` return three different images and `pages/3` is a 400, so `{pageNumber}` is zero-based even though Komga's link has no `zero_based=true`. An older Komga that counts from one is not handled. The recordings carry no cookies. Not recorded or tested against a real server: Kavita and Stump (their feeds follow the same OPDS 1.2 and PSE shapes), OPDS 2.0 search and paging, and a server with a Komga/Calibre-Web `next` page.
