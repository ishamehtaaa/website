import type { ReactNode } from "react";

// A small, safe slice of markdown for thoughts, rendered straight to React
// elements (no HTML strings, so nothing in a post can inject markup).
//
// Blocks, separated by blank lines:
//   # / ## / ###  headings          - item / * item   bullet list
//   > quote                         1. item           numbered list
//   ``` … ```     code block        ---               divider
//   ![alt](https://…)  on its own line: an image
// Inline: **bold**, *italic*, `code`, [text](url), and bare https:// links.

type Block =
  | { kind: "p" | "quote"; text: string }
  | { kind: "h"; level: 2 | 3 | 4; text: string }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "code"; text: string }
  | { kind: "img"; alt: string; src: string }
  | { kind: "hr" };

const BULLET = /^\s*[-*]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;
const IMAGE = /^!\[([^\]]*)\]\((\S+?)\)$/;

// Links and images may only point at the web, an email, or this site.
export function safeUrl(raw: string): string | null {
  if (/^\/(?![/\\])/.test(raw) || raw.startsWith("#")) return raw;
  try {
    const url = new URL(raw);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i++;
      continue;
    }
    if (trimmed.startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) code.push(lines[i++]);
      i++; // closing fence (or end of text)
      blocks.push({ kind: "code", text: code.join("\n") });
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (heading) {
      blocks.push({ kind: "h", level: (heading[1].length + 1) as 2 | 3 | 4, text: heading[2] });
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push({ kind: "hr" });
      i++;
      continue;
    }
    const image = IMAGE.exec(trimmed);
    if (image && safeUrl(image[2])) {
      blocks.push({ kind: "img", alt: image[1], src: safeUrl(image[2])! });
      i++;
      continue;
    }
    const list = BULLET.test(line) ? ("ul" as const) : NUMBER.test(line) ? ("ol" as const) : null;
    if (list) {
      const marker = list === "ul" ? BULLET : NUMBER;
      const items: string[] = [];
      while (i < lines.length && lines[i].trim()) {
        if (marker.test(lines[i])) items.push(lines[i].replace(marker, ""));
        else if (startsBlock(lines[i])) break;
        else items[items.length - 1] += "\n" + lines[i].trim(); // a wrapped item
        i++;
      }
      blocks.push({ kind: list, items });
      continue;
    }
    if (trimmed.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) quote.push(lines[i++].trim().replace(/^>\s?/, ""));
      blocks.push({ kind: "quote", text: quote.join("\n") });
      continue;
    }
    // a paragraph runs until a blank line or the start of another block
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !(para.length && startsBlock(lines[i]))) para.push(lines[i++]);
    blocks.push({ kind: "p", text: para.join("\n") });
  }
  return blocks;
}

const startsBlock = (line: string) => {
  const s = line.trim();
  return s.startsWith("```") || /^#{1,3}\s/.test(s) || s.startsWith(">") || BULLET.test(line) || NUMBER.test(line);
};

// **bold**, *italic*, `code`, [text](url), bare links; newlines become <br>.
const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|_[^_\n]+_|\[[^\]\n]+\]\([^)\s]+\)|https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]|\n)/;

function inline(text: string, key = ""): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    const k = `${key}${i}`;
    if (i % 2 === 0) return part;
    if (part === "\n") return <br key={k} />;
    if (part.startsWith("`")) return <code key={k}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**")) return <strong key={k}>{inline(part.slice(2, -2), k)}</strong>;
    if (part.startsWith("*") || part.startsWith("_")) return <em key={k}>{inline(part.slice(1, -1), k)}</em>;
    if (part.startsWith("[")) {
      const [, label, href] = /^\[([^\]]+)\]\((\S+)\)$/.exec(part)!;
      const url = safeUrl(href);
      return url ? <a key={k} href={url}>{inline(label, k)}</a> : part;
    }
    const url = safeUrl(part);
    return url ? <a key={k} href={url}>{part}</a> : part;
  });
}

export function Markup({ text }: { text: string }) {
  return parseBlocks(text).map((block, i) => {
    switch (block.kind) {
      case "p": return <p key={i}>{inline(block.text)}</p>;
      case "quote": return <blockquote key={i}><p>{inline(block.text)}</p></blockquote>;
      case "h": {
        const H = `h${block.level}` as const;
        return <H key={i}>{inline(block.text)}</H>;
      }
      case "ul": return <ul key={i}>{block.items.map((item, j) => <li key={j}>{inline(item)}</li>)}</ul>;
      case "ol": return <ol key={i}>{block.items.map((item, j) => <li key={j}>{inline(item)}</li>)}</ol>;
      case "code": return <pre key={i}><code>{block.text}</code></pre>;
      case "img": return <img key={i} src={block.src} alt={block.alt} loading="lazy" />;
      case "hr": return <hr key={i} />;
    }
  });
}

// The first bit of a post as plain text, for the list and link previews.
export function excerpt(text: string, max = 200): string {
  const plain = parseBlocks(text)
    .flatMap(b => (b.kind === "p" ? [b.text] : []))
    .map(text => text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "").replace(/\s+/g, " "))
    .join(" ")
    .trim();
  return plain.length > max ? plain.slice(0, max).replace(/\s+\S*$/, "") + "…" : plain;
}
