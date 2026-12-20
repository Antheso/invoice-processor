import { closeSync, constants, fstatSync, openSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const isPdfName = (name: string) => name.toLowerCase().endsWith(".pdf");

/**
 * The PDFs directly inside the inbox folder, sorted by file name (code-unit
 * order, so runs are deterministic). Subfolders and symlinks are ignored.
 */
export function listInboxPdfs(inboxDir: string): string[] {
  return readdirSync(inboxDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isPdfName(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Reads one PDF from the inbox by file name. The name must be a plain file
 * name (no separators, no `..`) of a regular file in the folder; symlinks are
 * refused, so nothing outside the folder can be read.
 */
export function readInboxPdf(inboxDir: string, fileName: string): Uint8Array {
  const refuse = (): never => {
    throw new Error(`${JSON.stringify(fileName)} is not a PDF in the inbox`);
  };
  if (
    fileName !== path.basename(fileName) ||
    fileName.includes("/") ||
    fileName.includes("\\") ||
    fileName === "." ||
    fileName === ".." ||
    !isPdfName(fileName)
  ) {
    refuse();
  }

  let fd: number;
  try {
    // O_NOFOLLOW: opening a symlink fails instead of following it.
    fd = openSync(path.join(inboxDir, fileName), constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return refuse();
  }
  try {
    if (!fstatSync(fd).isFile()) refuse();
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}
