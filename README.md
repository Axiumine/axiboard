<p align="center">
  <img src="build/icons/256x256.png" alt="Axiboard logo" width="128" height="128">
</p>

# Axiboard: one window for Claude Code, Codex and OpenCode

Axiboard is a free, open source desktop app to run and follow Claude Code, Codex and OpenCode sessions across many projects.

It keeps the sessions, each project's plan and the Git work in the same window, and your phone can connect to it directly, with no Axiboard account and no Axiboard cloud.

- **Start with the tools you already use.** Axiboard runs the command-line tools installed and signed in on your computer, with your own accounts. You need at least one of the three, and `git`.
- **See which sessions are waiting for you.** “Needs you” puts them in one list.
- **Close the app without stopping the work.** Sessions keep running on macOS, Linux and Windows x64 (not on Windows on Arm).
- **Answer from your phone.** Follow sessions, reply and start new ones. The phone talks directly to your computer, end-to-end encrypted, over your local network, Tailscale or your own tunnel. Android has an APK; on iPhone you build the app from the sources.
- **Go from changes to pull request in one place.** Stage by line, browse the commit graph, use worktrees, and follow pull requests and CI on GitHub and GitLab.
- **Keep the plan next to the work.** Each project has a plan and todos that its sessions can read and update.

There is more, such as ready-made agents, sessions that start other sessions, and scheduled tasks: see [Features at a glance](docs/guide.md#features-at-a-glance), or the [website](https://axiumine.github.io/axiboard/), in English and Italian.

## Install

Take the file for your system from the [download page](https://axiumine.github.io/axiboard/download/) or from the [latest release](https://github.com/Axiumine/axiboard/releases/latest). `X.Y.Z` stands for the version.

| System | File | The first time |
|---|---|---|
| macOS 12 or newer, Apple silicon | `Axiboard-X.Y.Z-arm64.dmg` | Open it and drag Axiboard to Applications. Intel Macs are not supported. |
| Windows, x64 | `Axiboard-X.Y.Z-x64.exe` | The installer is not signed. When Windows says it protected your PC, choose **More info**, then **Run anyway**. With Smart App Control on, Windows may block it. |
| Windows on Arm | `Axiboard-X.Y.Z-arm64.exe` | As above. Sessions end when you close the app, and there is no dictation. |
| Debian and Ubuntu, x64 | `Axiboard-X.Y.Z-amd64.deb` | `sudo apt install ./Axiboard-X.Y.Z-amd64.deb` |
| Arch Linux, x64 | `axiboard-X.Y.Z.pacman` | `sudo pacman -U axiboard-X.Y.Z.pacman` |
| Other Linux, x64 | `Axiboard-X.Y.Z-x86_64.AppImage` | `chmod +x Axiboard-X.Y.Z-x86_64.AppImage`, then open it. It needs FUSE 2: the package is `libfuse2`, or `libfuse2t64` from Ubuntu 24.04 on. |

The files with `Mobile`, `Remote` or `Server` in their name are [the app for your phone or another computer](#axiboard-mobile) and [the one for a server](#axiboard-server).

The app keeps its data in `~/.axiboard` and its projects in `~/Axiboard`.

## Your first session

1. Open Axiboard. **Set up Axiboard** says which agents it found on your computer, and gives the command that installs a missing one.
2. In its last step, name a project and add the folder of your code.
3. In the project, press **New session**, pick an agent and write what you want done. If the agent is not signed in yet, sign in there, in its terminal.

**Permissions.** At the first start you choose what Claude Code may do without asking. Auto is suggested; until you choose, Claude Code's own setting holds. See [Permissions](docs/guide.md#permissions).

Each step in detail, and what to do when one stops you: [Install and first session](docs/guide.md#install-and-first-session). Everything the app does, and how to work on it: [docs/guide.md](docs/guide.md).

## A one-minute tour

https://github.com/user-attachments/assets/7d19e2b6-4d05-4579-9714-dd11db761af1

## Axiboard Mobile

Axiboard Mobile, the companion app for Android and iOS, follows and drives your sessions from your phone; Axiboard Remote is the same app for a Windows, macOS or Linux computer. Both are in [companion/](companion/README.md), and the desktop app works without them. They are not in the app stores yet: the [latest release](https://github.com/Axiumine/axiboard/releases/latest) has an APK for Android (`Axiboard-Mobile-…apk`) and the installers of Axiboard Remote, and on an iPhone you [build it yourself](companion/README.md#install-it-on-a-phone).

To use your phone: turn on **Mobile app access** in the app, choose **Add a device** and scan the QR code with Axiboard Mobile to pair. On another computer, **Copy link** gives the same code as a link, to paste in Axiboard Remote. The app listens on port 47200 by default, only while the switch is on.

## Axiboard Server

Axiboard in a terminal, for a Linux server with no graphical interface (x64 and arm64, glibc 2.34 or newer). In your home folder, without root:

```bash
curl -fsSL https://github.com/Axiumine/axiboard/releases/latest/download/install-server.sh | sh
```

A small Debian or Ubuntu may lack a library it needs: `sudo apt install libatomic1`, once.

Or take the deb of a [release](https://github.com/Axiumine/axiboard/releases/latest), or run the Docker image: `docker run -d --name axiboard --stop-timeout 30 -v axiboard:/home/axiboard ghcr.io/axiumine/axiboard-server`, then `docker exec -it axiboard axiboard` (leave with `ctrl+\` then `d`). For the access from a phone, the Docker image also needs `--network host` or a tunnel. It runs while it is open: closing it, or losing the SSH connection, stops schedules, notifications and phone access, while the sessions go on in herdr-core. To keep it on, use `tmux` or Docker: [On a VPS, over SSH](docs/guide.md#on-a-vps-over-ssh) has the steps. More in [docs/guide.md](docs/guide.md#axiboard-server).

## Verify a download

Every file of a release carries a signed build provenance (SLSA, Sigstore). Check a file you downloaded with the GitHub CLI: `gh attestation verify <file> --repo Axiumine/axiboard`.

## Build and run

You need Node.js 24 (24.23.0 or newer, below 25) and the tools that compile native modules: [Prerequisites](docs/guide.md#prerequisites) lists them for each system. The desktop app, from a clone of this repository (for the phone app and Axiboard Remote, see [companion/README.md](companion/README.md)):

```bash
npm ci
npm run electron-dev     # a development instance with its own data folder (~/.axiboard-dev)
npm test                 # node:test, then vitest
npm run typecheck
npm run build:mac        # or build:win, build:linux; macOS builds are ad-hoc signed unless CSC_LINK holds a Developer ID (docs/guide.md, Code signing)
```

Every build compiles the program that runs the TinyASR speech models, and a macOS or Linux one git-mq too, the program of the merge queue, so it needs Rust ([rustup](https://rustup.rs)) and, for `build:linux`, the target of each arch it builds, added once: `rustup target add x86_64-unknown-linux-musl aarch64-unknown-linux-musl`. TinyASR needs the target `wasm32-unknown-unknown`. `AXIBOARD_SKIP_GIT_MQ=1` builds without git-mq, and `AXIBOARD_SKIP_TINYASR=1` without TinyASR. A macOS build compiles the program that sees the screen too, so it needs Xcode's command line tools (`xcode-select --install`); `AXIBOARD_SKIP_SCREEN=1` builds without it. More in [docs/guide.md](docs/guide.md#building).

Every build carries herdr-core (`scripts/after-pack-herdr.js`), which keeps sessions running when the app quits and lets a new version pick them up; a build that cannot fetch it stops rather than ship without it. The Windows build for Arm is the exception: herdr-core has none for it, so that app runs its sessions inside itself. Every build, Windows too, also carries the GitHub CLI (`scripts/after-pack-gh.js`) for the Git tab's Pull Requests and Actions views: a `gh` installed on the computer comes first, and the one in the app is used when there is none. A Mac build makes a dmg for Apple silicon (`-arm64`).

All the apps carry one version, tagged `vX.Y.Z` when it is released. A release is started by hand on such a tag, and GitHub Actions then builds Axiboard, Axiboard Server, the Android app and Axiboard Remote, into one draft release.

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

## Contributing

A contribution needs the [Contributor License Agreement](CLA.md) accepted first. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Acknowledgements

Workboard takes ideas from [MRNote](https://github.com/mrnote-ai/MRNote) ([mr-note.com](https://mr-note.com)). It contains none of its code.

## License

GNU General Public License, version 3. See [LICENSE](LICENSE). It covers everything in this repository: the desktop app, Axiboard Server, Axiboard Mobile and Axiboard Remote. Every build carries the licences of the software it includes: Settings › About & licenses in Axiboard, Settings › Computer › Licenses in Axiboard Mobile and Axiboard Remote.
