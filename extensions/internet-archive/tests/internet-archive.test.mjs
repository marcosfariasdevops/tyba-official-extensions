// Runs the bundled extension against responses trimmed from archive.org's scrape and metadata APIs (fetched 2026-11-30).
// The uploader-licensed item in scrape.json is hand-made: it must be dropped, as must the cursor value's origin (the real query had no next page).
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/index.ts", import.meta.url).pathname;
const code = (await build({ entryPoints: [src], bundle: true, write: false, format: "iife", globalName: "archive", target: "es2023" })).outputFiles[0].text;
const fixture = (n) => readFileSync(new URL("./fixtures/" + n, import.meta.url), "utf8");

const UA = "tyba-official-extensions/1.4.0 (internet-archive)";
const OPEN =
  "mediatype:texts AND format:DjVuTXT AND imagecount:[24 TO 100000] AND NOT access-restricted-item:true" +
  " AND NOT collection:(inlibrary OR printdisabled OR lendinglibrary OR dlarc)" +
  " AND (possible-copyright-status:NOT_IN_COPYRIGHT OR (collection:americana AND date:[* TO " + (new Date().getUTCFullYear() - 96) + "-12-31]))";
const FIELDS = "identifier,title,creator,date,language,licenseurl,possible-copyright-status,collection";
const scrape = (q, { sort, cursor } = {}) =>
  "https://archive.org/services/search/v1/scrape?q=" + encodeURIComponent(q) + "&fields=" + FIELDS + "&count=100" +
  (sort ? "&sorts=" + encodeURIComponent(sort) : "") + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
const EN = OPEN + " AND language:(eng OR English)";
const SEARCH = scrape(EN + " AND (alice wonderland)");
const CURSOR = "W3sic29ydCI6IlRFU1RDVVJTT1IifV0=";
const meta = (id) => "https://archive.org/metadata/" + id;
const BOOK_ID = "aliceinwonderlan00carriala";
const DOWNLOAD = "https://archive.org/download/" + BOOK_ID + "/";
const OCR_URL = DOWNLOAD + BOOK_ID + "_djvu.txt";
const NO_READABLE_TEXT = { message: "Internet Archive: this item has no readable text" };

function bookMetadata(updateFiles) {
  const metadata = JSON.parse(fixture("metadata-open.json"));
  metadata.files = updateFiles(metadata.files);
  return JSON.stringify(metadata);
}

/** Answers http from a URL -> [status, body, headers?] table; anything else is a 404 listed in "missed". */
function run(table = {}, opts = {}) {
  const langs = "langs" in opts ? opts.langs : ["en-US"];
  const log = [];
  const missed = [];
  const kv = new Map();
  globalThis.readingLanguages = langs;
  globalThis.settings = { get: () => null };
  globalThis.store = { get: (k) => kv.get(k) ?? null, set: (k, v) => (v === null ? kv.delete(k) : kv.set(k, v)) };
  globalThis.http = {
    get: (url, o) => globalThis.http.fetch(url, o),
    fetch: async (url, o = {}) => {
      log.push({ url, headers: o.headers });
      const hit = table[url];
      if (!hit) missed.push(url);
      return { url, status: hit ? hit[0] : 404, headers: hit?.[2] ?? {}, body: hit ? hit[1] : "" };
    },
  };
  const archive = new Function(code + "\nreturn archive;")();
  return { x: globalThis.extension, ...archive, log, missed, kv };
}

test("White Nights OCR keeps readable lines and repairs line and page breaks", () => {
  const { ocrHtml } = run();
  const html = ocrHtml(fixture("djvu-whitenights.txt"));
  assert.doesNotMatch(html, /6 WHITE NIGHTS|WHITE NIGHTS 5|<p>\d+<\/p>/);
  assert.match(html, /still trembling with excitement and terror/);
  assert.match(html, /her eyes and slipped by me along the embankment\./);
  // The clipped cover text still contains runs of two letters.
  assert.match(html, /^<p>ersity of<\/p>\n<p>\)uthern Regio<\/p>/);
  assert.match(html, /<h2>VOLUME X<\/h2>\n<h2>NOVELS BY FYODOR DOSTOEVSKY<\/h2>/);
});

test("OCR normalises line endings, joins hyphens before lowercase letters and tidies punctuation", () => {
  const { ocrHtml } = run();
  assert.equal(ocrHtml("“  An  excite- \r\nment   ( at  last )  [ yes ] ,  at  the  cross- \r\nRoad !   ”\f\r\n"),
    "<p>“An excitement (at last) [yes], at the cross- Road!”</p>");
  assert.equal(ocrHtml("The éclair was dé-\nlicieux."), "<p>The éclair was délicieux.</p>");
});

test("OCR joins pages across numbered heads and unfinished hyphens, and respects closing punctuation", () => {
  const { ocrHtml } = run();
  assert.equal(ocrHtml("The story continues\n\n\n6 WHITE NIGHTS\n\nonto the next page.\n\n\nWHITE NIGHTS 29\n\nthen stops."),
    "<p>The story continues onto the next page.</p>\n<p>then stops.</p>");
  assert.equal(ocrHtml("The book is care-\n\n\nfully bound.\n\nThe cross-\n\n\nRoad was empty."),
    "<p>The book is carefully bound.</p>\n<p>The cross- Road was empty.</p>");
  assert.equal(ocrHtml("She said “Enough.”\n\n\nhe left."), "<p>She said “Enough.”</p>\n<p>he left.</p>");
});

test("OCR drops short repeated running heads from three pages", () => {
  const { ocrHtml } = run();
  const pages = ["The 1 Book\n\nFirst page.", "the  2  book\n\nSecond page.", "THE 3 BOOK\n\nThird page."];
  assert.equal(ocrHtml(pages.slice(0, 2).join("\n\n\n")), "<p>The 1 Book</p>\n<p>First page.</p>\n<p>the 2 book</p>\n<p>Second page.</p>");
  assert.equal(ocrHtml(pages.join("\n\n\n")), "<p>First page.</p>\n<p>Second page.</p>\n<p>Third page.</p>");
});

test("OCR drops page numbers, scan boilerplate and noise", () => {
  const { ocrHtml } = run();
  assert.equal(ocrHtml("xvii.\n\n1 82\n\nDIGITIZED BY the library\n\nSee ARCHIVE.ORG/details/book\n\n| ~ some 4\n\n7 ?\n\n“Hello,”  [friend]  7  ?"), "<p>“Hello,” [friend] 7?</p>");
  assert.equal(ocrHtml("\r\n\f\n29\n\n@ x !"), "");
});

test("OCR escapes HTML and recognises short headings", () => {
  const { ocrHtml } = run();
  const long = "THE LONG HEADING ".repeat(5).trim();
  assert.equal(ocrHtml('THE NIGHT\n\nChapter IV\nThe return\n\nBook Two\n\n' + long + '\n\n"  Read <this> & that.  "'),
    "<h2>THE NIGHT</h2>\n<h2>Chapter IV The return</h2>\n<h2>Book Two</h2>\n<p>" + long + "</p>\n<p>&quot;Read &lt;this&gt; &amp; that.&quot;</p>");
});

test("search builds the scrape URL with the open filter and the reading-language clause", async () => {
  const { x, log, missed } = run({ [SEARCH]: [200, fixture("scrape.json")] });
  await x.search("  alice wonderland ", null);
  assert.deepEqual(missed, []);
  assert.equal(log[0].url, SEARCH);
  assert.ok(!log[0].url.includes("sorts="));
});

test("the book query advances its US public-domain cutoff at the UTC year boundary", (t) => {
  const { pdYear, scrapeUrl } = run();
  const now = t.mock.method(Date, "now", () => Date.UTC(2026, 11, 13));
  assert.equal(pdYear(Date.UTC(2026, 11, 13)), 1930);
  const query = () => new URL(scrapeUrl(null, null, null)).searchParams.get("q");
  assert.match(query(), /imagecount:\[24 TO 100000\]/);
  assert.match(query(), /NOT collection:\(inlibrary OR printdisabled OR lendinglibrary OR dlarc\)/);
  assert.match(query(), /collection:americana AND date:\[\* TO 1930-12-31\]/);
  now.mock.mockImplementation(() => Date.UTC(2027, 0, 1));
  assert.match(query(), /collection:americana AND date:\[\* TO 1931-12-31\]/);
});

test("open books need Archive clearance or a qualifying Americana date and cannot be in DLARC", (t) => {
  const { isOpen } = run();
  t.mock.method(Date, "now", () => Date.UTC(2026, 11, 13));
  const americana = { collection: ["americana"] };
  const cleared = { "possible-copyright-status": "NOT_IN_COPYRIGHT" };
  assert.equal(isOpen({ ...americana, date: ["1925-01-01"] }), true);
  assert.equal(isOpen({ ...americana, date: "1930-12-31" }), true);
  assert.equal(isOpen({ ...americana, date: "2003" }), false);
  assert.equal(isOpen(americana), false);
  assert.equal(isOpen({ ...americana, ...cleared, date: "2003" }), true);
  assert.equal(isOpen(cleared), true);
  assert.equal(isOpen({ ...cleared, collection: ["americana", "dlarc"], date: "1925" }), false);
});

test("categories use the first short subject that names a topic", () => {
  const { categoryOf } = run();
  for (const [subject, expected] of [
    ["librivox; audiobook; literature; war", "Literature"],
    ["Old Time Radio; Detective series; Dragnet", "Detective series"],
    ["Agriculture: Bananas;Central America", "Agriculture"],
    [["Needlework -- Textbooks"], "Needlework"],
    ["par", null],
    ["Newton, Isaac, Sir, 1642-1727", null],
    [["A.B.; Ebook", "This subject line is longer than forty characters", "public domain; history."], "History"],
    [undefined, null],
  ]) assert.equal(categoryOf(subject), expected, String(subject));
});

test("catalogue names lose roles, life dates and fuller forms", () => {
  const { prettyName } = run();
  for (const [name, expected] of [
    ["Carroll, Lewis, 1832-1898", "Lewis Carroll"],
    ["Pearson, John, 1613-1686, author", "John Pearson"],
    ["Newton, Isaac, Sir, 1642-1727", "Sir Isaac Newton"],
    ["Smith, John, Jr.", "John Smith Jr."],
    ["Marcus Aurelius, Emperor of Rome, 121-180", "Marcus Aurelius"],
    ["Crane, Thomas, b. 1843?", "Thomas Crane"],
    ["Haydn, Joseph, 1786 or 7-1856", "Joseph Haydn"],
    ["Thompson, J. T. (Joseph Thomas), -1849", "J. T. Thompson"],
    ["Petrovits, Joseph J. C. (Joseph Julius Charles), 1886-", "Joseph J. C. Petrovits"],
    ["Dostoyevsky, Fyodor, 1821-1881", "Fyodor Dostoyevsky"],
    ["Smith, John, fl. 1850", "John Smith"],
    ["Smith, John, d. 1730", "John Smith"],
    ["Smith, John, Sr., translator [from old catalog]", "John Smith Sr."],
  ]) assert.equal(prettyName(name), expected, name);
  for (const name of ["Campbell", "Wireless Institute of Australia. Queensland Division", "Castle Films", "Sun Tzu", "Lewis Carroll"]) {
    assert.equal(prettyName(name), name);
  }
  for (const role of ["editor", "ed.", "ill.", "illustrator", "tr.", "joint ed", "compiler", "comp."]) {
    assert.equal(prettyName("Smith, John, " + role), "John Smith", role);
  }
  for (const honorific of ["Lady", "Dame", "Lord", "Saint", "Rev.", "Dr.", "Mrs.", "Mr."]) {
    assert.equal(prettyName("Smith, Taylor, " + honorific), honorific + " Taylor Smith", honorific);
  }
});

test("catalogue titles lose material designations and filing punctuation", () => {
  const { cleanTitle, listing } = run();
  for (const [title, expected] of [
    ["Alice in Sponsor-land [microform] : a chronicle of", "Alice in Sponsor-land: a chronicle of"],
    ["A dictionary of ... In the roman character;", "A dictionary of ... In the roman character"],
    ["Mirror, The", "The Mirror"],
    ["Tale, A", "A Tale"],
    ["Account, An", "An Account"],
    [" Title [Electronic Resource] ;  subtitle .. / = ", "Title; subtitle"],
    ["Title .", "Title"],
    ["[microfiche] [manuscript] [sound recording] [videorecording]", ""],
  ]) assert.equal(cleanTitle(title), expected, title);
  const page = listing({ items: [{ identifier: "no-title", title: "[microform]", "possible-copyright-status": "NOT_IN_COPYRIGHT" }] });
  assert.equal(page.items[0].title, "no-title");
});

test("without known reading languages there is no language clause", async () => {
  const url = scrape(OPEN + " AND (alice)");
  for (const langs of [undefined, ["xx", "tlh"], []]) {
    const { x, missed } = run({ [url]: [200, fixture("scrape.json")] }, { langs });
    await x.search("alice", null);
    assert.deepEqual(missed, []);
  }
});

test("several reading languages are all in the clause, codes and names", async () => {
  const url = scrape(OPEN + " AND language:(eng OR English OR por OR Portuguese) AND (alice)");
  const { x, missed } = run({ [url]: [200, fixture("scrape.json")] }, { langs: ["en", "pt-BR", "xx"] });
  await x.search("alice", null);
  assert.deepEqual(missed, []);
});

test("listing drops post-cutoff Americana and uploader-licensed items, cleans metadata and keeps IA's cursor", async () => {
  const { x } = run({ [SEARCH]: [200, fixture("scrape.json")] });
  const page = await x.search("alice wonderland", null);
  assert.deepEqual(page.items.map((i) => i.id), ["aliceinwonderlan00carriala", "aliceinwonderlan00dela", "aliceinwonderlan00delarich"]);
  assert.deepEqual(page.items[0], {
    id: "aliceinwonderlan00carriala",
    type: "book",
    title: "Alice in Wonderland",
    url: "https://archive.org/details/aliceinwonderlan00carriala",
    thumbnail: "https://archive.org/services/img/aliceinwonderlan00carriala",
    creator: { id: "Lewis Carroll", name: "Lewis Carroll" },
    publishedAtMillis: Date.UTC(1921, 0, 1),
    language: "en",
  });
  assert.match(page.items[1].title, /^Alice in Wonderland: a play: compiled from/);
  assert.equal(page.items[1].creator.name, "Emily Prime Delafield");
  assert.equal(page.nextCursor, CURSOR);
});

test("a cursor is sent as IA's token; a bad one or an empty query throws before any request", async () => {
  const { x, log, missed } = run({ [scrape(EN + " AND (alice)", { cursor: CURSOR })]: [200, fixture("scrape.json")] });
  await x.search("alice", CURSOR);
  assert.deepEqual(missed, []);
  await assert.rejects(x.search("alice", "bad cursor!"), /bad page cursor/);
  await assert.rejects(x.feed("x", "popular"), /bad page cursor/);
  await assert.rejects(x.search('(:"*")', null), /empty search/);
  await assert.rejects(x.search("   ", null), /empty search/);
  assert.equal(log.length, 1);
});

test("query syntax is stripped and the query capped at 200 characters", async () => {
  const { x, log } = run();
  await x.search('a(b)c:"d" e/f\\g ' + "x".repeat(300), null).catch(() => {});
  const q = decodeURIComponent(new URL(log[0].url).searchParams.get("q"));
  const user = q.slice(q.lastIndexOf(" AND (") + 6, -1);
  assert.match(user, /^a b c d e f g x+$/);
  assert.equal(user.length, 200);
});

test("feeds are Popular and Recently added, sorted by downloads and public date", async () => {
  const pop = scrape(EN, { sort: "downloads desc" });
  const rec = scrape(EN, { sort: "publicdate desc" });
  const { x, missed } = run({ [pop]: [200, fixture("scrape.json")], [rec]: [200, fixture("scrape.json")] });
  assert.deepEqual((await x.feeds()).map((f) => f.id).slice(0, 2), ["popular", "recent"]);
  await x.feed(null, "popular");
  await x.feed(null, "recent");
  await x.feed(null, null);
  assert.deepEqual(missed, []);
});

test("detail of the open item: description, category, date and language", async () => {
  const { x, missed } = run({ [meta("aliceinwonderlan00carriala")]: [200, fixture("metadata-open.json")] });
  const d = await x.detail("aliceinwonderlan00carriala");
  assert.deepEqual(missed, []);
  assert.deepEqual(d, {
    item: {
      id: "aliceinwonderlan00carriala",
      type: "book",
      title: "Alice in Wonderland",
      url: "https://archive.org/details/aliceinwonderlan00carriala",
      thumbnail: "https://archive.org/services/img/aliceinwonderlan00carriala",
      creator: { id: "Lewis Carroll", name: "Lewis Carroll" },
      publishedAtMillis: Date.UTC(1921, 0, 1),
      language: "en",
    },
    description: '"Shorthand plates written by Georgie Gregg."',
    category: "Shorthand",
    views: null,
  });
});

test("lending and unreadable items throw their messages from detail and book", async () => {
  const { x } = run({ [meta("frankensteinormo0000shel_g7b4")]: [200, fixture("metadata-lending.json")], [meta("aliceinwonderla00carrgoog")]: [200, fixture("metadata-noepub.json")] });
  for (const call of [x.detail, x.book]) {
    await assert.rejects(call("frankensteinormo0000shel_g7b4"), /not an open book/);
    await assert.rejects(call("aliceinwonderla00carrgoog"), NO_READABLE_TEXT);
  }
  await assert.rejects(x.detail("../etc"), /bad item id/);
});

test("an empty metadata object is not found", async () => {
  const { x } = run({ [meta("nothing")]: [200, "{}"] });
  await assert.rejects(x.detail("nothing"), /not found/);
});

test("detail needs a public DjVuTXT or EPUB file", async () => {
  const encrypted = { name: "locked.epub", format: "ACS Encrypted EPUB" };
  const privateEpub = { name: "private.epub", format: "EPUB", private: "true" };
  const privateOcr = { name: "private.txt", format: "DjVuTXT", private: "true" };
  const blocked = run({ [meta(BOOK_ID)]: [200, bookMetadata(() => [encrypted, privateEpub, privateOcr])] });
  await assert.rejects(blocked.x.detail(BOOK_ID), NO_READABLE_TEXT);
  const readable = run({
    [meta(BOOK_ID)]: [200, bookMetadata((files) => [encrypted, ...files.filter((f) => f.format === "DjVuTXT")])],
  });
  assert.equal((await readable.x.detail(BOOK_ID)).item.type, "book");
  assert.equal(readable.log.length, 1);
});

test("book prefers the public original EPUB over OCR and the derivative", async () => {
  const metadata = bookMetadata((files) => [
    ...files,
    { name: "private.epub", format: "EPUB", source: "original", private: "true" },
    { name: "uploaded/Original Book.epub", format: "EPUB", source: "original" },
  ]);
  const { x, log } = run({ [meta(BOOK_ID)]: [200, metadata] });
  assert.deepEqual(await x.book(BOOK_ID), {
    epub: DOWNLOAD + "uploaded/Original%20Book.epub",
    headers: { "user-agent": UA },
  });
  assert.deepEqual(log.map(({ url }) => url), [meta(BOOK_ID)]);
});

test("book fetches public DjVuTXT as text and returns HTML with the details URL", async () => {
  const url = DOWNLOAD + "ocr/Scan%20Text%20%231.txt";
  const metadata = bookMetadata((files) => [
    { name: "private.txt", format: "DjVuTXT", private: "true" },
    ...files.map((f) => f.format === "DjVuTXT" ? { ...f, name: "ocr/Scan Text #1.txt" } : f),
  ]);
  const { x, log } = run({ [meta(BOOK_ID)]: [200, metadata], [url]: [200, "It was a fine day."] });
  assert.deepEqual(await x.book(BOOK_ID), {
    html: "<p>It was a fine day.</p>",
    baseUrl: "https://archive.org/details/" + BOOK_ID,
    headers: { "user-agent": UA },
  });
  assert.deepEqual(log, [
    { url: meta(BOOK_ID), headers: { "user-agent": UA, accept: "application/json" } },
    { url, headers: { "user-agent": UA, accept: "text/plain" } },
  ]);
});

test("book falls back to the derived EPUB when the OCR has no readable text", async () => {
  const { x, log } = run({ [meta(BOOK_ID)]: [200, fixture("metadata-open.json")], [OCR_URL]: [200, "29"] });
  assert.deepEqual(await x.book(BOOK_ID), {
    epub: DOWNLOAD + BOOK_ID + ".epub",
    headers: { "user-agent": UA },
  });
  assert.deepEqual(log.map(({ url }) => url), [meta(BOOK_ID), OCR_URL]);
});

test("book uses the derived EPUB without a text request when there is no public DjVuTXT", async () => {
  const metadata = bookMetadata((files) => files.map((f) => f.format === "DjVuTXT" ? { ...f, private: "true" } : f));
  const { x, log } = run({ [meta(BOOK_ID)]: [200, metadata] });
  assert.deepEqual(await x.book(BOOK_ID), {
    epub: DOWNLOAD + BOOK_ID + ".epub",
    headers: { "user-agent": UA },
  });
  assert.deepEqual(log.map(({ url }) => url), [meta(BOOK_ID)]);
});

test("book reports no readable text when OCR cleans to empty and there is no EPUB", async () => {
  const metadata = bookMetadata((files) => files.filter((f) => f.format !== "EPUB"));
  const { x } = run({ [meta(BOOK_ID)]: [200, metadata], [OCR_URL]: [200, "Digitized by the library"] });
  await assert.rejects(x.book(BOOK_ID), NO_READABLE_TEXT);
});

test("a 429 on the DjVuTXT request stores the backoff for subsequent calls", async () => {
  const { x, log, kv } = run({
    [meta(BOOK_ID)]: [200, fixture("metadata-open.json")],
    [OCR_URL]: [429, "", { "retry-after": "30" }],
  });
  await assert.rejects(x.book(BOOK_ID), /try again in 30 s/);
  assert.ok(Number(kv.get("backoffUntil")) > Date.now());
  await assert.rejects(x.detail(BOOK_ID), /asks to wait/);
  assert.deepEqual(log.map(({ url }) => url), [meta(BOOK_ID), OCR_URL]);
});

test("a 429 stores the backoff and the next call throws without a request", async () => {
  const { x, log, kv } = run({ [SEARCH]: [429, "", { "retry-after": "30" }] });
  await assert.rejects(x.search("alice wonderland", null), /try again in 30 s/);
  assert.ok(Number(kv.get("backoffUntil")) > Date.now());
  await assert.rejects(x.search("alice wonderland", null), /asks to wait/);
  assert.equal(log.length, 1);
});

test("a 503 without Retry-After waits 60 s; other statuses and scrape errors map to messages", async () => {
  const a = run({ [SEARCH]: [503, ""] });
  await assert.rejects(a.x.search("alice wonderland", null), /try again in 60 s/);
  const b = run({ [SEARCH]: [500, ""] });
  await assert.rejects(b.x.search("alice wonderland", null), /HTTP 500/);
  const c = run({ [SEARCH]: [200, '{"error":"bad query"}'] });
  await assert.rejects(c.x.search("alice wonderland", null), /Internet Archive: bad query/);
  const d = run({ [meta("gone")]: [404, ""] });
  await assert.rejects(d.x.detail("gone"), /not found/);
});

test("resolveUrl handles details, download, stream and embed links; other hosts and bad ids give null", async () => {
  const { x, log } = run();
  for (const u of [
    "https://archive.org/details/aliceinwonderlan00carriala",
    "http://www.archive.org/download/aliceinwonderlan00carriala/aliceinwonderlan00carriala.epub",
    "https://archive.org/stream/aliceinwonderlan00carriala/aliceinwonderlan00carriala_djvu.txt",
    "https://archive.org/embed/aliceinwonderlan00carriala?x=1",
  ]) assert.deepEqual(await x.resolveUrl(u), { kind: "item", id: "aliceinwonderlan00carriala" });
  for (const u of ["https://evil.example/details/abc", "https://archive.org/about/", "https://archive.org/details/-bad", "https://archive.org.evil.example/details/abc"])
    assert.equal(await x.resolveUrl(u), null);
  assert.equal(log.length, 0);
});

test("JSON requests carry the User-Agent and accept JSON", async () => {
  const { x, log } = run({ [SEARCH]: [200, fixture("scrape.json")], [meta("aliceinwonderlan00carriala")]: [200, fixture("metadata-open.json")] });
  await x.search("alice wonderland", null);
  await x.detail("aliceinwonderlan00carriala");
  assert.equal(log.length, 2);
  for (const l of log) assert.deepEqual(l.headers, { "user-agent": UA, accept: "application/json" });
});

test("ocrHtml: one-word title lines, PAGE and contents lines with a page number stay paragraphs; a head with an OCR'd page number is dropped", () => {
  const { ocrHtml } = run();
  const page = (head, body) => head + " \n\n" + body + " \n";
  const text = [
    "AND \n\nPAGE \n\nTHE POOL OF TEARS 10 \n\nCONTENTS",
    page("lo MEDITATIONS.", "One thought."),
    page("MEDITATIONS. II", "Another thought."),
    page("12 MEDITATIONS.", "A third thought."),
  ].join("\n\n\n");
  assert.equal(ocrHtml(text), [
    "<p>AND</p>", "<p>PAGE</p>", "<p>THE POOL OF TEARS 10</p>", "<h2>CONTENTS</h2>",
    "<p>One thought.</p>", "<p>Another thought.</p>", "<p>A third thought.</p>",
  ].join("\n"));
});

test("prettyName leaves a comma inside parentheses alone", () => {
  const { prettyName } = run();
  assert.equal(prettyName("Mary Potter High School (Oxford, N.C.)"), "Mary Potter High School (Oxford, N.C.)");
  assert.equal(prettyName("World's Columbian Exposition (1893 : Chicago, Ill.)"), "World's Columbian Exposition (1893 : Chicago, Ill.)");
  assert.equal(prettyName("Smith, John (John Henry), 1850-1900"), "John Smith");
});
