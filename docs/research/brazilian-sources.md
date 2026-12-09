# Brazilian and Portuguese-language public-domain book sources

Survey date: 2026-11-30. Question: can any of these back an official tyba extension under the admission rule in README.md ("What belongs here"): public domain or openly licensed content, from the publisher's own API or machine feed, honouring its terms for automated clients, no HTML scraping, no working around a bot block.

Verification legend (same as `sources.md`): **[V]** = read or requested live on 2026-11-30. **[S]** = taken from a web-search summary of the cited page. **[K]** = prior knowledge, not re-read; re-check before building.

All requests used `User-Agent: tyba-official-extensions-research/0.1`, a handful per site. tyba needs, per extension: search and/or browse listings, item metadata, and an EPUB URL or HTML text for the book reader (or page images for the "comic" type).

## Summary table

| # | Source | Machine feed found | Readable format | Verdict |
|---|---|---|---|---|
| 1 | Dominio Publico (MEC) | none documented | PDF/HTML (site) | **Not buildable**: 403 to an honest UA |
| 2 | Biblioteca Brasiliana Mindlin (digital.bbm.usp.br) | none usable (REST and OAI 404; OpenSearch broken) | PDF/page scans | **Not buildable** today |
| 3 | BNDigital / Biblioteca Nacional (Brazil) | OAI-PMH claimed [S], unreachable | PDF/page images | **Not buildable**: 403 to an honest UA |
| 4 | Projecto Adamastor | WordPress REST API + RSS [V] | **EPUB** [V] | **Buildable with caveats** |
| 5 | BND / Biblioteca Nacional de Portugal | OAI-PMH (oai.bnportugal.gov.pt) [V] | PDF + JPG only | **Buildable with caveats** (metadata, PDF only, no EPUB) |
| 6 | pt.wikisource / Gutenberg / Internet Archive | existing APIs | EPUB / HTML | Reachable through the planned extensions |

---

## 1. Dominio Publico (dominiopublico.gov.br, MEC)

| Endpoint | Status |
|---|---|
| `https://dominiopublico.gov.br/` | **403** [V] |
| `https://www.dominiopublico.gov.br/pesquisa/PesquisaObraForm.jsp` | **403** [V] |
| `http://www.dominiopublico.gov.br/oai` | **403** [V] |

- **Machine-readable:** nothing reachable. A web search for an API, OAI-PMH endpoint or open-data page for the portal returned no result that mentions it [S]. I found no documentation, so I cannot say whether a feed exists behind the block.
- **Formats:** the site is known as a JSP search form that links to PDFs and some audio/video [K]. No EPUB feed known.
- **Licence and terms:** none readable (403 on every page). Content is a mix of public-domain works and works released by their authors [K].
- **Finding:** a 403 to an honest, identified User-Agent means automated clients are refused. Per the admission rule this is recorded and not worked around. No attempt was made with other User-Agents or headers.
- **Verdict: not buildable.**
- **What it would take:** MEC (or the portal's maintainers) would need to publish a documented API or OAI-PMH endpoint and allow identified clients. Worth a written request to the portal's contact; until then, the only Dominio Publico titles reachable are those also held on Internet Archive or Wikisource.

## 2. Biblioteca Brasiliana Guita e Jose Mindlin (digital.bbm.usp.br)

| Endpoint | Status |
|---|---|
| `/` (redirects to `/handle/bbm/1`) | 200, `Generator: DSpace 6.3` (XMLUI/legacy) [V] |
| `/rest` | **404** [V] |
| `/server/api` (DSpace 7 REST) | **404** [V] |
| `/oai/request?verb=Identify` | **404** [V] |
| `/oai?verb=Identify` | **404** [V] |
| `/open-search/description.xml` | 200 `application/opensearchdescription+xml`, contact `tic@bbm.usp.br` [V] |
| `/open-search/?query=machado&format=rss` (and `format=atom`, `/open-search/discover?...`) | **400** (Tomcat 7.0.106) [V] |
| `/feed/rss_2.0/site`, `/feed/rss_2.0/bbm/1` | 404 "Identificador invalido" [V] |
| `/robots.txt` | 200: `Disallow: /discover`, `/simple-search`; sitemaps at `/sitemap` and `/htmlmap` [V] |

- **Machine-readable:** only an OpenSearch description is published, and the search URL it implies returns 400 for the parameter shapes I tried (three attempts; not pursued further). DSpace's REST and OAI-PMH modules are not exposed on the standard paths, so they are disabled or relocated. I did not guess other paths. The only other machine-oriented surface is the sitemap, which is for search engines, not a catalogue API.
- **Formats:** items are digitised books and manuscripts; the library says it holds "mais de 4 mil titulos" in open access that users can view or download [S: https://www.bbm.usp.br/en/bbm-digital-projects/digital-bbm/]. Files are page scans/PDF [K]; no EPUB. IIIF not found at any tried path [V for the tried paths, K otherwise].
- **Licence and terms:** no site-wide licence or terms page found. The BBM Digital principles cite open access "preservados os direitos do autor" [S, same page]. One BBM publication (a conservation glossary) is CC BY-NC-SA 4.0 [S], which does not describe the digitised collection. Rights are therefore per item and unstated.
- **Verdict: not buildable today.** Without OAI-PMH, REST or a working feed, the only route is HTML scraping, which the rule forbids. Also no EPUB or HTML text.
- **What it would take:** the BBM IT contact (tic@bbm.usp.br, listed in the OpenSearch description) would have to enable DSpace OAI-PMH (`/oai/request`) or REST, ideally with `dc.rights` populated. Even then it is PDF/page-scan content, so it would need tyba to read PDFs or a page-image path. It is a good candidate for a polite request, since DSpace 6.3 ships OAI-PMH off the shelf.

## 3. BNDigital / Biblioteca Nacional (Brazil)

| Endpoint | Status |
|---|---|
| `https://bndigital.bn.gov.br/` | **403** [V] |
| `https://acervobndigital.bn.gov.br/` | **403** [V] |
| `https://bndigital.bn.gov.br/sobre-a-bndigital/normas-e-padroes/` (fetch tool) | **403** [V] |
| `https://memoria.bn.gov.br/` (Hemeroteca Digital) | 200, a meta-refresh to `/hdb/periodicos.aspx` (ASP.NET HTML) [V] |
| `https://memoria.bn.gov.br/robots.txt` | 404 [V] |
| `https://objdigital.bn.br/` | TLS handshake error ("wrong version number") [V] |

- **Machine-readable:** a search summary of the Normas e Padroes page says "Para interoperar com outros sistemas de bibliotecas digitais a BNDigital aderiu ao protocolo da Iniciativa dos Arquivos Abertos", with MARC as the metadata standard [S]. I could not read the page, and found no endpoint URL, so the OAI-PMH claim is unverified and the base URL unknown. The Hemeroteca (periodicals) is a classic ASP.NET site with no feed found.
- **Formats:** page images and PDFs [K]. No EPUB.
- **Licence and terms:** the same summary says BNDigital offers "apenas documentos em dominio publico ou com autorizacao de publicacao do titular do direito autoral", with an exception for 78 rpm recordings (listening only at the Rio headquarters) [S: https://bndigital.bn.gov.br/sobre-a-bndigital/normas-e-padroes/].
- **Finding:** two of the three hosts answer 403 to an honest User-Agent: automated clients are refused. Recorded, not bypassed.
- **Verdict: not buildable.**
- **What it would take:** the Fundacao Biblioteca Nacional would need to publish the OAI-PMH base URL (it says it supports the protocol) and allow identified clients. Even then, content is scans, so it fits only a page-image or PDF reader.

## 4. Projecto Adamastor (projectoadamastor.org)

| Endpoint | Status |
|---|---|
| `/` (and `www.` redirect) | 200 [V] |
| `/wp-json/wp/v2/` | **200** `application/json` [V] |
| `/wp-json/wp/v2/posts?per_page=1` | 200 [V] |
| `/wp-json/wp/v2/categories?per_page=40` | 200 [V] |
| `/wp-json/wp/v2/types`, `/wp-json/wp/v2/media?per_page=3` | 200 [V] |
| `/feed/` | **200** `application/rss+xml` [V] |
| `/opds` | 404 [V] |
| `/robots.txt` | 200 [V] |
| `/download/a-malta-das-trincheiras-andre-brun/?wpdmdl=5969` (HEAD) | **200**, `content-disposition: attachment; filename="a_malta_das_trincheiras_v1.0.epub"`, `content-length: 130915`, `x-robots-tag: noindex, nofollow` [V] |

- **Machine-readable:** the stock WordPress REST API is open and unauthenticated: posts, categories, media, search (`?search=`), pagination. The category `eBooks` (id 219, 85 posts), `Coleccao Classicos` (213, 65), `Poesia` (218, 17), `Romance` (217, 32), `Contos`, `Teatro` and others give browse facets [V]. Each eBook post carries a title, a cover image (`wp-content/uploads/...jpg`), the body text with credits and the source edition ("Texto-base: ..., Lisboa: Guimaraes & C.a, 1923"), and a link to a WP Download Manager URL (`/download/<slug>/?wpdmdl=<id>`) that serves the EPUB [V]. No OPDS. No structured author field: the author is in the title ("Title - Author") and has to be parsed from it, which is a weakness for metadata quality.
- **Formats:** **EPUB** (and Kobo/Kindle instructions on the post). EPUB is what tyba's book type wants. A 130 KB EPUB downloaded as an attachment with a plain HEAD; I did not fetch the body.
- **Licence and terms:** the project page says the goal is a digital library of "obras literarias em dominio publico ... disponibilizadas de forma gratuita e em formato EPUB, sem qualquer tipo de restricao" [V: https://projectoadamastor.org/sobre-o-projecto/]. A search summary says the homepage also states a Creative Commons licence, version not stated [S]. I found no licence notice on the two eBook posts I read, and no API or automated-client terms page. Caveat: texts are revised and re-spelled to the current orthography with new covers and design, so the edition itself may carry the publisher's rights even though the underlying works are public domain. Needs a written confirmation.
- **robots.txt:** `User-agent: *` disallows only `/wp-admin/`. It separately and explicitly disallows `/` for a long list of AI crawlers, including `ClaudeBot`, `anthropic-ai`, `GPTBot`, `CCBot`, `Google-Extended` and `Applebot-Extended` [V]. A reader app is not a training crawler, but the signal says the maintainers are wary of automated reading; the extension should use a plain identified UA ("tyba/<version>") and not mimic any listed bot.
- **Catalogue size:** 85 eBooks in the `eBooks` category [V]. Small, but the main lusophone classics set in EPUB.
- **Verdict: buildable with caveats.** Everything needed (list, search, metadata, cover, EPUB) is available from the site's own JSON API with no auth.
- **What it would take:** (1) a short email to the maintainers (`projectoadamastor@outlook.com`, on their about page [V]) to confirm the edition licence, permission for an app to fetch the EPUBs, and rate limits; (2) an extension that lists `/wp-json/wp/v2/posts?categories=219`, parses the author from the title and the download URL from the post HTML (the download link is in rendered HTML in the REST response, i.e. reading a field of the API payload, not scraping a page, but it is the weakest link); (3) the tyba book type with EPUB reading. A tidier option is to ask them for a JSON or OPDS catalogue.

## 5. Biblioteca Nacional Digital de Portugal (BND; purl.pt, bndigital.bnportugal.gov.pt, oai.bnportugal.gov.pt)

| Endpoint | Status |
|---|---|
| `https://purl.pt/` | 200, redirects to `/index/geral/PT/index.html` [V] |
| `https://purl.pt/robots.txt` | 200: `User-agent: Googlebot / Allow: /`, then `User-agent: * / Disallow: /` and a long block list including `python-requests` [V] |
| `https://purl.pt/oai/` | 404 [V] |
| `https://bndigital.bnportugal.gov.pt/oai?verb=Identify` | 200, but it is a **different, older repository** ("LimbGallery", `limbgalm.bn.pt`): 7 sets, title-only Dublin Core, no links. Not useful [V] |
| `https://bndigital.bnportugal.gov.pt/robots.txt` | 404 [V] |
| `https://oai.bnportugal.gov.pt/servlet/OAIHandler?verb=Identify` | **200**, "National Library of Portugal", OAI 2.0, gzip, contact `opendatabnp@bnportugal.pt` [V] |
| `...?verb=ListSets` | 200: sets include `bnd`, `manuscritos`, `historiageografia`, `belasartes` [V] |
| `...?verb=ListMetadataFormats` | 200: `oai_dc`, `mods`, `XArq`, `agrisap` at this endpoint; the OpenData page lists `oai_dc | marcxchange | mods | edm | ese` per set [V] |
| `...?verb=ListRecords&metadataPrefix=oai_dc&set=bndlivre_digitalizadas` | 200, full DC records [V] |
| `...?verb=ListIdentifiers&...&from=2026-11-01` | 200 (incremental harvest works) [V] |
| `https://purl.pt/26766/service/media/pdf` (HEAD) | 200 `application/pdf`, 9.2 MB [V] |

- **Machine-readable:** a documented, open OAI-PMH service run by BNP's OpenData programme: "A BNP disponibiliza, atraves do protocolo OAI-PMH ... os conjuntos de dados dos seus varios sistemas de informacao ... Dublin Core/MarXchange, MODS, EDM e ESE" [V: https://opendata.bnportugal.gov.pt/oai-pmh.htm]. Relevant sets: `bndlivre_digitalizadas` (public-domain digitised works, 30,486 records, Aug 2025), `bndlivre` (open-access digitised works and born-digital, 30,632), `bnd` (all digital collection, 44,218), `jornais` (136 digitised newspapers), `iguerramundial`, `eodopen` [V]. Records have title, author, subject with UDC and language code (`78(042), por`), publisher, date, type, and `dc:identifier` entries for the permanent link `https://purl.pt/<n>`, a cover (`/service/media/cover/low`) and a PDF (`/service/media/pdf`) [V]. The language subfield lets an extension filter to `por`.
- **Search:** OAI-PMH has no free-text search. An extension would harvest a set into its own index (not possible in tyba today: no persistent index) or browse by set and date with `from`/`until`, 10 or so records per page via resumption tokens (the first page I read was 10 identifiers; I did not page further). Title search is therefore the weak point; browse by set works.
- **Formats:** **PDF and JPG only** (the purl.pt documentation describes `.jpg` and `.pdf` formats; no result mentioned EPUB [S: https://opendata.bnportugal.gov.pt/ids_persistentes.htm]). Per-page identifiers exist since June 2017 (`purl 31000`) [S]. No IIIF manifest was found in the records [V for the records read]. If page images can be addressed per page, they could in principle fit tyba's "comic" page-image type, but this is **untested** and the images are scans of printed text, not comics; PDF reading in tyba would be the better fit. No EPUB or HTML text.
- **Licence and terms:** metadata is offered as open data through OpenData BNP; I did not find an explicit licence on the pages read (the page does not say CC0 or similar) [V]. `bndlivre_digitalizadas` is defined as "obras digitalizadas em dominio publico" [V], so the content is public domain by BNP's own label. `purl.pt/robots.txt` disallows all bots except Googlebot, and lists `python-requests` by name [V]. The HEAD on the PDF worked, but that does not change the robots signal for the content host. The OAI host is a separate, advertised machine endpoint, with a published contact address. This is a policy question to put to BNP, not one to settle by testing.
- **Verdict: buildable with caveats**, for catalogue browsing plus PDF links; **not** a fit for tyba's EPUB/HTML book reader as it stands.
- **What it would take:** (1) ask OpenData BNP (`opendatabnp@bnportugal.pt`) whether identified apps may download the PDFs from `purl.pt` despite its robots.txt, and what rate is acceptable; (2) tyba needs a PDF (or page-image) reader; (3) an OAI-PMH client in the extension that reads the `bndlivre_digitalizadas` set and filters `dc:language = por`; (4) accept weak search (set and date browse only, or a local harvest). A good second-phase extension once a PDF viewer exists.

## 6. Portuguese coverage already reachable elsewhere

- **pt.wikisource.org** (MediaWiki Action API): 39,697 content pages, 171,104 total pages at survey time [V: `action=query&meta=siteinfo&siprop=statistics`, 200]. Includes Portuguese and Brazilian classics (e.g. Machado de Assis) [K]. EPUB export is awkward and per-page licences vary; needs the Wikimedia User-Agent and rate rules in `sources.md` (P3 there).
- **Project Gutenberg, `languages=pt`:** OPDS feed and Gutendex support a `languages=pt` filter [K]. The one Gutendex request I made **timed out after 25 s** [V], so I got no count; Gutendex is a third-party service anyway (see `sources.md` B). Use the official OPDS/catalog with the language filter, and note the Gutenberg terms about automated tools.
- **Internet Archive, `language:por`:** `advancedsearch.php?q=language:por AND mediatype:texts` returned **213,787** hits [V, 200]. That count includes lending-library and copyrighted items, so the filters in `sources.md` apply (collection, `licenseurl`, drop `access-restricted-item:true`). Many Brazilian public-domain scans (including BBM-like and Brasiliana material) are likely here, with EPUB and plain text derivatives [K].
- **Open Library:** its `ebook_access=public` filter plus `language:por` covers public-domain Portuguese editions that overlap with Internet Archive [K].

## Ranked recommendation

1. **Internet Archive (curated, public-domain filter, `language:por`).** Already P1 in `sources.md`, open API with a documented User-Agent rule, and the largest Portuguese collection reachable under the rule, with EPUB/text derivatives. Add a Portuguese preset rather than a new extension.
2. **Project Gutenberg, language `pt`, through the generic OPDS extension.** No new work beyond a preset; small Portuguese set but clean EPUBs.
3. **Projecto Adamastor** as its own small extension. It is the only Portuguese-language source found that offers an open JSON API **and** EPUB, but first get the maintainers' written OK (edition licence, AI-crawler wariness, rate) and decide how to parse the author from the title.
4. **BND Portugal via OAI-PMH**, after tyba has a PDF reader and BNP has answered the robots/permission question. Largest legitimate Portuguese-language public-domain source with a real feed, but PDF-only and poor search.
5. **pt.wikisource** (P3 already): use when the Wikisource extension exists; cover Machado de Assis and similar.
6. **Dominio Publico, BNDigital, BBM**: not buildable now. Send a short request to each (MEC portal contact; Fundacao Biblioteca Nacional; `tic@bbm.usp.br` for BBM, where enabling the stock DSpace OAI-PMH is a configuration change). Revisit if a feed is published. Do not scrape or work around the blocks.

## Gaps and things not checked

- Dominio Publico and BNDigital contents and terms could not be read at all (403); their rows rest on search summaries and prior knowledge.
- Adamastor: licence version, the author field, and whether the download URL works without a cookie on a plain GET were not tested (HEAD only).
- BND: no explicit open-data licence found on the pages read; the number of records per OAI page and total harvest cost were not measured; per-page IIIF or image URLs were not tested.
- BBM: only the standard DSpace 6 paths were tried; I did not probe for a relocated OAI or REST endpoint.
