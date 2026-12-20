#!/usr/bin/env node
/**
 * PostToolUse hook: after an agent edits a file in the red zone, adds the
 * file's RISK-MAP.md entry (why it's red, its invariants) and the red-zone
 * rules to the agent's context, once per file for each session and each
 * sub-agent (they have their own context).
 *
 * Never blocks and never fails the edit: files outside the repo, files git
 * ignores, a repo without a map and any error (a broken map is CI's to
 * report) leave the call alone.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { classify, parseMap } from "./classify.mjs";

/**
 * Remembers which files a session (or sub-agent) was already told about, in
 * a file under the system's temp folder. True the first time for a file.
 */
function firstTime(payload, path) {
  const key = createHash("sha256")
    .update(`${payload.session_id}\0${payload.agent_id ?? ""}`)
    .digest("hex");
  const dir = join(tmpdir(), "risk-map-hook");
  const file = join(dir, `${key}.json`);
  let seen = [];
  try {
    seen = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // first edit of the session: no file yet
  }
  if (seen.includes(path)) return false;
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify([...seen, path]));
  return true;
}

const RULES = `Red-zone rules:
1. Read the file's map entry before editing; its invariants are the spec.
2. Test first: every behaviour change comes with a test that fails without it.
3. Changing an invariant itself means stopping to ask the maintainer.
4. No unrelated changes in red files; refactors and behaviour changes go in separate commits.
5. Never weaken or delete a red test without saying so in the PR.`;

/** Resolves symlinks (e.g. macOS's /var → /private/var) where the path exists. */
const real = (path) => (existsSync(path) ? realpathSync(path) : path);

/** The edited file relative to the repo root, or null if it's outside or ignored by git. */
function repoPath(root, target) {
  const path = relative(real(root), real(resolve(root, target)));
  if (path === "" || path.startsWith("..") || isAbsolute(path)) return null;
  const ignored = spawnSync("git", ["check-ignore", "-q", "--", path], { cwd: root });
  return ignored.status === 0 ? null : path;
}

function contextFor(payload, root) {
  const target = payload.tool_input?.file_path ?? payload.tool_input?.notebook_path;
  if (typeof target !== "string" || !existsSync(join(root, "RISK-MAP.md"))) return null;
  const path = repoPath(root, target);
  if (!path) return null;
  const map = parseMap(readFileSync(join(root, "RISK-MAP.md"), "utf8"));
  const { zone, entries } = classify(map, path);
  if (zone === "green" || !firstTime(payload, path)) return null;
  if (zone === "unmapped") {
    return [
      `${path} isn't in RISK-MAP.md, so it counts as red until a PR maps it.`,
      "Map it in this PR: run the risk-map skill's update mode.",
      RULES,
    ].join("\n\n");
  }
  const invariants = entries.flatMap((entry) => entry.invariants.map((line) => `- ${line}`));
  return [
    `${path} is in the red zone: ${entries.map((entry) => entry.name).join(", ")} (RISK-MAP.md).`,
    `Why: ${entries.map((entry) => entry.why).join("; ")}`,
    `Invariants:\n${invariants.join("\n")}`,
    RULES,
  ].join("\n\n");
}

let context = null;
try {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const payload = JSON.parse(Buffer.concat(chunks).toString());
  context = contextFor(payload, process.env.CLAUDE_PROJECT_DIR ?? payload.cwd);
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
