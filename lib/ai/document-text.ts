import { inflateRawSync } from "node:zlib";

/**
 * Dependency-free document text extraction for Evidence Auto-Fill.
 *
 * Supports UTF-8 text, DOCX (ZIP + word/document.xml) and text-based PDFs.
 * Limits are enforced before parsing to avoid ZIP bombs and oversized inputs.
 * Image-only/scanned PDFs are reported honestly instead of inventing text.
 */

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
export const MAX_EXTRACTED_CHARS = 50_000;
const MAX_ZIP_ENTRIES = 200;
const MAX_ZIP_TEXT_BYTES = 4 * 1024 * 1024;

export type DocumentFormat = "txt" | "docx" | "pdf";

export interface DocumentText {
  text: string;
  format: DocumentFormat;
  warnings: string[];
}

export class DocumentError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function cleanText(value: string): string {
  return value
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodeText(bytes: Buffer): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new DocumentError("UNREADABLE", "The text file is not valid UTF-8.");
  }
  const control = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFD]/g, "").length;
  if (text.length > 0 && control / text.length < 0.9) {
    throw new DocumentError("UNREADABLE", "The file does not look like readable text.");
  }
  return cleanText(text);
}

function u16(bytes: Buffer, offset: number) {
  return offset + 2 <= bytes.length ? bytes.readUInt16LE(offset) : null;
}
function u32(bytes: Buffer, offset: number) {
  return offset + 4 <= bytes.length ? bytes.readUInt32LE(offset) : null;
}

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

/** Minimal central-directory reader (no ZIP64, no encryption). */
function readZipEntries(bytes: Buffer): ZipEntry[] {
  const min = Math.max(0, bytes.length - 65_557);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= min; i--) {
    if (u32(bytes, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new DocumentError("INVALID_DOCX", "The DOCX archive is incomplete.");
  const count = u16(bytes, eocd + 10) ?? 0;
  const directoryOffset = u32(bytes, eocd + 16);
  if (!count || directoryOffset === null) {
    throw new DocumentError("INVALID_DOCX", "The DOCX archive is empty.");
  }
  if (count > MAX_ZIP_ENTRIES) {
    throw new DocumentError("TOO_LARGE", "The DOCX archive contains too many entries.");
  }
  const entries: ZipEntry[] = [];
  let offset = directoryOffset;
  for (let index = 0; index < count; index++) {
    if (u32(bytes, offset) !== 0x02014b50) break;
    const method = u16(bytes, offset + 10) ?? 0;
    const compressedSize = u32(bytes, offset + 20) ?? 0;
    const uncompressedSize = u32(bytes, offset + 24) ?? 0;
    const nameLength = u16(bytes, offset + 28) ?? 0;
    const extraLength = u16(bytes, offset + 30) ?? 0;
    const commentLength = u16(bytes, offset + 32) ?? 0;
    const localOffset = u32(bytes, offset + 42) ?? 0;
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    if (name) {
      entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function readZipEntry(bytes: Buffer, entry: ZipEntry): Buffer {
  if (entry.uncompressedSize > MAX_ZIP_TEXT_BYTES) {
    throw new DocumentError("TOO_LARGE", "The document text is too large to process.");
  }
  if (u32(bytes, entry.localOffset) !== 0x04034b50) {
    throw new DocumentError("INVALID_DOCX", "The DOCX entry is malformed.");
  }
  const nameLength = u16(bytes, entry.localOffset + 26) ?? 0;
  const extraLength = u16(bytes, entry.localOffset + 28) ?? 0;
  const start = entry.localOffset + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > bytes.length) throw new DocumentError("INVALID_DOCX", "The DOCX entry is truncated.");
  const data = bytes.subarray(start, end);
  if (entry.method === 0) return data;
  if (entry.method === 8) {
    try {
      const output = inflateRawSync(data, { maxOutputLength: MAX_ZIP_TEXT_BYTES });
      if (output.length > MAX_ZIP_TEXT_BYTES) {
        throw new DocumentError("TOO_LARGE", "The document text is too large to process.");
      }
      return output;
    } catch (error) {
      if (error instanceof DocumentError) throw error;
      throw new DocumentError("INVALID_DOCX", "The DOCX entry could not be decompressed.");
    }
  }
  throw new DocumentError("UNSUPPORTED", "The DOCX archive uses unsupported compression.");
}

function decodeXml(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function docxXmlToText(xml: string): string {
  return decodeXml(
    xml
      .replace(/<w:tab\b[^>]*\/>/gi, "\t")
      .replace(/<w:br\b[^>]*\/>/gi, "\n")
      .replace(/<\/w:p>/gi, "\n")
      .replace(/<\/w:tr>/gi, "\n")
      .replace(/<[^>]+>/g, "")
  );
}

function extractDocx(bytes: Buffer): string {
  const entries = readZipEntries(bytes);
  const document = entries.find((entry) => entry.name === "word/document.xml");
  if (!document) throw new DocumentError("INVALID_DOCX", "This file is not a Word document.");
  return cleanText(docxXmlToText(readZipEntry(bytes, document).toString("utf8")));
}

function decodePdfString(value: string): string {
  return value
    .replace(/\\([nrtbf()\\])/g, (_, ch: string) => {
      const map: Record<string, string> = { n: "\n", r: "\n", t: "\t", b: "", f: "", "(": "(", ")": ")", "\\": "\\" };
      return map[ch] ?? ch;
    })
    .replace(/\\([0-7]{1,3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8)));
}

/** Text operators only - enough for text-based PDFs; never OCR. */
function pdfContentToText(content: string): string {
  let output = "";
  const tokens =
    /\((?:\\.|[^\\()])*\)\s*Tj|\[(?:[\s\S]*?)\]\s*TJ|(?:T\*|Td|TD|ET)\b|<([0-9a-fA-F\s]+)>\s*Tj/g;
  let match: RegExpExecArray | null;
  while ((match = tokens.exec(content))) {
    const token = match[0];
    if (/^[\[(]/.test(token)) {
      const strings = token.match(/\((?:\\.|[^\\()])*\)/g) ?? [];
      output += strings.map((part) => decodePdfString(part.slice(1, -1))).join("");
      if (/\bTj\b/.test(token) || /\bTJ\b/.test(token)) output += " ";
    } else if (/<\s*[0-9a-fA-F\s]+>\s*Tj/.test(token)) {
      const hex = (match[1] ?? "").replace(/\s+/g, "");
      try {
        output += Buffer.from(hex, "hex").toString("utf8") + " ";
      } catch {
        /* ignore malformed hex strings */
      }
    } else {
      output += "\n";
    }
  }
  return cleanText(output.replace(/[ \t]{2,}/g, " "));
}

function extractPdf(bytes: Buffer): { text: string; warnings: string[] } {
  const raw = bytes.toString("latin1");
  const chunks: string[] = [];
  let index = 0;
  while ((index = raw.indexOf("stream", index)) >= 0) {
    let start = index + 6;
    if (raw[start] === "\r") start++;
    if (raw[start] === "\n") start++;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    const dictionary = raw.slice(Math.max(0, index - 500), index);
    let stream = Buffer.from(raw.slice(start, end), "latin1");
    if (/\/FlateDecode/.test(dictionary)) {
      try {
        stream = inflateRawSync(stream, { maxOutputLength: MAX_ZIP_TEXT_BYTES });
      } catch {
        index = end + 9;
        continue;
      }
    }
    const content = stream.toString("latin1");
    if (/\bBT\b/.test(content)) chunks.push(pdfContentToText(content));
    index = end + 9;
  }
  const text = cleanText(chunks.filter(Boolean).join("\n"));
  const warnings: string[] = [];
  if (!text) {
    warnings.push(
      "No embedded text was found. The PDF may be scanned or image-only; OCR is not available, so enter facts manually."
    );
  }
  return { text, warnings };
}

export function detectFormat(filename: string, mime: string | null | undefined, bytes: Buffer): DocumentFormat {
  const name = filename.toLowerCase();
  const type = String(mime ?? "").toLowerCase();
  if (bytes.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (bytes.subarray(0, 2).toString("latin1") === "PK") return "docx";
  if (name.endsWith(".pdf") || type === "application/pdf") return "pdf";
  if (name.endsWith(".docx")) return "docx";
  if (name.endsWith(".txt") || type.startsWith("text/")) return "txt";
  throw new DocumentError("UNSUPPORTED", "Upload a PDF, DOCX or TXT file.");
}

export function extractDocumentText(params: {
  bytes: Buffer;
  filename: string;
  mime?: string | null;
}): DocumentText {
  const { bytes, filename, mime } = params;
  if (!bytes.length) throw new DocumentError("EMPTY", "The uploaded file is empty.");
  if (bytes.length > MAX_DOCUMENT_BYTES) {
    throw new DocumentError("TOO_LARGE", "Documents must be 5 MB or smaller.");
  }
  const format = detectFormat(filename, mime, bytes);
  const warnings: string[] = [];
  let text = "";
  if (format === "txt") text = decodeText(bytes);
  if (format === "docx") text = extractDocx(bytes);
  if (format === "pdf") {
    const result = extractPdf(bytes);
    text = result.text;
    warnings.push(...result.warnings);
  }
  text = cleanText(text).slice(0, MAX_EXTRACTED_CHARS);
  if (!text && !warnings.length) {
    throw new DocumentError("NO_TEXT", "No readable text could be extracted from this document.");
  }
  if (text && text.length < 20) {
    throw new DocumentError("TOO_SHORT", "The document is too short to contain a usable requirement.");
  }
  if (text && !/%PDF-/.test(text.slice(0, 8))) {
    warnings.push("Text was extracted automatically; verify every field against the original document.");
  }
  return { text, format, warnings };
}
