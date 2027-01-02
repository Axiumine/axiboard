<p align="center">
  <img src="build/icons/256x256.png" alt="Axiboard logo" width="128" height="128">
</p>

# Axiboard

https://github.com/user-attachments/assets/7d19e2b6-4d05-4579-9714-dd11db761af1

Run and manage your coding-agent sessions (Claude Code, Codex, OpenCode) across every project.

Website: **[axiumine.github.io/axiboard](https://axiumine.github.io/axiboard/)**, with every feature explained, in English and Italian.

Downloads: **[the latest release](https://github.com/Axiumine/axiboard/releases/latest)** (macOS on Apple silicon, Windows, Linux, and Android for the phone app).

Axiboard is a desktop app (macOS, Windows, Linux). Its companion is in this repository too: [Axiboard Mobile](companion/README.md) for Android and iOS, and Axiboard Remote, the same app for another computer. It is open source, and not in the app stores yet.

What Axiboard gives you:

- **Projects** with their plans, todos, tracks and sessions in one place.
- **Sessions that survive a restart**: terminals run in herdr-core, so quitting the app leaves them running and the next start picks them up again.
- **Git built in**: a full Git Graph with its actions, staging of hunks and lines, comparing 2–4 commits step by step, worktrees, pull requests and GitHub Actions.
- **Files**: an explorer for the project and its attached folders, project-wide search and replace, and an editor. `Ctrl` + mouse wheel (`Cmd` too on macOS) over the text or a Markdown preview makes it larger or smaller.
- **A Task Manager** with the RAM each session uses, and disk space by project and by code graph.
- **Themes for the whole app**, on the computer and the phone: one Theme setting, with the app's own look, Visual Studio Code themes and Ghostty, light and high contrast ones included; side bar, editors, diffs and terminals follow. The accent color is yours to pick with the app's own look. Their sources and licences are in [shared/THEME-LICENSES.md](shared/THEME-LICENSES.md).
- **Your fonts**, on the computer: an Interface Font (Inter, as in WebStorm, or the system's, as in VS Code) and a Code Font (JetBrains Mono, Fira Code, Source Code Pro, Inconsolata, or VS Code's Menlo and Consolas) for everything but the terminals. The app carries the open ones, under the SIL Open Font License.
- **Sessions that start sessions**: Claude Code, Codex and OpenCode sessions get tools to start other sessions in your projects, wait for them, read them, stop them and message them, as a squad; **New squad…** starts a lead, developers and a reviewer on one goal. On by default and turned off per folder; [what it does, its limits and its risks](docs/guide.md#sessions-that-start-sessions).
- **A command catalog in every terminal**: the slash commands, skills, custom commands, MCP servers, flags and keys of Claude Code, Codex and OpenCode, searchable, with what each one takes, to insert or run in the session; on the phone too, in the chat and in the terminal, where typing `/` suggests them.
- **Installers**: a list of skills, plugins and frameworks for your agents, which you can add to; the session's agent installs the one you pick, in the session or in the background.
- **The Node Knowledge tab**: the project's repositories as code graphs, with codebase-memory-mcp.
- **The Preload tab**: a `local.sh` for the project and for each attached folder, sourced before every session.
- **Your phone as a second seat** (with Axiboard Mobile): see which session needs you, answer it, start new ones, review diffs, stage and commit. The phone talks to your computer over your local network or Tailscale, encrypted end to end, with no cloud relay. Cloudflare or ngrok tunnels are optional.

**Permissions.** At the first start you choose what Claude Code may do without asking. Auto is suggested; until you choose, Claude Code's own setting holds. See [Permissions](docs/guide.md#permissions).

Everything the app does, and how to work on it: [docs/guide.md](docs/guide.md).

## Repository

```
src/        the Electron app: main, workers, preload, common, renderer (React), built into out/
shared/     modules both apps use (@axiboard/shared)
companion/  Axiboard Mobile (Expo) and Axiboard Remote (companion/desktop)
server/     Axiboard Server: Axiboard in a terminal, for Linux servers
test/       node:test suite; testing/ has its helpers and the golden harness
scripts/    build, packaging and maintenance scripts
templates/  the built-in project templates and the catalog of agents
docs/       the guide
```

## Build and run

All the apps carry one version, tagged `vX.Y.Z` when it is released. A release is started by hand on such a tag, and GitHub Actions then builds Axiboard, the Android app and Axiboard Remote, into one draft release. The desktop app, locally (for the others, see [companion/README.md](companion/README.md)):

```bash
npm ci
npm run electron-dev     # a development instance with its own data folder (~/.axiboard-dev)
npm test                 # node:test, then vitest
npm run typecheck
npm run build:mac        # or build:win, build:linux; macOS builds are ad-hoc signed unless CSC_LINK holds a Developer ID (docs/guide.md, Code signing)
```

Every build compiles the program that runs the TinyASR speech models, and a macOS or Linux one git-mq too, the program of the merge queue, so it needs Rust ([rustup](https://rustup.rs)) and, for `build:linux`, the target of each arch it builds, added once: `rustup target add x86_64-unknown-linux-musl aarch64-unknown-linux-musl`. TinyASR needs the target `wasm32-unknown-unknown`. `AXIBOARD_SKIP_GIT_MQ=1` builds without git-mq, and `AXIBOARD_SKIP_TINYASR=1` without TinyASR. A macOS build compiles the program that sees the screen too, so it needs Xcode's command line tools (`xcode-select --install`); `AXIBOARD_SKIP_SCREEN=1` builds without it. More in [docs/guide.md](docs/guide.md#building).

The app keeps its data in `~/.axiboard` and its projects in `~/Axiboard`.

Every build carries herdr-core (`scripts/after-pack-herdr.js`), which keeps sessions running when the app quits and lets a new version pick them up; a build that cannot fetch it stops rather than ship without it. The Windows build for Arm is the exception: herdr-core has none for it, so that app runs its sessions inside itself. Every build, Windows too, also carries the GitHub CLI (`scripts/after-pack-gh.js`) for the Git tab's Pull Requests and Actions views: a `gh` installed on the computer comes first, and the one in the app is used when there is none. A Mac build makes a dmg for Apple silicon (`-arm64`): Intel Macs are not supported.

To use your phone: turn on **Mobile app access** in the app, choose **Add a device** and scan the QR code with Axiboard Mobile to pair. On another computer, **Copy link** gives the same code as a link, to paste in Axiboard Remote. The app listens on port 47200 by default, only while the switch is on.

## Verify a download

Every file of a release carries a signed build provenance (SLSA, Sigstore). Check a file you downloaded with the GitHub CLI: `gh attestation verify <file> --repo Axiumine/axiboard`.

## Axiboard Mobile

Axiboard Mobile, the companion app for Android and iOS, follows and drives your sessions from your phone; Axiboard Remote is the same app for a Windows, macOS or Linux computer. Both are in [companion/](companion/README.md), and the desktop app works without them. They are not in the app stores yet: the [latest release](https://github.com/Axiumine/axiboard/releases/latest) has an APK for Android (`Axiboard-Mobile-…apk`) and the installers of Axiboard Remote, and on an iPhone you [build it yourself](companion/README.md#install-it-on-a-phone).

## Axiboard Server

Axiboard in a terminal, for a Linux server with no graphical interface (x64 and arm64, glibc 2.34 or newer). In your home folder, without root:

```bash
curl -fsSL https://github.com/Axiumine/axiboard/releases/latest/download/install-server.sh | sh
```

A small Debian or Ubuntu may lack a library it needs: `sudo apt install libatomic1`, once.

Or take the deb of a [release](https://github.com/Axiumine/axiboard/releases/latest), or run the Docker image: `docker run -d --name axiboard --stop-timeout 30 -v axiboard:/home/axiboard ghcr.io/axiumine/axiboard-server`, then `docker exec -it axiboard axiboard` (leave with `ctrl+\` then `d`). For the access from a phone, the Docker image also needs `--network host` or a tunnel. It runs while it is open: closing it, or losing the SSH connection, stops schedules, notifications and phone access, while the sessions go on in herdr-core. To keep it on, use `tmux` or Docker. More in [docs/guide.md](docs/guide.md#axiboard-server).

## Contributing

A contribution needs the [Contributor License Agreement](CLA.md) accepted first. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

GNU General Public License, version 3. See [LICENSE](LICENSE). It covers everything in this repository: the desktop app, Axiboard Mobile and Axiboard Remote. Every build carries the licences of the software it includes: Settings › About & licenses in Axiboard, Settings › Computer › Licenses in the other two.
