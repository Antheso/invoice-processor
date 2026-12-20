/** Test helpers: throwaway folders and git repos, removed when the test file ends. */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";

const dirs = [];
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** An empty folder under the system's temp folder. */
export function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "risk-map-"));
  dirs.push(dir);
  return dir;
}

export const git = (cwd, ...args) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd,
    encoding: "utf8",
  });

export function write(dir, files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

/** A git repo with `committed` in its first commit on `main` and `untracked` left untracked. */
export function makeRepo(committed, untracked = {}) {
  const dir = tempDir();
  git(dir, "init", "-q", "-b", "main");
  write(dir, committed);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "--allow-empty", "-m", "first");
  write(dir, untracked);
  return dir;
}
