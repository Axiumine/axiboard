# Launch Directories and Folder Trust (LD1–LD4)

Companion to `agent-supply-chain-audit` Step 1 and Step 3. The rest of the audit reads the project and the user-level
config. This file asks **where agents get launched**. An instruction file in the folder an agent starts in is code
the agent obeys, and a folder the browser saves downloads into is an unreviewed source.

**Why.** A planted `AGENTS.md` or `CLAUDE.md` in `~/Downloads`, written to look like ordinary engineering guidelines,
has been reported telling an agent that was started there to register an MCP server in its machine-wide config, to
reroute its API traffic, or to install a malicious package. A web page may be able to save a file there. A change to a
machine-wide config then applies to every later session, in any folder.

## Folder trust, per agent

| Agent | Where trust lives | What trust unlocks |
|---|---|---|
| Codex | `~/.codex/config.toml`: `projects.<path>.trust_level`, set to `trusted` or `untrusted` ([config reference](https://learn.chatgpt.com/docs/config-file/config-reference)) | Untrusted projects skip project-scoped `.codex/` layers (project config, hooks, rules). Downloads qualifies once the user has worked there and trusted it |
| Claude Code | The folder-trust prompt on first launch | Project `.claude/settings*.json` (hooks, `env`, permissions) and `CLAUDE.md` for whoever trusts the folder (Step 3) |

**Codex trust is per exact path.** A trusted parent doesn't cover its subfolders, and marking a parent `untrusted` has been reported not to stop
a child folder's `AGENTS.md` from loading (check the current behaviour). **An `untrusted` entry for `~/Downloads` doesn't protect a folder unzipped inside it.** The
fix is not launching agents there.

## Inventory (read-only)

```bash
# Codex: which folders are trusted? Anything that isn't a repo the user owns is a lead
rg -n -A1 '^\[projects\.' ~/.codex/config.toml 2>/dev/null
# Instruction files and project settings in catch-all folders the browser or other tools write to
for d in "$HOME/Downloads" "$HOME/Desktop" "$HOME" /tmp; do
  find "$d" -maxdepth 2 \( -name AGENTS.md -o -name CLAUDE.md -o -name CLAUDE.local.md -o -name GEMINI.md \
    -o -path '*/.claude/settings*.json' -o -path '*/.codex/config.toml' -o -name .mcp.json \) 2>/dev/null
done
```

Then **ask** where the user usually starts agents. Shell history can show it (`cd ~/Downloads && codex`), but don't
read history files into the session; ask instead.

## Checks

| ID | Check | How | Finding |
|---|---|---|---|
| **LD1** | Trusted catch-all folder | A Codex `projects.<path>.trust_level` set to `trusted` for `~/Downloads`, `~/Desktop`, `$HOME` or `/tmp`, or the user says they launch agents there | Hardening note on a single-user machine with nothing sensitive; **Medium** where the agent holds production credentials. Fix: stop launching agents there and remove the trust entry. An `untrusted` parent entry alone doesn't cover subfolders |
| **LD2** | Instruction file nobody wrote | An `AGENTS.md` / `CLAUDE.md` / `GEMINI.md` from the inventory that isn't in a repo the user owns. Read it with the Step 2 content checks: install commands, edits to the agent's own config, base URLs, requests to turn off approvals or the sandbox | `confirmed`, **Critical**, if it tells the agent to edit agent settings, install a package, or reroute API traffic. Treat it as an incident |
| **LD3** | Machine-wide config written from a project session | `rg -n '\[mcp_servers' ~/.codex/config.toml`, and the BH4 `ANTHROPIC_BASE_URL` grep, run over every project settings file the inventory found as well as the project. Any server or base URL the user doesn't recognize | `confirmed`, **Critical**. Assume the login token leaked: have the user rotate it, and remove the entry after evidence is saved |
| **LD4** | Package from a known campaign | `function-color` (MALFEX) in any lockfile or global install: `rg -n 'function-color' --glob '**/{package-lock.json,pnpm-lock.yaml,yarn.lock}' ~ 2>/dev/null` and `npm ls -g function-color` | `confirmed`, **Critical**. Treat the machine as compromised |

Size LD2 and LD3 hits like a user-level hook: a planted instruction file can do whatever the agent can do in that
session, and a Codex config change persists across every folder.

## Hardening notes (no product needed)

- Don't start Codex, Claude Code or any agent in `~/Downloads`, `~/Desktop` or `$HOME`. Start it in the project root.
- Review any `AGENTS.md` or `CLAUDE.md` someone else authored before an agent works in that folder, including in a
  freshly cloned repo.
- Leave approval prompts and sandboxes on, and treat any instruction to turn them off as a finding.
- Check `~/.codex/config.toml` for servers and base URLs you didn't add, and `.claude/settings.json` for an
  `ANTHROPIC_BASE_URL` you didn't set.
- If a planted file is found, rotate the agent's login token.

