// Shared HTML-to-text sanitizer. Extensions bundle this; it is not a host API.
// A real tag starts with '<', an optional '/', then a letter, '!' or '?'. Text such as
// "I <3 cats", "a < b" and "1 > 0" is kept. Nested leftovers ("<scr<script>ipt>") are
// stripped until the text stops changing, so a removal cannot rebuild a tag.

const TAG = /<!--[\s\S]*?-->|<\/?[A-Za-z!?][^<>]*>/g;

/** Drop real tags and comments; keep lone '<' and '>' that are not part of a tag. */
export function stripTags(s: string): string {
  let text = s;
  for (let prev = ""; prev !== text; ) {
    prev = text;
    text = text.replace(TAG, "");
  }
  return text;
}
