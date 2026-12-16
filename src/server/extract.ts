// Text extraction for lesson attachments used as AI sources.
// Supported: PDF (text layer), DOCX, ODT, PPTX, TXT. Legacy binary formats
// (.doc/.ppt/.odp) and scanned PDFs are reported as non-extractible instead of
// silently contributing garbage.

import { unzipSync } from "fflate";
import { extractText as unpdfExtract, getDocumentProxy } from "unpdf";
import { AI_EXTRACTABLE_EXT, attachmentExt, isExtractableExt } from "@/lib/constants";

export { AI_EXTRACTABLE_EXT, isExtractableExt };

export interface ExtractResult {
  text: string;
  error?: string;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** Turns an Office XML part into plain text: block tags become newlines, everything else is stripped. */
function xmlToText(xml: string, blockTags: string[]): string {
  let s = xml;
  for (const t of blockTags) s = s.replace(new RegExp(`<\\/?${t}(?:\\s[^>]*)?/?>`, "g"), "\n");
  s = s.replace(/<[^>]+>/g, "");
  s = decodeEntities(s);
  s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ");
  return s.trim();
}

function extractZipText(u8: Uint8Array, pick: (files: Record<string, Uint8Array>) => Uint8Array[], blockTags: string[]): ExtractResult {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(u8);
  } catch {
    return { text: "", error: "archive illisible ou corrompue" };
  }
  const parts = pick(files);
  if (parts.length === 0) return { text: "", error: "contenu introuvable dans le document" };
  return { text: parts.map((xml) => xmlToText(Buffer.from(xml).toString("utf8"), blockTags)).join("\n\n") };
}

async function pdfToText(buf: Buffer): Promise<ExtractResult> {
  try {
    const proxy = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await unpdfExtract(proxy, { mergePages: true });
    const t = (Array.isArray(text) ? text.join("\n") : String(text)).replace(/\u0000/g, "").trim();
    if (t.length < 20) return { text: "", error: "aucun texte extractible (PDF probablement scanné)" };
    return { text: t };
  } catch {
    return { text: "", error: "PDF illisible ou corrompu" };
  }
}

/** Best-effort plain-text extraction. Never throws: failures carry a French reason. */
export async function extractAttachmentText(buffer: Buffer, nom: string): Promise<ExtractResult> {
  const ext = attachmentExt(nom);
  if (buffer.length === 0) return { text: "", error: "fichier vide" };
  switch (ext) {
    case "txt":
      return { text: buffer.toString("utf8").replace(/^\uFEFF/, "").trim() };
    case "pdf":
      return pdfToText(buffer);
    case "docx":
      return extractZipText(
        new Uint8Array(buffer),
        (f) => (f["word/document.xml"] ? [f["word/document.xml"]] : []),
        ["w:p", "w:br"]
      );
    case "odt":
      return extractZipText(
        new Uint8Array(buffer),
        (f) => (f["content.xml"] ? [f["content.xml"]] : []),
        ["text:p", "text:h", "text:line-break"]
      );
    case "pptx": {
      const res = extractZipText(
        new Uint8Array(buffer),
        (f) =>
          Object.keys(f)
            .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
            .sort((a, b) => parseInt(a.match(/\d+/)![0], 10) - parseInt(b.match(/\d+/)![0], 10))
            .map((k) => f[k]),
        ["a:p", "a:br"]
      );
      return res;
    }
    case "doc":
    case "ppt":
    case "odp":
      return { text: "", error: "format binaire non extractible — convertissez en .docx/.pptx/.odp" };
    default:
      return { text: "", error: "format non pris en charge" };
  }
}
