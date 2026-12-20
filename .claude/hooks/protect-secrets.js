#!/usr/bin/env node
/**
 * PreToolUse hook: keeps agents away from secrets. It denies a tool call
 * that targets `.env` or another `.env.*` file (`.env.example` is fine), or a
 * glob that could match one, and a Bash command that could print the API key
 * from the environment.
 *
 * Reads the hook payload (JSON) on stdin; answers with a deny decision on
 * stdout, or nothing to let the call go ahead. Any error denies too, so the
 * guard fails closed. A best-effort guard, not a sandbox: a command that
 * builds the name at run time (`cat $(echo .e)nv`) still gets around it.
 */

const SECRETS_MESSAGE =
  "Secrets are off limits: .env holds the API key. Use .env.example to see which variables exist.";

/**
 * Where each tool names files (Grep's `pattern` is a regex, so it isn't
 * one). Keep in step with the matcher in `.claude/settings.json`.
 */
const PATH_KEYS = {
  Read: ["file_path"],
  Edit: ["file_path"],
  Write: ["file_path"],
  NotebookEdit: ["notebook_path"],
  Grep: ["path", "glob"],
  Glob: ["path", "pattern"],
};

/** The secret files a glob or name must not reach. */
const SECRET_SAMPLES = [".env", ".env.local", ".env.production"];

/** A shell glob segment (`*`, `?`, `[…]`, `{a,b}`) as a regular expression. */
function globToRegExp(glob) {
  let source = "";
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i];
    if (char === "*") source += ".*";
    else if (char === "?") source += ".";
    else if (char === "{") source += "(?:";
    else if (char === "}") source += ")";
    else if (char === "," && source.includes("(?:")) source += "|";
    else if (char === "[") {
      const end = glob.indexOf("]", i + 1);
      if (end === -1) source += "\\[";
      else {
        source += `[${glob
          .slice(i + 1, end)
          .replace(/^!/, "^")
          .replace(/\\/g, "\\\\")}]`;
        i = end;
      }
    } else source += char.replace(/[.+^$()|\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`);
}

/** A path segment that names, or as a glob could match, a secret file. */
function isSecretSegment(segment) {
  if (segment === ".env.example") return false;
  if (/^\.env(\.|$)/.test(segment)) return true;
  if (!/[*?[{]/.test(segment)) return false;
  // Like the shell, a glob reaches a dotfile only when it spells the leading
  // dot (`.e*`, `{.env,x}`): `*` and `**` don't, and Grep skips git-ignored files.
  if (!/^[.[{]/.test(segment)) return false;
  try {
    const pattern = globToRegExp(segment);
    return SECRET_SAMPLES.some((name) => pattern.test(name));
  } catch {
    return false; // not a valid glob (e.g. an unclosed `{`), so it matches nothing
  }
}

const isSecretPath = (target) => target.split(/[\\/]/).some(isSecretSegment);

/** The words of a shell command, quotes and redirections stripped (good enough to spot paths). */
const words = (command) =>
  command
    .split(/[\s|;&()<>`=]+/)
    .map((word) => word.replace(/^['"]+|['"]+$/g, ""))
    .filter(Boolean);

/** Commands that print the environment, or name the key. */
const ENV_DUMP = /(?:^|[|;&(]\s*)(?:env|set|export\s+-p)\s*(?:$|[|;&)>])/;
const KEY_NAME = /ANTHROPIC_API_KEY|\bprintenv\b/;

function denial(input) {
  const { tool_name: tool, tool_input: toolInput = {} } = JSON.parse(input);
  if (tool === "Bash") {
    const command = String(toolInput.command ?? "");
    if (words(command).some(isSecretPath)) return "This command names a .env file.";
    if (ENV_DUMP.test(command) || KEY_NAME.test(command)) {
      return "This command could print the API key.";
    }
    return null;
  }
  for (const key of PATH_KEYS[tool] ?? []) {
    const target = toolInput[key];
    if (typeof target === "string" && isSecretPath(target)) return `Not readable: ${target}`;
  }
  return null;
}

let reason;
try {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  reason = denial(Buffer.concat(chunks).toString());
} catch (error) {
  reason = `The secrets guard failed (${error instanceof Error ? error.message : error}), so the call is denied.`;
}
if (reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: `${SECRETS_MESSAGE} ${reason}`,
      },
    }),
  );
}
