# Project Gutenberg

Code: [`extensions/gutenberg`](../../extensions/gutenberg).

Books from [Project Gutenberg](https://www.gutenberg.org), the public-domain library of some 75,000 ebooks. Needs tyba API 2.0.0. Audience `general`: it hosts no adult works.

- Search, and two feeds: Popular (by downloads) and Latest (by release date). Each of the user's reading languages adds Popular and Latest feeds filtered with Gutenberg's `l.<code>` query (`query=l.pt&sort_order=downloads` lists Portuguese books). Search with one reading language uses the same filter; several languages leave search unfiltered. A book's page shows its author, language, release date, summary, download count and first subject. Pasted `gutenberg.org/ebooks/<n>` links open the book.
- Each book is one entry that opens in tyba's reader as the EPUB 3 with images.
- **Why it belongs here:** the catalog comes from Project Gutenberg's own OPDS feed, the one it publishes for reading apps, one request per thing the user does (no prefetching or crawling). EPUBs and covers come from PGLAF's own mirror (`gutenberg.pglaf.org`), which keeps the heavy traffic off gutenberg.org; its robot-access policy points automated clients at mirrors. Every request names the extension in its User-Agent. The books are public domain in the USA; check the law where you are before you share them. "Project Gutenberg" is a trademark, used here only to name the source.
