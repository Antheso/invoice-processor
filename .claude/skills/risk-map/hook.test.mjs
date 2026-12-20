import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { git, makeRepo, tempDir, write } from "./test-repo.mjs";

const HOOK = join(dirname(fileURLToPath(import.meta.url)), "hook.mjs");
const STATE = tempDir();

const MAP = `## Red zone
### Money
- Paths: \`src/money/**\`
- Why: quiet: a wrong amount still looks like an amount
- Invariants:
  - Integer cents only
  - Decimals converted once, after validation

## Green zone
### UI
- Paths: \`web/**\`, \`*.md\`, \`.gitignore\`
- Why: loud
`;

/** Runs the hook as Claude Code does after an edit, and returns its exit code and parsed output. */
function edit(dir, filePath, { session = randomUUID(), agent, tool = "Edit", state = STATE } = {}) {
  const pathKey = tool === "NotebookEdit" ? "notebook_path" : "file_path";
  const payload = {
    session_id: session,
    cwd: dir,
    hook_event_name: "PostToolUse",
    tool_name: tool,
    tool_input: { [pathKey]: filePath },
    ...(agent ? { agent_id: agent } : {}),
  };
  const result = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify(payload),
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, RISK_MAP_HOOK_STATE_DIR: state },
    encoding: "utf8",
  });
  return {
    status: result.status,
    context: result.stdout ? JSON.parse(result.stdout).hookSpecificOutput : null,
    stderr: result.stderr,
  };
}

/** The five red-zone rules of agents-section.md, in order. */
function assertRules(text) {
  assert.match(text, /^Red-zone rules:\n1\. Before editing a red file, read its map entry\./m);
  assert.match(text, /^2\. Write tests first: /m);
  assert.match(text, /^5\. Never weaken or delete a red test without saying so in the PR\.$/m);
}

describe("the red-zone hook", () => {
  it("adds the entry and its invariants to the context after an edit to a red file", () => {
    const dir = makeRepo({ "RISK-MAP.md": MAP, "src/money/cents.ts": "" });
    const { status, context } = edit(dir, join(dir, "src/money/cents.ts"));
    assert.equal(status, 0);
    assert.equal(context.hookEventName, "PostToolUse");
    assert.match(context.additionalContext, /src\/money\/cents\.ts is in the red zone: Money/);
    assert.match(context.additionalContext, /- Integer cents only\n- Decimals converted once/);
    assertRules(context.additionalContext);
  });

  it("reminds once per file in a session, and again in a sub-agent or another session", () => {
    const dir = makeRepo({ "RISK-MAP.md": MAP, "src/money/a.ts": "", "src/money/b.ts": "" });
    const session = randomUUID();
    const a = join(dir, "src/money/a.ts");
    assert.ok(edit(dir, a, { session }).context);
    assert.equal(edit(dir, a, { session }).context, null);
    assert.ok(edit(dir, join(dir, "src/money/b.ts"), { session }).context);
    assert.ok(edit(dir, a, { session, agent: "sub-1" }).context);
    assert.equal(edit(dir, a, { session, agent: "sub-1" }).context, null);
    assert.ok(edit(dir, a).context);
  });

  it("still reminds on every edit when it can't save what it told", () => {
    const dir = makeRepo({ "RISK-MAP.md": MAP, "src/money/a.ts": "" });
    const state = join(tempDir(), "a-file-not-a-folder");
    write(dirname(state), { "a-file-not-a-folder": "" });
    const session = randomUUID();
    const a = join(dir, "src/money/a.ts");
    assert.match(edit(dir, a, { session, state }).context.additionalContext, /red zone: Money/);
    assert.match(edit(dir, a, { session, state }).context.additionalContext, /red zone: Money/);
  });

  it("reads the map of the repo the edited file is in, e.g. a worktree inside the project", () => {
    const dir = makeRepo({ "RISK-MAP.md": MAP, "src/money/a.ts": "" });
    git(dir, "worktree", "add", "-q", ".claude/worktrees/x");
    const { context } = edit(dir, join(dir, ".claude/worktrees/x/src/money/a.ts"));
    assert.match(context.additionalContext, /^src\/money\/a\.ts is in the red zone: Money/);
  });

  it("treats a file the map doesn't cover as red until a PR maps it, notebooks included", () => {
    const dir = makeRepo({ "RISK-MAP.md": MAP, "tools/new.ts": "", "notes/a.ipynb": "{}" });
    const { context } = edit(dir, join(dir, "tools/new.ts"));
    assert.match(context.additionalContext, /tools\/new\.ts isn't in RISK-MAP\.md/);
    assert.match(context.additionalContext, /counts as red until/);
    assert.match(context.additionalContext, /update mode/);
    assertRules(context.additionalContext);
    const notebook = edit(dir, join(dir, "notes/a.ipynb"), { tool: "NotebookEdit" });
    assert.match(notebook.context.additionalContext, /notes\/a\.ipynb isn't in RISK-MAP\.md/);
  });

  it("stays silent for green, git-ignored and outside files, and without a readable map", () => {
    const dir = makeRepo(
      { "RISK-MAP.md": MAP, ".gitignore": "dist/\n", "web/App.tsx": "" },
      { "dist/out.js": "" },
    );
    const outside = makeRepo({ "src/money/a.ts": "" });
    const broken = makeRepo({ "RISK-MAP.md": "## Red zone\n### Money\n- Why: quiet\n" });
    for (const [repo, file] of [
      [dir, join(dir, "web/App.tsx")],
      [dir, join(dir, "dist/out.js")],
      [dir, join(outside, "src/money/a.ts")],
      [outside, join(outside, "src/money/a.ts")],
      [broken, join(broken, "src/money/a.ts")],
    ]) {
      const { status, context, stderr } = edit(repo, file);
      assert.equal(status, 0, stderr);
      assert.equal(context, null, file);
    }
  });

  it("never fails the edit, even on input it can't read", () => {
    const result = spawnSync(process.execPath, [HOOK], { input: "not json", encoding: "utf8" });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, "");
  });
});
