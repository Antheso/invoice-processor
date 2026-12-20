import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listInboxPdfs, readInboxPdf } from "./inbox.ts";

let root: string;
let inbox: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "inbox-"));
  inbox = path.join(root, "inbox");
  mkdirSync(inbox);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("listInboxPdfs", () => {
  it("lists the PDFs directly inside the folder, sorted by file name", () => {
    for (const name of ["inv-010.pdf", "inv-002.pdf", "inv-001.PDF", "notes.txt"]) {
      writeFileSync(path.join(inbox, name), "%PDF-");
    }
    mkdirSync(path.join(inbox, "nested.pdf"));
    mkdirSync(path.join(inbox, "sub"));
    writeFileSync(path.join(inbox, "sub", "inv-003.pdf"), "%PDF-");

    expect(listInboxPdfs(inbox)).toEqual(["inv-001.PDF", "inv-002.pdf", "inv-010.pdf"]);
  });

  it("ignores symlinks, even to PDFs", () => {
    writeFileSync(path.join(root, "outside.pdf"), "%PDF-");
    symlinkSync(path.join(root, "outside.pdf"), path.join(inbox, "link.pdf"));
    expect(listInboxPdfs(inbox)).toEqual([]);
  });
});

describe("readInboxPdf", () => {
  it("reads a PDF in the folder", () => {
    writeFileSync(path.join(inbox, "inv-001.pdf"), "%PDF-1.7");
    expect(Buffer.from(readInboxPdf(inbox, "inv-001.pdf")).toString()).toBe("%PDF-1.7");
  });

  it.each(["../outside.pdf", "sub/inv.pdf", "/etc/passwd.pdf", "..", "notes.txt"])(
    "refuses the file name %s",
    (name) => {
      writeFileSync(path.join(root, "outside.pdf"), "%PDF-");
      expect(() => readInboxPdf(inbox, name)).toThrow(/not a PDF in the inbox/);
    },
  );

  it("refuses a symlink that points outside the folder", () => {
    writeFileSync(path.join(root, "outside.pdf"), "%PDF-");
    symlinkSync(path.join(root, "outside.pdf"), path.join(inbox, "link.pdf"));
    expect(() => readInboxPdf(inbox, "link.pdf")).toThrow(/not a PDF in the inbox/);
  });
});
