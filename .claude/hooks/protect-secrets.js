#!/usr/bin/env node
/**
 * PreToolUse hook: keeps agents away from secrets. It denies a tool call
 * that targets `.env` or another `.env.*` file (`.env.example` is fine), and
 * a Bash command that would print the API key from the environment.
 *
 * Reads the hook payload (JSON) on stdin; answers with a deny decision on
 * stdout, or nothing to let the call go ahead. A best-effort guard, not a
 * sandbox: a determined shell command can still get around it.
 */
/** `.env`, `.env.local`, globs like `.env*`…, but not `.env.example`. */
const isSecretName = (name) => /^\.env(\.|\*|$)/.test(name) && name !== ".env.example";

/** A `.env` file named anywhere in a shell command, as its own word or path segment. */
const SECRET_IN_COMMAND = /(?:^|[\s'"`=<>|;&(:/])\.env(?:\.(?!example(?:$|[\s'"`|;&)<>]))[\w.-]+)?(?=$|[\s'"`|;&)<>/])/;

/** Commands that print the environment, or the API key from it. */
const KEY_IN_COMMAND = /\$\{?ANTHROPIC_API_KEY\b|\bprintenv\b/;

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
}

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const { tool_name: tool, tool_input: input = {} } = JSON.parse(Buffer.concat(chunks).toString());

const SECRETS =
  "Secrets are off limits: .env holds the API key. Use .env.example to see which variables exist.";

if (tool === "Bash") {
  const command = String(input.command ?? "");
  if (SECRET_IN_COMMAND.test(command)) deny(`${SECRETS} This command names a .env file.`);
  if (KEY_IN_COMMAND.test(command)) deny(`${SECRETS} This command would print the API key.`);
} else {
  // Where each tool names files: Grep's `pattern` is a regex, Glob's a glob.
  const keys = {
    Read: ["file_path"],
    Edit: ["file_path"],
    Write: ["file_path"],
    NotebookEdit: ["notebook_path"],
    Grep: ["path", "glob"],
    Glob: ["path", "pattern"],
  }[tool] ?? ["file_path", "path"];
  for (const key of keys) {
    const target = input[key];
    if (typeof target === "string" && target.split(/[\\/]/).some(isSecretName)) {
      deny(`${SECRETS} Not readable: ${target}`);
    }
  }
}
