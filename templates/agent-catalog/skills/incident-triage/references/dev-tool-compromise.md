# Compromised Developer Machine (Dev-Tool Compromise)

Companion to `incident-triage`, for when a developer tool turns out to have been malicious: an IDE extension, an MCP
server, an npm `postinstall` script, a skill or a plugin. These compromises use a small set of persistence and access
patterns that generic triage doesn't look for: an attacker SSH key, a reverse tunnel, a user-level LaunchAgent or
scheduled task named after a vendor, a hidden script in `~/.config`.

No indicators of a particular campaign are listed here: take them from the vendor's or researchers' current notice
for the incident at hand, and record where each one came from and when you read it.

If the parent was a trusted coding agent (`claude`, Cursor, Codex, or the ChatGPT app) rather than a malicious
extension, do not close on that parent. Follow "When a coding agent ran it" in `SKILL.md`, then use the persistence
sweep below.

## 1. Is this machine in scope?

1. **Was the bad component installed during the window?** For an extension: the version folders on disk and the
   install time in `extensions.json`. For npm: the lockfile, and the
   `~/.npm/_cacache` index times.
2. **Did it activate?** Was the IDE opened with the extension enabled? Most extensions activate when the IDE starts.
3. **Do any IOCs match?** Check the indicators of the vendor's notice. If an attacker key is present, treat the
   machine as affected.

Two more ways onto the same machine:

1. **Tampered installer.** Ask which installer was run around the first suspicious activity. Check `brew tap` and the
   Homebrew remote, and review `~/Library/LaunchAgents` as section 3 does. An agent or CLI whose install source cannot
   be shown is critical.
2. **Interview "homework" repo.** Ask whether the user cloned or unzipped a repository from a recruiter or
   interviewer in the last 90 days. If they did, on the work machine, treat the machine as compromised and rotate
   everything reachable from it. Endpoint protection can miss this, so "no alert" is not a clean result.

**Web-to-agent session.** In agent session transcripts, look for prompts the user did not type, especially ones that
say they are away from the keyboard and ask to install or run something. Also look for a global package install, a new
LaunchAgent or scheduled task, and a new `authorized_keys` entry that line up with a session the user was not at the
keyboard for. Reuse the checks in section 3.

## 2. Contain, before cleaning

Each step changes the machine: name it, and get the incident lead's or owner's go-ahead.

- **Cut the attacker's access.** Take the machine off the network, or block the command-and-control address at the
  host firewall.
- **Collect evidence before removing anything** (section 3). Uninstalling the extension isn't enough: persistence
  runs on its own, and removing files first destroys what scoping needs.
- **Rotate from a different, clean machine.** Everything the affected machine could reach: GitHub tokens and SSH keys,
  cloud credentials, `.env` secrets in open repos, npm or PyPI publish tokens, browser sessions. When a payload sends
  only the *names* of credential variables, the values weren't taken, but the attacker now knows which credentials to
  go after. Rotate those first.

## 3. Evidence and IOC sweep (read-only)

**macOS and Linux**

```bash
# SSH backdoor: an attacker key in authorized_keys
grep -n '<key comment from the IOC list>' ~/.ssh/authorized_keys 2>/dev/null
ssh-keygen -lf ~/.ssh/authorized_keys 2>/dev/null        # fingerprints, to compare with published ones
ls -la ~/.ssh/                                            # a laptop with any authorized_keys file is itself a lead
# Persistence
ls -la ~/Library/LaunchAgents/                            # com.apple.* labels in a USER LaunchAgents folder are suspicious
launchctl list                                            # match the labels against the plists above
defaults read ~/Library/LaunchAgents/<label>.plist 2>/dev/null
crontab -l 2>/dev/null | grep -n '@reboot'
systemctl --user list-unit-files 2>/dev/null
# Remote access turned on?
sudo systemsetup -getremotelogin                          # macOS, needs admin: ask
systemctl is-active sshd ssh 2>/dev/null                  # Linux
# A live tunnel or beacon
ps -axo pid,ppid,lstart,command | grep -E 'ssh .*-R|autossh' | grep -v grep
lsof -nPi | grep -E '<IOC address>|:<IOC port>'
```

**Windows (PowerShell)**

```powershell
Select-String -Path "$HOME\.ssh\authorized_keys","C:\ProgramData\ssh\administrators_authorized_keys" -Pattern '<key comment>' -ErrorAction SilentlyContinue
Get-ScheduledTask -TaskName '<task name>' -ErrorAction SilentlyContinue | Format-List *
Get-ChildItem "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup" -ErrorAction SilentlyContinue
Get-WindowsCapability -Online -Name OpenSSH.Server* | Select-Object Name, State
Get-Service sshd -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match '-R .*localhost:22' } | Select-Object ProcessId, CommandLine
```

**Network and EDR:** outbound connections to the IOC address and ports. Save every command's output under
`<incident dir>/evidence/` with the time it ran.

## 4. Scope beyond the one machine

- **Fleet:** which other machines installed the component? Use MDM software inventory, `extensions.json` across
  managed devices, or ask each developer to run the check and report only "found" or "not found".
- **A reverse tunnel means inbound access** if it came up and something was listening on the forwarded port. If the
  tunnel connected to a running SSH server, the attacker had a shell on the machine. Treat every repo, credential and
  session on it as exposed, and check the git history of repos pushed from it after the install time.
- **Downstream:** did anyone push code, publish a package or deploy from the machine after the install? Check those
  pipelines, packages and deployments too.
- **Committed agent config.** List every repo the compromised identity (the person, their SSH keys, their tokens)
  could push to. In each, look for new or changed agent config since the first suspicious activity: `.claude/`,
  `.mcp.json`, `CLAUDE.md`, `AGENTS.md`, `.cursor/`, `.gemini/settings.json`, `.github/copilot-instructions.md`. A
  hook or command that downloads and runs something runs on every developer who opens the repo in an agent. Read the
  history of those paths with `git log -p` (read-only), and do not run anything you find there. Tell
  developers not to open those repos in an agent until they are checked. Revert the change through a reviewed pull
  request, and treat any machine that opened the repo since the change as in scope (section 1).
- **AI-named tokens and apps.** Review PATs, OAuth apps, GitHub Apps and SSH or deploy keys created
  since the first suspicious activity. Weigh names that look like an AI tool (Copilot, Claude, Codex, Cursor) the same
  as any other new token: a familiar name is camouflage, not a reason to skip it. Revoke what nobody can account for,
  from a clean machine, and read the organization's audit log. Rotate before anyone reopens those repos
  in an agent.

## 5. Eradicate and recover (hand-off notes)

Each of these changes a machine or an account: name it and get the incident lead's or owner's go-ahead.

- If the vendor ships a remediation script, read it first and run it only with the owner's yes. Treat a non-zero exit
  as "not clean".
- **Rebuild** when the attacker may have had interactive access.
- Put remote access back the way it was: turn Remote Login off again if it was off before
  (`sudo systemsetup -setremotelogin off`), and remove the OpenSSH Server capability on Windows if it wasn't there.
- Update or remove the component, and check the version you move to against the vendor notice.
- In CI, if a secret stealer may have run: rotate every secret the job could reach, not only the ones the workflow
  names, plus publishing tokens and cloud credentials the job's OIDC token could assume. Then look for persistence
  (new cloud keys, trust policies, federated credentials, workflows, branches), because rotation alone does not remove it.
