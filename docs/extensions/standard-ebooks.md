# Standard Ebooks

Code: [`extensions/standard-ebooks`](../../extensions/standard-ebooks). Needs tyba API 2.0.0 or later. Audience `general`: it hosts no adult works.

Books from [Standard Ebooks](https://standardebooks.org): the New Releases feed (the 15 newest) and, with a Patrons Circle email set in the extension settings, search and the All ebooks feed. Each book opens in the reader as the EPUB linked from the feed. English only.

- **Why it belongs here:** it uses Standard Ebooks' own OPDS feeds only, one request per user action. The full catalog uses the login that Standard Ebooks offers feed readers: the Patrons Circle email, kept in a `secret` setting and sent only to `/feeds/opds`. It does no HTML scraping and follows only links taken from the feeds (the site has a honeypot for crawlers). Standard Ebooks' work is CC0 and the texts are public domain in the USA.
