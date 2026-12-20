#!/usr/bin/env node
/**
 * Reads RISK-MAP.md and tells which zone each file is in: red, green or
 * unmapped. Only Node's built-ins, so it runs in any repo with Node 24.
 *
 * Usage, from anywhere in the repo:
 *   node classify.mjs --all              every file git tracks or would track
 *   node classify.mjs --base <ref>       files changed since the merge base with <ref>,
 *                                        uncommitted, untracked and deleted ones included,
 *                                        each with its status (added, modified, deleted)
 *   node classify.mjs <file>...          the given files
 * Options: --check (exit 1 if a file that still exists is unmapped), --json,
 * --map <path> (read another map, e.g. a draft).
 * A map that breaks the format exits 2.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { join, matchesGlob, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SECTIONS = { "red zone": "red", "green zone": "green", "red triggers": "triggers" };

/** The text between backticks on a line, e.g. the globs of a `Paths:` line. */
const quoted = (text) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]);

/**
 * Parses the map's Markdown: its red and green entries (name, globs, why,
 * invariants), its red triggers and its settings lines.
 */
export function parseMap(text) {
  const map = {
    red: [],
    green: [],
    triggers: [],
    riskReview: { model: "opus", effort: "max" },
    redShareLimit: 25,
  };
  let section = null;
  let entry = null;
  let inInvariants = false;
  for (const line of text.split("\n")) {
    const review = line.match(/^Risk review:\s*([\w.-]+)\s*,\s*([\w-]+)\s*$/i);
    if (review) map.riskReview = { model: review[1], effort: review[2] };
    const limit = line.match(/^Red share limit:\s*(\d+)\s*%\s*$/i);
    if (limit) map.redShareLimit = Number(limit[1]);

    const sectionHeading = line.match(/^## (.+?)\s*$/);
    if (sectionHeading) {
      section = SECTIONS[sectionHeading[1].toLowerCase()] ?? null;
      entry = null;
      continue;
    }
    if (section === "triggers") {
      const trigger = line.match(/^- \*\*(.+?)\*\*[,:]?\s*(.*)$/);
      if (trigger) map.triggers.push({ name: trigger[1], check: trigger[2] });
      continue;
    }
    if (!section) continue;
    const entryHeading = line.match(/^### (.+?)\s*$/);
    if (entryHeading) {
      entry = { name: entryHeading[1], paths: [], why: "", invariants: [] };
      map[section].push(entry);
      continue;
    }
    if (!entry) continue;
    const field = line.match(/^- (Paths|Why|Invariants):\s*(.*)$/);
    if (field) {
      inInvariants = field[1] === "Invariants";
      if (field[1] === "Paths") entry.paths.push(...quoted(field[2]));
      if (field[1] === "Why") entry.why = field[2];
      continue;
    }
    const invariant = line.match(/^\s+- (.+?)\s*$/);
    if (invariant && inInvariants) entry.invariants.push(invariant[1]);
  }
  checkMap(map);
  return map;
}

/** Thrown for a map that breaks the format. */
export class MapError extends Error {
  name = "MapError";
}

const MAX_TRIGGERS = 5;

function checkMap(map) {
  for (const entry of [...map.red, ...map.green]) {
    if (entry.paths.length === 0) throw new MapError(`RISK-MAP.md: "${entry.name}" has no paths.`);
  }
  for (const entry of map.red) {
    if (entry.invariants.length === 0) {
      throw new MapError(`RISK-MAP.md: red entry "${entry.name}" has no invariants.`);
    }
  }
  if (map.triggers.length > MAX_TRIGGERS) {
    throw new MapError(
      `RISK-MAP.md: at most ${MAX_TRIGGERS} red triggers, found ${map.triggers.length}.`,
    );
  }
}

const matches = (entry, path) => entry.paths.some((glob) => matchesGlob(path, glob));

/** The zone of one repo-relative path, and the entries that put it there. */
export function classify(map, path) {
  for (const zone of ["red", "green"]) {
    const entries = map[zone].filter((entry) => matches(entry, path));
    if (entries.length > 0) return { zone, entries };
  }
  return { zone: "unmapped", entries: [] };
}

const lines = (output) => output.split("\n").filter(Boolean);

const STATUS = { A: "added", D: "deleted" };

/**
 * The files of the repo at `root` that a run covers, repo-relative, sorted.
 * With `--base`, each also has a status: a deleted file is still a change to
 * its zone, and a move is a deletion plus an addition (no rename detection),
 * so red code moved into a green folder shows on both sides.
 */
function filesToClassify(root, options) {
  const git = (...args) => lines(execFileSync("git", args, { cwd: root, encoding: "utf8" }));
  const untracked = () => git("ls-files", "--others", "--exclude-standard");
  let files;
  if (options.all)
    files = [...git("ls-files", "--cached"), ...untracked()].map((path) => ({ path }));
  else if (options.base) {
    files = [
      ...git("diff", "--name-status", "--no-renames", "--merge-base", options.base).map((line) => {
        const [code, path] = line.split("\t");
        return { path, status: STATUS[code[0]] ?? "modified" };
      }),
      ...untracked().map((path) => ({ path, status: "added" })),
    ];
  } else files = options.files.map((file) => ({ path: relative(root, resolve(file)) }));
  const byPath = new Map(files.map((file) => [file.path, file]));
  return [...byPath.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

function parseArgs(argv) {
  const options = { all: false, base: null, check: false, json: false, map: null, files: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--all") options.all = true;
    else if (arg === "--check") options.check = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--base") options.base = argv[++i];
    else if (arg === "--map") options.map = argv[++i];
    else options.files.push(arg);
  }
  return options;
}

/** Code files, by extension; config, docs and data don't count towards the red share. */
const SOURCE_FILE =
  /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|go|rs|rb|java|kts?|scala|cs|php|swift|c|h|cc|cpp|hpp|sql|sh|bash|ex|exs|vue|svelte|dart|lua)$/;
/** Test files and helpers: in a test folder, or named `*.test.*`, `*.spec.*`, `*_test.*`, `test-*`, `test_*`. */
const TEST_FILE =
  /(^|\/)(tests?|__tests__|e2e|fixtures?)\/|[._-](test|spec|e2e)\.[^/]+$|(^|\/)test[_-][^/]*$/;

/** How much of the repo's non-test source code is red, by file count. */
function redShare(map, results) {
  const source = results.filter(({ path }) => SOURCE_FILE.test(path) && !TEST_FILE.test(path));
  const red = source.filter((result) => result.zone === "red").length;
  const total = source.length;
  return {
    red,
    total,
    percent: total ? Math.round((100 * red) / total) : 0,
    limit: map.redShareLimit,
  };
}

/** The globs that match none of the files, e.g. after a folder was removed. */
const unusedGlobs = (map, results) =>
  [...map.red, ...map.green].flatMap((entry) =>
    entry.paths
      .filter((glob) => !results.some((result) => matchesGlob(result.path, glob)))
      .map((glob) => ({ entry: entry.name, glob })),
  );

function report(results, summary) {
  const width = Math.max(...results.map((result) => result.path.length), 0);
  const out = results.map(({ path, zone, entries, status }) => {
    const note = status && status !== "modified" ? ` (${status})` : "";
    return `${zone.padEnd(9)} ${path.padEnd(width)}  ${entries.join(", ")}${note}`.trimEnd();
  });
  const count = (zone) => results.filter((result) => result.zone === zone).length;
  out.push("", `${count("red")} red, ${count("green")} green, ${count("unmapped")} unmapped.`);
  if (count("unmapped") > 0) {
    out.push(
      "Unmapped files count as red until RISK-MAP.md maps them: run the risk-map skill's update mode.",
    );
  }
  if (summary.redShare) {
    const { red, total, percent, limit } = summary.redShare;
    const verdict =
      percent > limit ? `, above this repo's limit of ${limit}%.` : ` (limit ${limit}%).`;
    out.push(`Red share: ${red} of ${total} non-test source files (${percent}%)${verdict}`);
  }
  if (summary.unusedGlobs?.length) {
    const globs = summary.unusedGlobs.map(({ entry, glob }) => `\`${glob}\` (${entry})`);
    out.push(`Globs that match no file: ${globs.join(", ")}.`);
  }
  return out.join("\n");
}

function main(argv) {
  const options = parseArgs(argv);
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  let map;
  try {
    map = parseMap(readFileSync(options.map ?? join(root, "RISK-MAP.md"), "utf8"));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
  const results = filesToClassify(root, options).map(({ path, status }) => {
    const { zone, entries } = classify(map, path);
    return { path, zone, entries: entries.map((entry) => entry.name), ...(status && { status }) };
  });
  const summary = options.all
    ? { redShare: redShare(map, results), unusedGlobs: unusedGlobs(map, results) }
    : {};
  console.log(
    options.json
      ? JSON.stringify({ files: results, ...summary, map }, null, 2)
      : report(results, summary),
  );
  // A deleted file needs no mapping; one that's still there does.
  const unmapped = results.filter(
    (result) => result.zone === "unmapped" && result.status !== "deleted",
  );
  return options.check && unmapped.length > 0 ? 1 : 0;
}

const invokedDirectly =
  process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (invokedDirectly) process.exitCode = main(process.argv.slice(2));
