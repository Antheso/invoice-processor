import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { classify, parseMap } from "./classify.mjs";
import { git, makeRepo, write } from "./test-repo.mjs";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "classify.mjs");

const run = (cwd, ...args) =>
  spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8" });

const REPO_MAP = `## Red zone
### Money
- Paths: \`src/**\`
- Why: quiet
- Invariants:
  - Integer cents only

## Green zone
### UI and docs
- Paths: \`web/**\`, \`**/*.md\`, \`.gitignore\`
- Why: loud
`;

const MAP = `# Risk map

## Red zone

### Money
- Paths: \`src/money/**\`
- Why: quiet: a wrong amount still looks like an amount
- Invariants:
  - Integer cents only

## Green zone

### UI
- Paths: \`web/**\`
- Why: loud: a bug shows on screen
`;

describe("parseMap", () => {
  it("reads entries, invariants, triggers and the settings lines", () => {
    const map = parseMap(`# Risk map

Risk review: fable, xhigh
Red share limit: 60%

## Red zone

### Money and dates
- Paths: \`src/money/**\`, \`src/dates.ts\`
- Paths: \`src/invoice.ts\`
- Why: quiet: a wrong amount still looks like an amount
- Invariants:
  - Integer cents only (AGENTS.md)
  - Dates are \`YYYY-MM-DD\` strings

## Green zone

### UI
- Paths: \`web/**\`
- Why: loud: a bug shows on screen

## Red triggers

- **New DB query**, anywhere: check it's scoped by \`companyId\`
- **Weakened test**: an assertion removed or loosened
`);
    assert.deepEqual(map.red, [
      {
        name: "Money and dates",
        paths: ["src/money/**", "src/dates.ts", "src/invoice.ts"],
        why: "quiet: a wrong amount still looks like an amount",
        invariants: ["Integer cents only (AGENTS.md)", "Dates are `YYYY-MM-DD` strings"],
      },
    ]);
    assert.deepEqual(map.green, [
      { name: "UI", paths: ["web/**"], why: "loud: a bug shows on screen", invariants: [] },
    ]);
    assert.deepEqual(map.triggers, [
      { name: "New DB query", check: "anywhere: check it's scoped by `companyId`" },
      { name: "Weakened test", check: "an assertion removed or loosened" },
    ]);
    assert.deepEqual(map.riskReview, { model: "fable", effort: "xhigh" });
    assert.equal(map.redShareLimit, 60);
  });

  it("refuses a map that breaks the format, naming the problem", () => {
    assert.throws(() => parseMap("## Green zone\n### Docs\n- Why: loud\n"), /"Docs" has no paths/);
    assert.throws(
      () => parseMap("## Red zone\n### Money\n- Paths: `src/**`\n- Why: quiet\n"),
      /red entry "Money" has no invariants/,
    );
    const sixTriggers = Array.from({ length: 6 }, (_, i) => `- **T${i}**: check`).join("\n");
    assert.throws(() => parseMap(`## Red triggers\n${sixTriggers}\n`), /at most 5 red triggers/);
  });

  it("defaults to a Risk review on Opus at max effort and a 25% red share limit", () => {
    const map = parseMap(MAP);
    assert.deepEqual(map.riskReview, { model: "opus", effort: "max" });
    assert.equal(map.redShareLimit, 25);
    assert.deepEqual(map.triggers, []);
  });
});

describe("classify", () => {
  it("puts a file in the zone of the entry whose glob matches it, or leaves it unmapped", () => {
    const map = parseMap(MAP);
    assert.equal(classify(map, "src/money/cents.ts").zone, "red");
    assert.deepEqual(
      classify(map, "src/money/cents.ts").entries.map((entry) => entry.name),
      ["Money"],
    );
    assert.equal(classify(map, "web/App.tsx").zone, "green");
    assert.equal(classify(map, "scripts/new.ts").zone, "unmapped");
    assert.deepEqual(classify(map, "scripts/new.ts").entries, []);
  });

  it("puts a file that matches both zones in the red zone, whatever the order", () => {
    const greenFirst = parseMap(`## Green zone
### Docs
- Paths: \`**/*.md\`
- Why: loud: read by people

## Red zone
### Agent config
- Paths: \`AGENTS.md\`, \`.claude/**\`
- Why: loosening it quietly loosens every other guard
- Invariants:
  - Only the maintainer loosens the map
`);
    const result = classify(greenFirst, "AGENTS.md");
    assert.equal(result.zone, "red");
    assert.deepEqual(
      result.entries.map((entry) => entry.name),
      ["Agent config"],
    );
  });

  it("doesn't let * or ** reach a dot-folder unless the glob spells the dot", () => {
    const map = parseMap(`## Green zone
### Everything
- Paths: \`**\`
- Why: example

### Workflows
- Paths: \`.github/**\`
- Why: example
`);
    assert.equal(classify(map, ".claude/settings.json").zone, "unmapped");
    assert.equal(classify(map, "src/.hidden/x.ts").zone, "unmapped");
    assert.equal(classify(map, ".github/workflows/ci.yml").zone, "green");
  });
});

describe("the classify command", () => {
  it("with --all --check, fails on unmapped files, untracked ones included, and skips ignored ones", () => {
    const dir = makeRepo(
      {
        "RISK-MAP.md": REPO_MAP,
        ".gitignore": "dist/\n",
        "src/a.ts": "",
        "web/b.ts": "",
        "tools/x.ts": "",
      },
      { "tools/new.ts": "", "dist/out.js": "" },
    );
    const result = run(dir, "--all", "--check");
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^red\s+src\/a\.ts\s+Money$/m);
    assert.match(result.stdout, /^green\s+web\/b\.ts\s+UI and docs$/m);
    assert.match(result.stdout, /^unmapped\s+tools\/x\.ts$/m);
    assert.match(result.stdout, /^unmapped\s+tools\/new\.ts$/m);
    assert.doesNotMatch(result.stdout, /dist\/out\.js/);
    assert.match(result.stdout, /2 unmapped/);
  });

  it("with --all --check, passes once every file is mapped", () => {
    const dir = makeRepo({
      "RISK-MAP.md": REPO_MAP.replace("`.gitignore`", "`.gitignore`, `tools/**`"),
      ".gitignore": "",
      "src/a.ts": "",
      "tools/x.ts": "",
    });
    const result = run(dir, "--all", "--check");
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  it("with --all, reports the red share of non-test source files and globs that match nothing", () => {
    const map = REPO_MAP.replace(
      "## Green zone",
      "### Old\n- Paths: `old/**`\n- Why: gone\n- Invariants:\n  - None left\n\n## Green zone",
    );
    const dir = makeRepo({
      "RISK-MAP.md": map,
      ".gitignore": "",
      "src/a.ts": "",
      "src/a.test.ts": "",
      "web/b.ts": "",
      "web/c.tsx": "",
      "docs/x.md": "",
    });
    const text = run(dir, "--all").stdout;
    assert.match(
      text,
      /Red share: 1 of 3 non-test source files \(33%\), above this repo's limit of 25%\./,
    );
    assert.match(text, /Globs that match no file: `old\/\*\*` \(Old\)/);

    const json = JSON.parse(run(dir, "--all", "--json").stdout);
    assert.deepEqual(json.redShare, { red: 1, total: 3, percent: 33, limit: 25 });
    assert.deepEqual(json.unusedGlobs, [{ entry: "Old", glob: "old/**" }]);
    assert.deepEqual(
      json.files.find((file) => file.path === "src/a.ts"),
      {
        path: "src/a.ts",
        zone: "red",
        entries: ["Money"],
      },
    );
    assert.deepEqual(json.map.red[0].invariants, ["Integer cents only"]);
  });

  it("with --base, covers everything the branch changed: committed, uncommitted, untracked, deleted and both sides of a move", () => {
    const dir = makeRepo({
      "RISK-MAP.md": REPO_MAP,
      "src/a.ts": "",
      "src/b.ts": "the same content on both sides of the move",
      "src/c.test.ts": "",
      "web/c.ts": "",
      "tools/old.ts": "",
    });
    git(dir, "switch", "-q", "-c", "feature");
    write(dir, { "src/a.ts": "changed and committed" });
    git(dir, "commit", "-q", "-am", "change a");
    write(dir, { "web/c.ts": "changed, not committed", "tools/new.ts": "untracked" });
    git(dir, "rm", "-q", "src/c.test.ts", "tools/old.ts");
    git(dir, "mv", "src/b.ts", "web/b.ts");

    const json = JSON.parse(run(dir, "--base", "main", "--json").stdout);
    assert.deepEqual(
      json.files.map((file) => [file.path, file.zone, file.status]),
      [
        ["src/a.ts", "red", "modified"],
        ["src/b.ts", "red", "deleted"],
        ["src/c.test.ts", "red", "deleted"],
        ["tools/new.ts", "unmapped", "added"],
        ["tools/old.ts", "unmapped", "deleted"],
        ["web/b.ts", "green", "added"],
        ["web/c.ts", "green", "modified"],
      ],
    );
    assert.match(
      run(dir, "--base", "main").stdout,
      /^red\s+src\/c\.test\.ts\s+Money \(deleted\)$/m,
    );
  });

  it("with --base --check, fails on an added unmapped file but not on a deleted one", () => {
    const dir = makeRepo({ "RISK-MAP.md": REPO_MAP, "src/a.ts": "", "tools/old.ts": "" });
    git(dir, "switch", "-q", "-c", "feature");
    git(dir, "rm", "-q", "tools/old.ts");
    assert.equal(run(dir, "--base", "main", "--check").status, 0);
    write(dir, { "tools/new.ts": "" });
    assert.equal(run(dir, "--base", "main", "--check").status, 1);
  });

  it("reads the map from --map, e.g. a draft kept outside the repo", () => {
    const dir = makeRepo({ "src/a.ts": "" });
    const draft = makeRepo({ "draft.md": REPO_MAP });
    const result = run(dir, "--all", "--json", "--map", join(draft, "draft.md"));
    assert.deepEqual(JSON.parse(result.stdout).files, [
      { path: "src/a.ts", zone: "red", entries: ["Money"] },
    ]);
  });

  it("exits 2 with the reason when the map breaks the format", () => {
    const dir = makeRepo({
      "RISK-MAP.md": "## Red zone\n### Money\n- Paths: `src/**`\n",
      "src/a.ts": "",
    });
    const result = run(dir, "--all");
    assert.equal(result.status, 2);
    assert.match(result.stderr, /red entry "Money" has no invariants/);
  });
});
