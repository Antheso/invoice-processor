#!/usr/bin/env node
/**
 * PostToolUse hook for Edit, Write and NotebookEdit: after an agent edits a
 * file in the red zone, adds the file's RISK-MAP.md entry (why it's red, its
 * invariants) and the red-zone rules to the agent's context, once per file for
 * each session and each sub-agent (they have their own context). Edits made
 * through the shell (sed, a script) don't trigger it.
 *
 * PostToolUse rather than PreToolUse: a PreToolUse hook's context also reaches
 * the agent only with the tool's result, so it would add nothing but a slower
 * edit. Either way the reminder lands before the agent's next step.
 *
 * The map is the one of the repo the edited file is in, so a worktree or a
 * submodule uses its own. Never blocks and never fails the edit: files outside
 * a repo with a map, files git ignores and any error (a broken map is CI's to
 * report) leave the call alone.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { classify, parseMap } from "./classify.mjs";

/**
 * Where the hook remembers what it told each session: RISK_MAP_HOOK_STATE_DIR,
 * or a folder of the user's own under the temp folder (which Linux shares
 * between users).
 */
const stateDir = () =>
  process.env.RISK_MAP_HOOK_STATE_DIR ??
  join(tmpdir(), `risk-map-hook-${process.getuid?.() ?? userInfo().username}`);

/**
 * Records that a session (or sub-agent) was told about `path`, and says whether
 * this is the first time. When the record can't be saved, every edit counts as
 * the first: a reminder too many beats a missing one.
 */
function recordFirstEdit(payload, path) {
  const session = `${payload.session_id}\0${payload.agent_id ?? ""}`;
  const file = join(stateDir(), `${createHash("sha256").update(session).digest("hex")}.json`);
  let seen = [];
  try {
    const saved = JSON.parse(readFileSync(file, "utf8"));
    if (Array.isArray(saved)) seen = saved;
  } catch {
    // nothing saved yet for this session
  }
  if (seen.includes(path)) return false;
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, JSON.stringify([...seen, path]));
  } catch {
    // can't remember: the next edit reminds again
  }
  return true;
}

/** The red-zone rules, from the AGENTS.md section this folder ships. */
function rules() {
  try {
    const section = readFileSync(new URL("./agents-section.md", import.meta.url), "utf8");
    const list = section.match(/^In the red zone.*\n\n((?:\d+\. .+\n)+)/m)[1];
    return `Red-zone rules:\n${list.trimEnd()}`;
  } catch {
    return 'Red-zone rules: see the "Risk map" section of AGENTS.md.';
  }
}

/** Resolves symlinks (e.g. macOS's /var → /private/var) where the path exists. */
const real = (path) => (existsSync(path) ? realpathSync(path) : path);

/** The root of the git work tree that `file` is in, or null. */
function workTree(file) {
  const git = spawnSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: dirname(file),
    encoding: "utf8",
  });
  return git.status === 0 ? real(git.stdout.trim()) : null;
}

function contextFor(payload) {
  const target = payload.tool_input?.file_path ?? payload.tool_input?.notebook_path;
  if (typeof target !== "string") return null;
  const file = real(resolve(payload.cwd ?? process.cwd(), target));
  const root = workTree(file);
  const mapFile = root && join(root, "RISK-MAP.md");
  if (!mapFile || !existsSync(mapFile)) return null;
  const path = relative(root, file);
  if (spawnSync("git", ["check-ignore", "-q", "--", path], { cwd: root }).status === 0) return null;
  const { zone, entries } = classify(parseMap(readFileSync(mapFile, "utf8")), path);
  if (zone === "green" || !recordFirstEdit(payload, path)) return null;
  if (zone === "unmapped") {
    return [
      `${path} isn't in RISK-MAP.md, so it counts as red until a PR maps it.`,
      "Map it in this PR: run the risk-map skill's update mode.",
      rules(),
    ].join("\n\n");
  }
  const invariants = entries.flatMap((entry) => entry.invariants.map((line) => `- ${line}`));
  return [
    `${path} is in the red zone: ${entries.map((entry) => entry.name).join(", ")} (RISK-MAP.md).`,
    `Why: ${entries.map((entry) => entry.why).join("; ")}`,
    `Invariants:\n${invariants.join("\n")}`,
    rules(),
  ].join("\n\n");
}

let context = null;
try {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  context = contextFor(JSON.parse(Buffer.concat(chunks).toString()));
} catch {
  // never in the way of an edit
}
if (context) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: context },
    }),
  );
}
