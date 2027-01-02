# Axiboard Mobile

The phone companion of [Axiboard](../README.md), the desktop app: browse and manage your Claude Code, Codex and OpenCode sessions and projects from your phone.

The app talks directly to the Axiboard desktop app running on your computer, over your local network or your own [Tailscale](https://tailscale.com/) network. There is no cloud relay and no account: the phone and the computer only ever talk to each other, and every message between them is encrypted end to end.

**Axiboard Remote** is the same app for a computer: install it on a Windows, macOS or Linux computer and drive Axiboard on another one, with a sidebar, the keyboard and the mouse. See [On a computer](#on-a-computer).

## What it does today

- **Six places in the bar**: Needs you, Projects, Terminals, Agents, Files and Settings, each with its number. The computer's name on top switches computers and opens the Task Manager and Stats; the search and the notifications are on every page.
- **Needs you**: what waits for you in every project, on one page. A permission shows the whole command, with **Allow** and **Deny**; under it are the sessions at work and the ones not read yet. In a session the same request is above the message field, with the way to the terminal, and a project's Overview has it on top.
- Pairs with a computer by scanning the QR code from Axiboard's **Mobile app access** dialog.
- **Demo**: **Try the demo**, on the pairing screen of an app with no computer, opens it on made-up sample data: projects, sessions, chat and terminal, plans, files, Git, usage, processes and notifications. A message gets a canned reply. No computer and no network; nothing is saved, and **Leave demo** is on every screen (`src/demo`: the app's calls are answered in memory by `DemoClient`, which stands in for the connection; its hello lists what it answers, so the rest stays hidden).
- **More than one computer**: Settings › Computer lists the paired ones; the name on top of each page switches from one to another. One is connected at a time, and notifications come from that one. Two Axiboards on one computer count as two, told apart by their port.
- **Projects and sessions in one list**: **By project**, **By agent** or **All sessions**; the checkbox with the number of **empty** projects shows or hides those without sessions. The search has the buttons of an editor (match case, whole word, regular expression) and **Tt** for the titles only. A session's row says what it is doing, its project, track and agent, who started it and how many it started, then its figures.
- **Session map**, the button before New project: who started whom, the questions asked to agents and the files and pages that came out, as a map or as an indented tree (a phone starts on the tree). A tap on a card shows its facts and lights its chain; it opens beside the map (over it on a phone) or where it lives, and a long press gives its usual menu. Filters dim or hide the rest, and what is in sight is exported as SVG, PNG or Markdown. A small map in the bottom left corner shows all of it, with a frame on what is in sight; a tap or a drag there moves the map. It needs a computer that has the session map.
- **Terminals**, with the filters, sorts and groups of the desktop's Session Overview: the open sessions with their live state (working, waiting for you, unread, running), and the closed and archived ones when asked for, with their last message and **Resume**. **Filter & view** filters by status, pinned, CLI, period and place, sorts six ways in either direction and groups by folder, project, CLI, kind, status, period, pinned or who started them; the list keeps its order until you re-sort it. The search finds titles and folders and, with **Search in messages**, what was said in the first or last messages or all of them. A project has the same list for its own sessions, on its Sessions tab. On a computer (Axiboard Remote) and on a tablet the sessions are also the desktop's Session Overview: a card for each open session with its live terminal (the six on screen at a time), a closed one as a light card with **Resume**, and **Maximize** for one terminal on the whole page; a phone keeps the list. Unread and waiting-for-you are the same marks the desktop shows: opening a session on the phone reads it on the computer too.
- Opens a session as a **chat** (the conversation, with tool calls you can expand) or as a **live terminal** (xterm.js), with keys a phone keyboard lacks (Esc, Tab, arrows, Ctrl-C, Shift+Enter) and a line to type into. In the terminal a tap opens a file's path, a web address, and the `axiboard-ui://` link of an interface an agent showed; a hyperlink whose text may say another address is shown before it opens. In the chat, the button under the two arrows lists your prompts and takes you to one. A message is kept in the field while the CLI shows a menu in place of its prompt, as its Enter would answer it.
- **Dictation** in the chat's field: the microphone at its end sends what you say to the computer, as you say it, and the computer writes it (up to two minutes at a time). The text goes where the cursor is and waits there to be sent; nothing said there is ever a command, and nothing of it is kept. The microphone is open only while its strip is in sight: another tab or screen over the chat, another app in front or no sound for a few seconds (a call, an alarm) close it, and what was said is written. On Linux Electron does not say that the screen is locked: there the login service is asked every five seconds while a dictation lasts (`desktop/src/lock.ts`), and without it the microphone closes when the window loses the focus, or after the two minutes. The microphone is there only when the computer has an engine for it, and the permission is asked for at the first tap (`src/dictation`).
- **Settings › Voice**: the speech engines of the computer, each with its size and its licence before it is downloaded there, how far the download is, and Cancel, Use and Delete; a download goes on when the app is closed. The language and the model for commands, picked among those that Ollama has on the computer (a new one is downloaded there), and a try of the dictation whose text goes nowhere. What opens the computer's microphone or lets sessions see its screen (always listening, the shortcuts, which microphone) is shown and changed only on the computer, which refuses it from a device (`src/settings/speech.ts`, `src/settings/local-model.ts`). In Settings › CLIs, **Who does the work** has the computer's lists of models and efforts, and any other name can still be written.
- **The voice's board**, to look at: what the voice of the computer is at (it listens, thinks or works), the goal of its plan, how far each step is, who thought of it and how many texts left the computer for it. A bar under every screen tells of a plan that is open; the page opens from there, from Settings › Voice and from the command palette. A plan that is being carried out can be paused and stopped here; it is approved, changed and gone on with only at the computer, which refuses that from a device. What was said, the texts that left and the words of a step that uses the screen never come here (`src/voice`, `src/main/remote-voice.ts` on the computer).
- **Photos with notes on them**: a photo taken or chosen for a session opens first in an editor, to crop it, turn it, and draw on it by hand or with arrows, circles and boxes, in six colours and three sizes; two fingers zoom. What is added is what is seen, at the photo's own size. A picture attached already opens there with a tap, until it is sent.
- Loads a long conversation's earlier messages: scroll to the oldest one and tap the button for 10 more, or hold it and slide up to choose how many, 10 at a time up to 100, then let go
- **Fit to phone** resizes the session's terminal to the phone while you look at it; the computer gets its own size back when you leave.
- Starts a new Claude, Codex, OpenCode or terminal session in a project, track or folder (**Choose a folder…** takes any of the computer's, one never used too), with a first message and the same options as the desktop; resumes (with or without changed options) and forks (not OpenCode sessions yet).
- Renames, pins, moves to a project or to a new track of its own, marks as read or unread, archives or stops a session (long-press a row). The button beside “+ N older” archives those, and the menu of a closed session all of its conversation. A session can be set aside until later, lists its pull requests and the changes it made (with Undo); the lists group by next step.
- Shows which session started a session: a `↳` chip with its title (and the session's name in their squad) on its row, and **Launched by** under the session's header, which opens it. The settings of sessions started by sessions are in Settings › CLIs.
- Shows a system notification when a session needs you, finishes its turn or wants to change a file, also while the app is in the background; a tap opens it. When the phone does not allow the app's notifications, a banner at the top says it instead, while the app is open. On Android a foreground service keeps the connection to the computer for that, with a notification of its own and some battery use (Settings › Computer turns either off). Everything goes straight from your computer to your phone: no push service.
- **Notifications**: the computer's notification center, unread, read and archived, the same list on the computer and on every paired device: what you read, archive or delete here is there too. A tap opens the session. What you asked an agent to notify you about is here as well, with a system notification of its own.
- **Send**, in Notifications: a text and files (photos and videos too, up to 500 MB each) from this device to the computer and the other paired devices, all of them or the ones you tick. On a computer the files can be dropped or pasted as well. What another device sends is a line of its own here: a tap opens its text, to copy, and its files, to save or share. The computer keeps them for who is offline (`src/notifications/send.ts`).
- **Projects**: active, snoozed and done; a project's plan and todos to tick, add to, move, delete (with Undo) and start a session on; its tracks, sessions, schedules (run now, pause, edit) and folders, each with the button of its repository's page; snooze (until a time you write, too), finish, rename, add tracks and attach folders, in place or as a worktree (from the ⋯ of a project, or by long-pressing it in the list). Starred projects, and each project's pinned sessions, go in the order you drag them into by the handle at the end of their row. **New project** takes several folders, worktrees and a template; a project's **Tasks…** run its folders' `.vscode/tasks.json`; schedules have conditions, templates and a calendar.
- **Files**: browse a project's folders with file-type icons, read and edit text and Markdown, look at images, and search and replace across a folder (query with match case, whole word and regular expression, files to include and exclude, results by file, replace one match, one file or all).
- **Git**: what changed in each repository, as a list or a tree, with diffs, and Merge Changes, Staged Changes and Changes with stage and unstage for a file, a hunk or the lines you pick; the **Git Graph** with branches, tags, stashes and uncommitted changes, each commit's files and diffs, and its actions (check out, merge, rebase, push, pull, fetch, branch, tag, cherry-pick, revert, reset, stash), asking first for the ones that lose work. It writes a commit message from what is staged, and the graph has the repository's settings and remotes.
- **Worktrees**: every git worktree of a project's repositories, with their state and the sessions running in each; create one (new, existing or remote branch, or detached, with the local files to copy and the post-create command), start a session in it, attach or detach it, lock, move, repair, prune, remove it or all the merged ones, and change the worktree settings.
- **GitHub Actions** (Git → Actions): the workflows and their runs, filtered by status or with GitHub's qualifiers; a run's jobs as stages, annotations and artifacts; a job's steps and their logs as each step finishes; Run workflow, re-run, cancel, delete, review deployments; caches, runners and deployments. Through the computer's GitHub CLI. Also the pending jobs. **GitLab**: merge requests, issues and pipelines, with run, schedules, runners, environments and the CI file. Pull requests, merge requests and issues are created and edited here too.
- **Project settings**: the name, where sessions start, the attached folders with their branch and the worktree branch, the tracks with their start folder and CLI, and marking the project done (asking first about running work, schedules and worktrees), waking or removing it.
- **IDE diffs**: a change Claude proposes in a session with IDE emulation, started on the computer or here, to accept or reject from the phone. The new text can be edited before it is accepted.
- Usage limits of Claude and Codex, and Claude's recent activity.
- **Files and Plans** share a tab, with a switch on top. **Plans**: the plans Claude Code wrote on the computer, grouped, sorted and filtered (by project, folder, date and session) as there; a plan opens formatted, to read or edit. The search looks inside the plans and the files too. A pinned file goes up and down from its menu, a project is pinned to the top from the ⋯ of its group, and **Select** ticks several files, to pin, unpin or take off the list together.
- **Files**: the files other apps opened on this phone, then the computer's opened, pinned and agent files (CLAUDE.md, AGENTS.md, memory); pin a file or take it off the list with a long press.
- **Opens Markdown files from other apps**: Axiboard is among the apps Android's "Open with" and iOS's Files app and share sheet offer for `.md` files. The file opens formatted (or as you last left it), can be edited and saved to the original when the other app allows it, or saved as a copy through the share sheet (a save that finds a change the other app made meanwhile asks whether to reload it or to write over it); it stays under "On this phone" in the Files tab, with a copy of its text for when the original is out of reach. It needs no computer. This takes a development or release build: Expo Go registers neither the intent filter nor the document type (`app.json`, and the local module `modules/axiboard-documents`).
- **The computer's setup**: folder settings, Claude accounts, language servers, Node Knowledge, installers and Axiboard's own update; downloads of CI logs, artifacts and the activity history; **Continue in…** and **New squad…**; a command palette, the interfaces agents show with `show_ui`, and the merge queue with its live dashboard.
- Reconnects on its own when the computer comes back, picking each terminal up where it left off, and says why when it cannot.
- **Agents**: make, change, approve and use your agents, and squads of them, as on the computer: instructions, memory, skills, actions, trials, settings, export and import; start sessions with them, ask them, have them review work, try a task with two of them and hand them work for the night. A session shows its agent, and the list filters and groups by it. Settings of the microphone, the screen and the mouse stay at the computer ([what differs](../docs/guide.md#on-a-phone-and-in-axiboard-server)). With an older Axiboard on the computer you can only read agents and start sessions with them.
- **Share to Axiboard** (Android only): a text, a link or an image from another app opens **New session** with it; nothing is sent until you tap **Start**.

## On a computer

Axiboard Remote (`desktop/`) is this app in an Electron window: the screens are the same, laid out as the desktop app has them (`src/computer`), and `src/shell` puts the system's keychain, files, notifications and connections where a phone has native modules.

- **Pair**: on the computer that runs Axiboard, open **Mobile app access** › **Add a device** and click **Copy link** (Axiboard 1.5.0 or later); paste it in Axiboard Remote, or open the `axiboard://` link there. Its camera reads the QR code too. The link works once, within ten minutes, while that dialog stays open.
- A right click does what a long press does on the phone. Enter sends a message and Shift+Enter makes a new line. Files dropped on a session, or pictures pasted in it, go with the next message; dropped on a project's Files tab, they are uploaded.
- In the terminal, Ctrl (Cmd on a Mac) and a click on a file's path opens it; a click alone opens a web address or an interface's link. On Windows and Linux Ctrl+C copies the selection, if there is one.
- With **Stay connected in the background** on (Settings › Computer), closing the window leaves the app in the tray (on a Mac, in the Dock), and its notifications keep coming.
- The keys of the paired computers are sealed by the app's secret box: with the system's keychain or, in a build made on a Mac, with a key of the app in the login keychain (`docs/guide.md` of Axiboard, Code signing). A Linux without one (GNOME Keyring, KWallet) is told so when pairing.
- **Laid out as Axiboard is**: the computer in use on top, the strip of icons with their numbers (Projects, Agents, Files, then Terminals and the other pages), what needs you over the lists, a project's header on one row, one band over a session (Fit to window, Find and the size of the text are in the terminal's corner; Find in chat is in the session's menu), a page that splits, Git with its views and commands in one row and the history in columns, an index of the pages of Settings, a project's header with its folders and actions, Stats, the Task Manager and Settings in the workspace, the status bar at the bottom (a click on the computer's name chooses another). View › Zoom makes everything larger or smaller; used with the fingers it is a little larger by itself, and it stays above Windows' touch keyboard. The bell opens the notifications in a bubble over the sidebar, as there.
- **Windows of their own**, wherever DeX has them: the button beside a project's tab, in Stats, in the Task Manager, in Notifications, in a note, over a repository's changes, a pull request's page, a session's commands and a session itself (its menu, or all the open ones the Sessions tab shows with the button after New session). Each has a connection of its own to the same computer; what is opened from one (a file, another session) shows in the main window, as on the desktop. Closing one saves its note, and asks about edits that were not saved.
- Not on a computer: opening Markdown files from other apps.

To build it, see [Releasing](docs/releasing.md#axiboard-remote-from-your-computer).

## Use it with Expo Go

You need Axiboard on the computer, and [Expo Go](https://expo.dev/go) for SDK 58 on the phone. The phone and the computer must be on the same network (or the same Tailscale tailnet).

1. Clone the repository, and start the app's dev server from this folder on the computer:

   ```bash
   git clone https://github.com/Axiumine/axiboard.git
   cd axiboard/companion
   npm ci
   npx expo start
   ```

2. Open it on the phone: scan the QR code in the terminal with the iPhone camera, or from Expo Go on Android.
3. In Axiboard on the computer, turn on the **Mobile app access** switch in the sidebar header. With no phone paired yet, it shows a pairing QR code.
4. In the app, tap **Scan the pairing code** and scan that QR code, then **Pair**.

Expo Go does not include the background connection (`modules/axiboard-keepalive`): there, notifications come only while Expo Go keeps the app running. In Expo Go, scan the pairing code from inside the app: the phone's own camera cannot open `axiboard://` links, because Expo Go does not register that scheme. A development build (`npx expo run:ios` / `npx expo run:android`) does.

The pairing code works once and expires after two minutes. To pair again, right-click the switch on the computer and choose **Pair a phone…**. To remove a phone, right-click the switch and choose **Phones and port…**.

## Install it on a phone

Expo Go is the quickest way to try the app. The app is not in the stores yet. Every [release of Axiboard](https://github.com/Axiumine/axiboard/releases) has an Android APK, beside the desktop app; a build can also be made on your computer, for the stores or as an APK (`npm run build:apk`): see [docs/releasing.md](docs/releasing.md). To build it yourself instead:

- **iPhone, free Apple ID.** On a Mac with Xcode, plug the phone in and run `npx expo run:ios --device --configuration Release`. Xcode signs the app with your personal team (add your Apple ID in Xcode › Settings › Accounts and pick the team when asked). An app signed this way stops opening after 7 days: run the same command again to reinstall it.
- **iPhone, Apple Developer account.** Build with EAS and install through TestFlight: `npx eas-cli@latest build:configure`, then `npx eas-cli@latest build --platform ios` and `npx eas-cli@latest submit --platform ios`.
- **Android.** With Android Studio's SDK installed, `npx expo run:android --variant release` builds and installs a release APK on a phone connected over USB (with USB debugging on). To build an APK to share instead, use EAS: `npx eas-cli@latest build:configure`, set the profile's Android build type to an APK, then `npx eas-cli@latest build --platform android --profile preview`.

A build of its own registers the `axiboard://` scheme, so the phone's camera can open a pairing QR code directly.

## How it works

- With the switch on, Axiboard listens on every network interface, on port 47200 by default. With the switch off, nothing listens.
- The pairing QR code carries the computer's addresses, its public key and a one-time code. The phone makes its own key pair, keeps the secret key in the iOS keychain or the Android keystore, and registers its public key on the computer.
- Each connection starts with a handshake in which both sides prove their keys, then uses fresh keys for that connection only (NaCl box, via [tweetnacl](https://github.com/dchest/tweetnacl-js)).
- One WebSocket carries requests, replies and live events. The phone can only call the methods the computer allows.

The protocol lives in one file shared with the desktop app, in [`shared/`](../shared) with the other shared modules, linked as `@axiboard/shared` (`file:../shared`).

## Development

```bash
npm test              # Jest: the protocol client, pairing links, sessions, projects, Git, diffs, usage
npm run typecheck
npm run lint
npm run build-terminal # rebuild the terminal page from @xterm/xterm (also runs after npm install)
node scripts/build-file-icons.mjs # rebuild the file icon subset from material-icon-theme
```

Add dependencies with `npx expo install <package>`, so their versions match the Expo SDK. Keep to modules Expo Go includes, so the app keeps running in Expo Go.

## License

GNU General Public License, version 3, as the desktop app. See [LICENSE](../LICENSE). The terminal's font, Adwaita Mono, is under the SIL Open Font License 1.1, and the file icons are a subset of the MIT-licensed Material Icon Theme; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
