// Shared cleaned OCR reader for Internet Archive DjVuTXT. Extensions bundle this; it is not a host API.

interface OcrParagraph { text: string; singleLine: boolean }

function joinOcrLines(before: string, after: string): string {
  return before.endsWith("-") && /^\p{Ll}/u.test(after) ? before.slice(0, -1) + after : before + " " + after;
}

function ocrParagraph(raw: string): OcrParagraph {
  const lines = raw.trim().split("\n").map((line) => line.trim());
  const text = lines.reduce(joinOcrLines)
    .replace(/\s+/g, " ")
    .replace(/ +([,.;:!?)\]])/g, "$1")
    .replace(/([(\[]) +/g, "$1")
    .replace(/^(["“]) +| +(["”])$/g, "$1$2")
    .trim();
  return { text, singleLine: lines.length === 1 };
}

function readableOcrParagraph(text: string): boolean {
  if (!text || /^[\divxlcdm]+\.?$/i.test(text.replace(/ /g, "")) || /digitized by|archive\.org\/details/i.test(text)) return false;
  const tokens = text.split(" ");
  if (tokens.length <= 2) return /\p{L}{2}/u.test(text);
  const wordLike = /^["'“‘(\[{]*\p{L}{2}[\p{L}'’-]*[,.;:!?…"'”’)\]}]*$/u;
  return tokens.filter((token) => wordLike.test(token)).length * 2 >= tokens.length;
}

function runningHeadKey(paragraph: OcrParagraph | undefined): string {
  if (!paragraph?.singleLine || paragraph.text.length > 60) return "";
  // why: OCR reads a page number as "lo" or "I9" and roman numerals number the front matter, so an edge token like that is not part of the head
  return paragraph.text.replace(/^[\dlIoOS|ivxlcIVXLC]{1,5}\.?\s+|\s+[\dlIoOS|ivxlcIVXLC]{1,5}\.?$/g, "").replace(/\d/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** Turn Archive DjVuTXT into simple HTML the reader can show. */
export function ocrHtml(text: string): string {
  const pages = text.replace(/\r\n/g, "\n").replace(/\f/g, "").split(/\n{3,}/)
    .map((page) => page.split("\n\n").map(ocrParagraph));
  // why: a head can only be recognised as repeated after seeing the later pages
  const headCounts = new Map<string, number>();
  for (const [first] of pages) {
    const key = runningHeadKey(first);
    if (key) headCounts.set(key, (headCounts.get(key) ?? 0) + 1);
  }

  const paragraphs: OcrParagraph[] = [];
  let previous: OcrParagraph | undefined;
  for (const page of pages) {
    const [head] = page;
    const key = runningHeadKey(head);
    const dropHead = key && (/^\d+\s+\S|\S\s+\d+$/.test(head.text) || (headCounts.get(key) ?? 0) >= 3);
    const kept = (dropHead ? page.slice(1) : page).filter(({ text }) => readableOcrParagraph(text));
    const first = kept[0];
    if (first && previous && !/[.!?:"')\]”’]$/.test(previous.text) &&
        (/^\p{Ll}/u.test(first.text) || previous.text.endsWith("-"))) {
      previous.text = joinOcrLines(previous.text, first.text);
      previous.singleLine = false;
      kept.shift();
    }
    for (const paragraph of kept) paragraphs.push(paragraph);
    // why: a blank or plate page between two halves of a paragraph keeps the join
    previous = kept[kept.length - 1] ?? previous;
  }

  return paragraphs.map(({ text, singleLine }) => {
    const allCaps = singleLine && /\p{L}.*\p{L}/u.test(text) && !/\p{Ll}/u.test(text);
    const chapter = /^(chapter|book|part|canto|act|scene|section)\s+([\divxlc]+|[a-z]+)\b/i.test(text);
    // why: one-word lines such as "AND" or "PAGE" on a title page, and contents lines ending in a page number, are not headings
    const heading = text.length <= 80 && (allCaps || chapter) && (text.match(/\p{L}/gu) ?? []).length >= 4 && !/\s\d+$/.test(text) && !/^page\.?$/i.test(text);
    const tag = heading ? "h2" : "p";
    const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    return `<${tag}>${escaped}</${tag}>`;
  }).join("\n");
}
