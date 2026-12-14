import { describe, expect, it } from "vitest";
import { DocumentError, extractDocumentText } from "@/lib/ai/document-text";

function storedZip(files: Array<{ name: string; content: string }>): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const data = Buffer.from(file.content, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += local.length + name.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

describe("document text extraction", () => {
  it("extracts UTF-8 TXT and rejects binary content", () => {
    const result = extractDocumentText({
      bytes: Buffer.from("Organization: Acme\nAcme invites proposals for ERP implementation."),
      filename: "rfp.txt",
      mime: "text/plain",
    });
    expect(result.format).toBe("txt");
    expect(result.text).toContain("Acme invites proposals");
    expect(() =>
      extractDocumentText({ bytes: Buffer.from([0, 1, 2, 3, 255, 254]), filename: "x.txt" })
    ).toThrow(DocumentError);
  });

  it("extracts paragraphs from DOCX and ignores unrelated archive entries", () => {
    const zip = storedZip([
      { name: "word/document.xml", content: "<w:document><w:body><w:p><w:r><w:t>Organization: Acme Ltd</w:t></w:r></w:p><w:p><w:r><w:t>Acme invites proposals for ERP &amp; inventory.</w:t></w:r></w:p></w:body></w:document>" },
      { name: "../evil.txt", content: "ignored" },
    ]);
    const result = extractDocumentText({ bytes: zip, filename: "rfp.docx" });
    expect(result.format).toBe("docx");
    expect(result.text).toContain("Organization: Acme Ltd");
    expect(result.text).toContain("ERP & inventory");
    expect(result.text).not.toContain("ignored");
  });

  it("extracts text operators from a text-based PDF", () => {
    const pdf = Buffer.from(
      "%PDF-1.4\n1 0 obj << /Length 120 >>\nstream\nBT /F1 12 Tf (Organization: Acme Ltd) Tj T* (Acme invites proposals for ERP implementation.) Tj ET\nendstream\nendobj\n%%EOF",
      "latin1"
    );
    const result = extractDocumentText({ bytes: pdf, filename: "rfp.pdf" });
    expect(result.format).toBe("pdf");
    expect(result.text).toContain("Acme invites proposals");
  });

  it("reports scanned/empty PDFs honestly instead of inventing text", () => {
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj << /Length 10 >>\nstream\n\x00\x01\x02\nendstream\n%%EOF", "latin1");
    const result = extractDocumentText({ bytes: pdf, filename: "scan.pdf" });
    expect(result.text).toBe("");
    expect(result.warnings.join(" ")).toMatch(/scanned|image-only|OCR/i);
  });

  it("rejects unsupported files and oversized documents", () => {
    expect(() =>
      extractDocumentText({ bytes: Buffer.from("<html></html>"), filename: "page.html" })
    ).toThrow(/PDF, DOCX or TXT/);
    expect(() =>
      extractDocumentText({
        bytes: Buffer.alloc(5 * 1024 * 1024 + 1, 65),
        filename: "big.txt",
      })
    ).toThrow(/5 MB/);
  });
});
