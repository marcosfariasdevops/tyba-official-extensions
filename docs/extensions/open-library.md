# Open Library

Code: [`extensions/open-library`](../../extensions/open-library). Needs tyba API 2.0.0 or later. Audience `general`: it hosts no adult works.

Search and a Popular feed of public editions, details, and EPUBs of their Internet Archive scans, filtered to the user's reading languages. When a scan has no EPUB, the reader gets the same cleaned OCR text the Internet Archive extension uses.

- **How it filters:** only editions that Open Library marks `ebook_access: public` and that carry an Internet Archive scan (`editions.ia`), so public-only Standard Ebooks and Project Gutenberg records without a scan are dropped; lending and print-disabled scans never show. Public means the Internet Archive offers the scan openly, which for some scans rests on the law of the country where it was made; check the law where you are. The extension does not judge where the user is: every public edition with a scan is shown and opened.
- **Why it belongs here:** it uses Open Library's own search and books APIs, and archive.org's metadata API and downloads, with a descriptive User-Agent, `Retry-After` honoured, and one or two requests per user action.
