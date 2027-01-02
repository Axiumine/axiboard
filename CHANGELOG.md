# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Axiboard Server's **Node Knowledge** does what the desktop's does: the whole architecture and its call cycles, search filters and **More**, a symbol's outline, trace and file, a trace graph opened step by step, runtime trace import, the options of **Impact**, saved queries, file checks, and the Lens's address to open from another computer. Its Files search can include the files Git ignores.
- Axiboard Server's projects have the desktop's header and **Settings** tab and only the tabs that fit them, open on their Overview and then on the tab you left, show their picture where the terminal draws pictures, and mark the tasks that run in them.
- Axiboard Server's **New project** is one form beside what Create will make, with a branch of its own for each worktree, the repositories inside a folder one by one, and an icon.
- Axiboard Server snoozes a project until a time you write, lists under **Preload** the sessions to restart, deletes old data from a day of your choice with the history downloaded first, adds a file of any size to a project, and copies the web address of a folder's repository.
- Axiboard Server's **Plan** and **Todos** show which sessions worked on an entry and open them, mark an entry for the factory or build it, show the progress of the plan, and undo a delete.
- Axiboard Server says when a plan could not be moved out of its files yet and tries again, names a session that still writes those files, and opens the backup folder.
- Axiboard Server's **Plans** has the desktop's groups, filters and sort, searches the texts, edits a plan file, and follows a plan that a session is writing.
- Axiboard Server saves a project's note as you write it and follows changes made elsewhere; the project menu marks a note that has text.
- Axiboard Server's **Overview** places its widgets as you composed them on a wide screen, opens the file, note, phase or function a line names, and shows a web address to open or copy.
- Axiboard Server's command palette runs the desktop's commands: new sessions and **Start a session…**, Git, each project tab, each page of Settings, the theme, compacting and updates. It lists the ones used last first, and projects and sessions once you type.
- Axiboard Server has a key after `ctrl+]` for the everyday commands (a capital letter), and the desktop's shortcuts that a terminal can send work there too.
- Axiboard Server has **Settings › Shortcuts**: every command with its keys, recorded as you press them, removed or reset, and it tells you when two clash (`ctrl+]` then `h`).
- Axiboard Server's **Improve prompt** (`ctrl+]` then `shift+b`) reads what is typed in the session's terminal, shows the original with the rewrite, and replaces or inserts it as the desktop does.
- Axiboard Server shows a task's output in a real terminal, with colours, `ctrl+c`, the arrows and its size.
- Axiboard Server runs the tasks of worktrees and of folders outside a project, and says how many run or failed in each folder.
- Axiboard Server's **Activity** lists the largest outputs and the actions of a tool or command, shows an action in its conversation, schedules the review and downloads the history by parts and dates.
- Axiboard Server's **Stats** has the map of the year, the last 30 days, the streaks, the tokens of each model and the plan of the account.
- Axiboard Server's **Installers** edit the install prompt, copy it for a plain terminal and show several categories.
- Axiboard Server's **Commands** opens the file of your skills and commands, and opens from the Chat with `/`, where **Insert** writes in the message box.
- Axiboard Server's **Factory** tab counts the jobs that wait for you, and opens a job that asks, or whose spec waits, ready to be answered.
- Axiboard Server's Factory opens or copies a job's pull request, filters the queue by title and picks among the free OpenRouter models.
- Axiboard Server's scheduled tasks say when they run next and ran last, and which starts were skipped.
- Axiboard Server's editor of a scheduled task has **Start from** as the desktop does, and the menus of a project and of a track make a new one.
- Axiboard Server's History and Changes do what the desktop's Git menus do, with their dialogs and defaults: merge, rebase (interactive in a terminal), push with its remotes and force, tags, stashes, resets, cherry-pick and revert (Graft and Backout in Mercurial), issue pages and new pull or merge request forms from a branch, and a terminal in the repository (`shift+o`).
- A commit made in Axiboard Server shows what its hooks print while it runs, and `esc` stops it, also after you leave the view and come back; its Merge queue tab counts what waits for you and saves a rejected commit as a trial.
- Axiboard Server's Settings have the desktop's pages in its order, with their search: Editor (Vim Mode, Usages, Language Servers), Claude Code's accounts, **While you are away**, Agents & Squads and the pages beside them.
- In Axiboard Server **Accent Color** applies to the Axiboard theme, dark and light.
- In Axiboard Server the switches **Show agent questions as cards** and **Syntax highlighting** work in the Chat.
- Axiboard Server installed by `install-server.sh` downloads a new version and restarts into it from inside, after checking its SHA-256 (and its build provenance, where `gh` can, asking again when `gh` could not check it) and asking; **Settings › Application › Updates** has Check for Updates, **Stop the download** and the release notes.
- Axiboard Server guides the first start: the agents installed and how to get one, the permissions of Claude Code, notifications to try, a phone to pair and a first project, each to skip. **Settings › Application › Set up Axiboard** opens the steps again.
- Axiboard Server has **Quit and Stop All Sessions** in the command palette.
- Axiboard Server shows its log from the check of the installation (`l`) and from the command palette: followed and searched, its last lines copied, a copy saved to send.
- While a phone can see a working session, or the software factory works, Axiboard Server keeps the computer from going to sleep on its own, where `systemd-inhibit` is there.
- Axiboard Server has **Settings › Application › Support**, and after an hour of use asks for a star on GitHub under the side bar.
- Axiboard Server's History has the desktop's Branches list (`b`): branches and tags by repository with Show Remote, sort, search, All, None and Invert, and applies the graph's columns, dates, muted commits, combined labels and what opens at the start.
- In Axiboard Server's History an open commit shows its whole message, follows its parents and children, lists its files as a tree with their actions, and keeps a code review; `h` jumps to HEAD and `t` to the stashes.
- Axiboard Server shows authors' pictures in the History when they are turned on, where the terminal draws images, and asks before it uses a self-hosted GitLab for them.
- Axiboard Server finds text across every file of a commit, asks who changed a file from its diff, and opens or edits it at the changed line.
- Axiboard Server's editor marks changed lines and takes one change back; in Changes you pick lines with Shift or the mouse and can discard one hunk.
- In a Mercurial project Axiboard Server says Graft, Backout, Shelve and bookmark, and no longer offers what Mercurial does not have.
- Axiboard Server opens the impact of a change in Node Knowledge from History, Changes and Worktrees.
- Axiboard Server tells you when a session needs you or finishes: a notification of your terminal where it can show one, its bell, and the number of sessions that wait in the window's title, as **Settings › Notifications** says.
- Axiboard Server shows several sessions side by side: split right or down (`ctrl+]` then `v` or `s`), move between the panes, drag their borders, show one alone, and find the split again after a restart.
- Axiboard Server has the Session Overview (`ctrl+]` then `g`) and a project's Cards: every open session as a card with its live terminal, closed ones when asked, with filters, groups, pages, search, maximize and sessions docked beside them.
- In Axiboard Server a split starts a session like this one, another CLI, a terminal or a configured session, adds an open session to it, and makes the sizes even.
- Axiboard Server has the actions of a session on `ctrl+]` then `m`, in the command palette and on a right click, whatever view is on screen.
- Axiboard Server's command palette shows the keys of each command.
- Axiboard Server keeps a message written in the Chat and not sent yet, across restarts too.
- Axiboard Server draws PNG, JPEG, GIF and WebP pictures in Files.
- Axiboard Server finds text in a diff, goes to the next and previous change and file, and shows a diff side by side on a wide screen.
- Axiboard Server has a header over a session's terminal and Chat, with its state, CLI, context used, project and branch, and its actions.
- Axiboard Server has a status bar with the sessions, memory, disk, the limits of Claude and Codex and when they were read, the phone access with the devices connected, what it is doing and the version that runs.
- Axiboard Server's side bar has the desktop's marks and the menus of sessions and projects, folds projects, and can be resized and hidden.
- In Axiboard Server `ctrl+]` then `k` or `j` goes to the previous or next open session, and `d` does the desktop's **New, for where you are**.
- Axiboard Server's **Needs you** lists what waits in every project, on the side bar too, and answers it there.
- Axiboard Server's Chat shows the whole command a permission is asked for, and allows or denies it.
- Axiboard Server shows a question of Axiboard over any page, and answers it there.
- At a limit, Axiboard Server offers to continue at the reset time or in another CLI, and to stop a session that waits to go on.
- Axiboard Server tells you that a session is back from **Later**, and that one has gone quiet.
- Axiboard Server finds text in a session's terminal, and scrolls it by keys.
- Axiboard Server opens the links of a terminal: files at their line, shown interfaces, and web addresses, which it copies.
- Axiboard Server shows beside a terminal the changes an agent proposes, to accept or reject whole or change by change, and the files it opens.
- In Axiboard Server, `open_in_axiboard` takes you to the session or the project tab an agent asks to show.
- Axiboard Server has **Browse files** on every session: the tree of its own folder, to open, copy paths, rename and move to the Trash.
- Axiboard Server's Settings have **Max Visible Sessions**, **Session Max Age** and **Number of Unread Notifications**.
- `axiboard-server --attach` opens a second window on the Axiboard Server that runs, as over a second SSH login: the same sessions, with a place and a size of its own. The first window asks you first, with a code both show; a terminal inside one of Axiboard's sessions is refused.
- In Axiboard Server's **Changes to review**, single changes are taken or left, and an edited text is saved without answering.
- Axiboard Server's opened files follow what is written to them on disk, and those beside a terminal come back after a restart.
- A session that died keeps its last output in Axiboard Server, on its card and its terminal.
- Axiboard Server's Sessions list filters by several CLIs, agents and places at once, shows the closed sessions of one conversation as one row, and searches while you type.
- Axiboard Server's side bar groups sessions by time, track, state, next step or who launched them, with "+ N older".
- Axiboard Server has the actions of a folder and of a project where sessions are listed: new session, tasks, schedules, folder settings, archive all, add a folder and hide.
- Axiboard Server opens on the place you left, or on a start page with your latest sessions.
- In Axiboard Server a session's menu opens the session it continues or that launched it, those it launched and the squad's messages, and copies its ID.
- Axiboard Server's Chat has a message box with completion of commands, agents and files, Improve, attachments and pictures.
- Axiboard Server's Chat has actions on messages, previous and next prompt, and the interfaces agents show, to use.
- Axiboard Server's **Continue in…** takes an agent or none, and **New session** has an agent's actions and the attached folders.
- Axiboard Server resumes, resumes with options and forks from under the Chat of a stopped session, and forks a running one.
- Axiboard Server has **Commands** in the menu of every session, also of one that is in no project.
- In Axiboard Server a session that ended before it saved a message is started again as it was.
- In Axiboard Server `?`, or a click on the `…` of the last line, lists every key of the view and runs the one you choose.
- Axiboard Server's **Send** picks files by walking folders, and a message from another device is read whole, copied and its files saved.
- Axiboard Server's **Agents** tab is laid out as in the desktop app: **Catalog**, **Used** and **Squads** with one search over them, the last sessions under an agent, and every choice of **New agent**.
- Axiboard Server has the catalog of ready agents, with the skills of each, where they come from, and **New session**, **Ask**, **Customize** and scheduling.
- In Axiboard Server you create, change, copy and delete squads of agents, and start one in a project.
- Axiboard Server has **Agents & Squads**, also linked from Settings, with the squads and the agents exported and imported as JSON files.
- Axiboard Server exports an agent to a folder, and imports one or a Claude Code subagent, after you have read what it saves or makes.
- In Axiboard Server a model can write an agent, memories, a skill, the lessons of a finished phase or a tidier memory. You read the whole text and say yes before it is sent.
- An agent's page in Axiboard Server has the eight sections of the desktop app, with trials, reviewer calibration, changes that wait shown as differences, and **Move to the repository**.
- In Axiboard Server an agent you ask can read your session, its answer goes back to your prompt without being sent, and a session can ask an agent.
- Axiboard Server shows what a branch changed, checks that a test failed before, says who changed a file, asks an agent for a review and tries a line of the plan with two agents.
- Axiboard Server can require a review before a change lands, and gives agents to the merge queue's fixer and the software factory's reviewers.
- Axiboard Server has **Hand over tonight** and **While you are away**, with the quota reserve, the night's hours and the morning summary.
- Axiboard Server sends a pull request with failed checks back to the agent that wrote it, and lists in **Activity** the references that no longer hold.
- In Axiboard Server an action of an agent can have a key after `ctrl+]`, and its prompt can be used in a scheduled task.
- Axiboard Server's **Commands** lists the agents and squads a session can name with `@`, and the review of a project's agent setup opens a changed file.
- In Axiboard Server the agent of a session, on its header and its card, opens the agent's page.
- Axiboard Server's editor has tabs, kept across restarts, with pin, close others, to the right and saved, a list of the open files, and Go Back and Go Forward.
- Axiboard Server keeps text not saved yet, as the desktop does, and brings it back after a lost line, a crash or a restart, also for a file renamed or moved in its tree. It lists the files with unsaved changes.
- Axiboard Server has New Untitled File, in the editor and in the command palette.
- Axiboard Server's editor has the desktop's commands on the text, several cursors, Vim mode, a status line and colours for the usual languages.
- Axiboard Server's editor uses the project's language servers: errors and warnings, suggestions, signature help, hover, go to definition and usages, and rename.
- Axiboard Server checks the syntax of JSON, YAML and dotenv files, and formats a file or a selection.
- Axiboard Server previews Markdown, JSON, HTML, PDF and PowerPoint files (`ctrl+t` goes between text and preview).
- Axiboard Server's file tree has the desktop's menu (`.`): add to a chat, Open With, compare, open to the side, Find in Folder and Move files here.
- Axiboard Server's Opened files pins and orders files and projects, opens several at once or a file by its path, and lists the unsaved changes first.
- Axiboard Server's Timeline opens a file at a version, shows a commit in History, and copies its ID and message.
- `axiboard-server file…` adds those files to Opened files and opens them.
- Axiboard Server shows the conflicts of a pull request or merge request: choose the lines of each or write your own, then commit and push, or ask an agent.
- Axiboard Server starts a session on a GitHub or GitLab issue or a merge request, shows the sessions that worked on it, and can give a GitHub issue to the factory or to two agents.
- Axiboard Server's issues have the forge's search, filter menus and sort.
- On an issue Axiboard Server edits, hides, quotes, reacts to and deletes messages, and locks, pins or deletes the issue; on GitLab it also sets the due date and makes it confidential.
- Axiboard Server's new issue has the repository's templates, assignees, labels, milestone and, on GitLab, confidential, and keeps what you wrote.
- Axiboard Server shows labels in their colours, and the pictures of descriptions and comments. A picture on an address of the computer or of a private network is not read, but for the project's own GitLab.
- Axiboard Server searches pull requests by title, description, comment and changed file, filters them by author, and lists several repositories together.
- Axiboard Server copies a prompt about the pull requests shown.
- Axiboard Server's merge requests have search, filters and sort.
- Axiboard Server's new merge request has templates, assignees, reviewers, labels, milestone, draft, squash and delete source branch.
- Merging a merge request in Axiboard Server asks about squash and deleting the source branch, and its page shows the pipeline, approvals, threads and rebase.
- Axiboard Server shows every difference of a pull request, commit or merge request on one page, with the viewed marks of a pull request.
- Axiboard Server says when other open requests change the same files.
- On a pull request Axiboard Server shows the factory's job that made it, opens a check in Actions, copies commit hashes, and saves a closed one as a trial.
- Comments, replies and descriptions in Axiboard Server have a Markdown preview and are kept as drafts until the forge takes them.
- Axiboard Server's job logs have colours, search, folding of groups and steps, and the time of each line, and follow a GitLab job that runs.
- Axiboard Server's Actions have filter menus for the runs, a graph of the jobs by stage, the run time of each job, a warning when GitHub's hourly budget is almost used up, and more of the workflow, cache and deployment pages.
- Axiboard Server's pipelines have filters and refresh by themselves, open downstream pipelines, hide the values of variables, and show the CI file of any branch and its merged YAML.
- A paired phone can dictate to Axiboard Server: the server's computer writes what is said with the desktop app's speech engines, which its packages carry the programs for (`transcribe-cpp`, TinyASR). It opens no microphone of its own.
- Axiboard Server has the voice: `ctrl+]` then `y` opens a field to type what to do, and a paired phone can dictate it. It shows the plan of a task, to approve with two keys, and undoes what it did. It opens no microphone and has no screen.
- Axiboard Server's **Settings** have **Voice** (speech engines, language, the models of Ollama and what is done without asking), and **CLIs** has who thinks a task through and who may think about your tasks.

### Changed

- In Axiboard Server, one column or side by side is one choice for every diff while it runs. Of a very large diff only the first 5000 lines are drawn, and it says so.
- In Axiboard Server `ctrl+s` saves a file edited from Changes and stays in edit mode, staging some lines keeps them on screen, and a remote is fetched with the desktop's Fetch Remote dialog (`f`).
- In Axiboard Server, a key that most terminals cannot tell from another one can no longer be a shortcut or the prefix.
- In Axiboard Server, archiving a running session says that it stopped it.
- Axiboard Server's Files draws pictures of up to 32 MB.
- Enter on a notification in Axiboard Server marks it read and opens what it is about: a stopped session's last messages, or an agent's page.
- Axiboard Server's side bar splits the sessions of no project by folder.
- Axiboard Server's review of a project's agent setup shows the lines of `local.sh`, as the desktop app does.
- In Axiboard Server approving an agent, and accepting or rejecting what it proposed, asks first.
- In Axiboard Server an action that asks opens **Ask** with its question, and a new agent is made without asking its name first, as in the desktop app.
- In Axiboard Server one letter never allows anything: `y`, or the key of another answer that runs something or lets something in, says what it is for, `Enter` gives it and any other key goes back.
- In Axiboard Server the comments on a diff and the **Branch** changes, **Awaiting**, the Bypass notice and note, the other CLIs and the shared agents work as in the desktop app.

### Fixed

- In Axiboard Server, a message that the voice writes for a session, as asked on a paired phone, now reaches its prompt: it was refused because the terminal could not be read.
- Axiboard Server's note on a scheduled task whose prompt a session wrote says, as the desktop does, that it runs with the folder's permissions, or with the agent's where they are stricter.
- In Axiboard Server a carriage return in a title no longer hides its start, a `gh` installed in your own folders is found also after a start over a one-line `ssh`, and the file that was in front opens again when you come back. `ctrl+]` then `N` opens the New menu on Start, Agents and Settings too, and **New project** says under its rows, also on a narrow screen, what is still to be chosen.
- The diff of a very large file shows its first part, and takes no lines one by one, instead of saying only `stdout maxBuffer length exceeded`. The History says that such a file is too large to preview, and no longer shows it as all new or all deleted.
- A message of the Chat no longer takes with it text that Axiboard put in the session's prompt and you never saw (comments on a diff, an agent's answer, findings on a branch): the Chat shows it and asks whether to send both, only yours where the prompt holds nothing else, or not now. A phone is told once what is there before anything it types goes after it, and a draft waits for a message on its way.
- Axiboard Server no longer freezes, or takes gigabytes of memory, on a very long text: only the rows on screen are drawn. A Markdown or code file too long to draw is shown as plain text, and an accept is not taken for a proposed change that cannot be shown whole. A long text cannot be selected with the mouse. An HTML or PDF file made to be slow or huge no longer stops its preview, and of the pictures of a Markdown document the first 20 are drawn.
- In Axiboard Server, a proposed change that takes out a line beginning `-- ` and puts in one beginning `++ ` now shows both: the second was read as the name of another file.
- A `.axiboard-team` folder with an agent of more than 5 MB, 500 files, 20,000 lines in a file or 100,000 in all is refused with its reason, and such an agent is not written there.
- Saving a proposed change from the file panel asks first when the file changed on disk since, instead of writing over it.
- The command palette's **Switch branch…** lists the repository's branches again, also in Axiboard Mobile and Axiboard Remote.
- Saving an agent's file in Files, or a plan of Claude Code, no longer writes over what was written to it meanwhile.
- On a computer where Claude Code had never run, the conversations of its first sessions are indexed at once: they were not until Axiboard was restarted, and a session went by its terminal's title until then.
- A worktree that is made although its `post-checkout` hook fails is attached to the project, and Axiboard says that the hook failed, not that the worktree could not be made.
- A `CLAUDE.md` that cannot be read is no longer written over: Axiboard Server says why instead of showing an empty brief.
- **Rename Symbol** writes none of the files that are not open when one of them changed while its question was up.
- A verdict you passed over no longer says "You" twice, a notification of Axiboard's own no longer says it is from "A session", and the log of a session's changes no longer names a session by its id.
- A question of Axiboard's names the session that asks as the lists do, also before its first message, instead of by its id or as "A session".
- A new session shows in the lists, with what it asks, within seconds also while other sessions write all the time.
- In Axiboard Server a pairing code past its time is taken off the screen, and the name a paired device gives itself can no longer send control sequences to your terminal.
- Axiboard Server's offer to continue in another CLI at a limit follows a CLI that is turned on or off.
- In Axiboard Server, a word ending in `y` followed by `enter`, a `tab` sent with its `enter`, or a click before `enter` allows nothing, and a long question is read to its end before it can be allowed.
- In Axiboard Server, a word typed in the wrong place no longer answers a permission: once you write in a waiting session a key brought you into, nothing is sent and no `enter` answers until an arrow or `tab` (neither of them sent), a click or coming in again, an emoji counts before a `y` as a letter does, a `y` is taken only three seconds after other typing, another size of the window takes a prepared yes back, and none is taken where what it allows is not on screen at the size the window has.
- Axiboard Server no longer types into a session that asks something or does not run: a message, a command or an install prompt is held, and its text is kept.
- In Axiboard Server the text of a file can no longer send control sequences to your terminal from a diff.
- In Axiboard Server, Shift with an arrow selects what the cursor passed over, as in the desktop app: what you type, cut or delete no longer takes the character under the cursor too.
- In Axiboard Server, what you type while a session started from the Session Overview is on its way no longer reaches the card that was in front, and **Needs you** keeps the need you chose when its list changes.
- Approving a plan from Axiboard Server's Chat is typed only while that plan still waits.
- With **Later** turned off, Axiboard Server no longer offers it for a session.
- With **Agent's Words in the Phones' Alerts** off, Axiboard Server still shows the command of a permission, with Allow and Deny: that setting binds the phones alone.
- With **IDE Emulation** on, a Claude session started, resumed or forked in Axiboard Server, or run there with **Run now**, now shows its proposed changes there, beside the terminal and in **Changes to review**.
- A card of Axiboard Server's Session Overview gives its program back the size it had, when the card goes.
- **Move to project** now moves a session that has no message yet.
- **Ask a review** works on a session just started, before its first message is read, instead of saying it is not in a project.
- In Axiboard Server, the words of a Markdown document and of the Chat wrap at the window's width beside a long line of code or a wide table, which alone go sideways.
- A notification is no longer lost, with a "database is locked" error, while the sessions are being indexed.
- In the Docker image of Axiboard Server, your terminal now gets the window title with the number of sessions that wait, and the notification. After the program was killed, Enter closes its screen again.
- Axiboard Server's **Pull request…** button of the Overview opens the new request, not only the list.
- Axiboard Server shows a repository's chosen remote, also when it was chosen on the desktop app or a phone.
- Axiboard Server offers Rebase on a merge request when GitLab asks for it, and not while one runs.
- Axiboard Server draws titles, names, comments, logs and differences from GitHub and GitLab without their control characters.
- In Axiboard Server a project keeps its picture, from a file or from a phone: a PNG, JPEG, GIF or WebP of at most 1024 × 1024 pixels and 1 MB. An SVG is not taken, and the program says why.
- In Axiboard Server, leaving New project while it is made no longer says that it is lost, and a text typed for a phase, an item or a todo that was deleted meanwhile is offered again.
- In Axiboard Server, lists of pull and merge requests keep **Conflicts** and the checks whole at 80 columns; with several repositories their pages and questions name the repository; **start over** asks when something was written.
- In Axiboard Server, a restart that fails says why in one sentence, and offers to open the session only while it is listed.
- `install-server.sh` takes away what an install that was killed left behind, and web addresses are links through the `tmux` of the Docker image.
- Cancelling a push (of a branch or a tag, or a deletion on a remote), a fetch or a commit stops all that Git started with it (ssh, git-receive-pack, the hooks), and a push that was cancelled or ran out of time says that what it sent may have arrived, and where it left the remote.
- On Linux the History and the Uncommitted Changes follow the edits of the working tree, as on macOS and Windows; Axiboard Server's Changes also looks again every few seconds and when the terminal comes to the front.
- Discarding the changes of a submodule says that it leaves the submodule as it is, instead of doing nothing.
- Axiboard Server keeps what a failed commit's hooks printed in the commit panel, to scroll with the page keys, and the notice says its last lines.
- In Axiboard Server's command palette, and in its Settings, the highlight no longer moves to another command when its row goes, as **Stop** of a session that ended: it could land on **Quit and Stop All Sessions…**. Lists no longer open on a heading where `enter` does nothing, and `enter` after a list's filter leaves the filter's writing, so that the letters act on the row.
- Axiboard Server refuses `ctrl+c`, `ctrl+d`, `ctrl+z`, `ctrl+s` and `ctrl+q` as the prefix key; resetting a command whose first key another one has got asks; an improved prompt opens at its first line; the palette's rows of a project name it; and the question of a second window no longer covers what is typed in the palette.
- A task that ignores **Stop** says so after five seconds, and **Stop** again kills it with all it started.
- After a restart, the lists and the counts of sessions include every session herdr-core kept running, also when they were read while it was still being picked up.
- Where a filter of the repository changes a file, the refusal to discard some of its lines names the filter, instead of advising to discard the whole file, which would lose what the filter takes away.
- Axiboard Server no longer says that a session waits for you when a restart of the computer, or the end of its process, took its question with it.
- Choosing the line ending most lines already have, in a file with more than one kind, now marks the file as unsaved: Save and autosave write it.
- Axiboard Server's boxes that take a text say what to type, and name their own act (`enter creates`, `ctrl+s saves`) instead of `enter sends`; attaching a worktree no longer asks for a branch that would not be used.
- The editor's install line of a missing language server, and what a tunnel says of a missing `cloudflared` or `ngrok`, is the one for the computer's system or the program's page: Linux and Windows are no longer told to use Homebrew.
- A push that a pre-push hook stops now says what the hook wrote to standard output too, not only to standard error, and so does a push or a commit that a Mercurial hook stops; a merge that conflicts says in which files.
- In Axiboard Server, one `ctrl+z` takes back what was typed or pasted over a selection, and a text with Windows line ends (a note, a brief, a text of a forge) keeps them when it is edited.
- A line-end kind picked in an editor is written on every line of a file that has more than one kind, also when it is the kind most of its lines have already, and at once with what was typed. It did nothing, though the editor said Saved.
- A text typed by hand for a conflict of a pull or merge request keeps each line's own end where the sides have both kinds.
- Axiboard Server: saving a project's brief leaves the cursor where it was; **Find file** comes back after a restart; a file or a folder made outside shows in Files by itself; a failed push shows all that its hook said in its dialog; “Could not discard” is said once; and the restart question does not come twice under a held key.
- Discarding lines keeps the bytes of a file that is not UTF-8, as staging and unstaging them do.

## [2.2.5] - 2027-01-02

### Changed

- In the chat of Axiboard Mobile, the list over the field has every command that completes what is typed, to scroll, as on the computer; on a phone it is there for a "/" typed anywhere in the message, and the pick goes where the cursor is.

### Fixed

- On a phone, a "/" typed in the chat no longer opens the whole screen of the commands, which closed the keyboard: only its button does.
- On a phone with a text in the chat's field, the search of that screen no longer closes the keyboard as soon as it opens.
- With the list of commands open, the keyboard no longer covers the chat's field.

## [2.2.4] - 2027-01-02

### Added

- The sidebar can be **compact**, on the computer, in Axiboard Remote and, on DeX and tablets, in Axiboard Mobile: its buttons stay in sight in a column, with their numbers, and Projects, Agents and Files open their list over the page, which does not move. Under the mouse the list stays for as long as the mouse is there; clicked, or tapped, until you click elsewhere, press Escape or choose something. A dot on Projects says that something needs you. It is kept between one start and the next. In the two apps the button is the last of the strip, and Agents opens its page as before.
- An HTML file opened in Axiboard Mobile or Axiboard Remote is the whole page: with the styles, pictures, fonts, scripts and data beside it in the project, and its links go to the other pages, with Back and Forward. A link to a site opens in the browser. The button over it shows the code, as for Markdown.

### Changed

- **Hide sidebar** leaves the buttons of the sidebar in a column, where it left only the one that shows it again. The shortcuts that go to a list, and the one of the search, open the list over the page while the sidebar is compact.

### Fixed

- Going to a running session with the **Chat** open no longer stops the window for seconds: the terminal hidden behind the chat was drawn again, a character at a time.
- A stopped session, however long, shows its last messages at once: only the end of its conversation is read, and only what is in sight is drawn.
- In Axiboard Remote, and in Axiboard Mobile on DeX and tablets, the line between the sidebar and the page is there again to drag, and what is open beside the sidebar follows its width at once, also when the sidebar goes into a window of its own.

## [2.2.1] - 2027-01-02

This version brings all of 2.2.0 and of the versions below it down to 2.0.0, which were not published.

### Added

- Every field you write in has the microphone at its end in Axiboard Mobile and Axiboard Remote, as the chat's has: searches, names, prompts, comments, the terminal's line, the note and the files being edited. A password, a number, a date and a pairing link have none.
- Axiboard Mobile and Axiboard Remote add phases to a project's plan, and items to the phase you choose, move phases, items and todos up and down, rename a phase, and delete with **Undo**.
- Axiboard Mobile and Axiboard Remote snooze a project until a time you write, and snooze again one that is snoozed.
- Beside each folder of a project, Axiboard Mobile and Axiboard Remote have the button that opens its repository's page (on GitHub, GitLab…) in the browser.
- The plans of Axiboard Mobile and Axiboard Remote are filtered by folder, date and session too, and the search of their Files looks inside the plans and the files, not at their names alone.
- In the Files of Axiboard Mobile and Axiboard Remote the pinned files go up and down, a project is pinned to the top, and several files are pinned, unpinned or taken off the list together.
- A plan that Axiboard could not move into its database yet can be moved again from Axiboard Mobile and Axiboard Remote, which say why it was not and only read it meanwhile. They also name the sessions that still write the old plan files.
- Axiboard Mobile and Axiboard Remote add a folder to the lists of sessions (New session, **Choose a folder…**), and hide one: a folder from its settings, a worktree from the menu of its group.
- Axiboard Mobile and Axiboard Remote change the keyboard shortcuts of the computer, in Settings › **Shortcuts**, and read its log, in Settings › Application › Installation. Axiboard Remote records the keys; on a phone you choose what is held and the key from lists, for the microphone of the computer and the actions of an agent too.
- Axiboard Mobile and Axiboard Remote have **Apps outside Axiboard** whole, in Settings › CLIs: turn them on, add one, change what it may do, give it a new token, remove it. A token is shown once, on the device that made it, and no other device gets it. The tunnel they come through is still set up at the computer.
- **Set up Axiboard** opens from Axiboard Mobile and Axiboard Remote too: from a notice over the projects while a new install has not been set up, and in Settings › Application at any time. Pairing a phone is still done at the computer.
- The box that asks for a star on GitHub is in Axiboard Mobile and Axiboard Remote too, after an hour of use and only when the computer's GitHub account has not given one.
- Axiboard Mobile and Axiboard Remote add any file of the computer to its Files (**Add a file of the computer…**), choose any file of it as the codebase-memory-mcp program, and run the tasks of a folder that is in no project, from the menu of its sessions.
- The chat of Axiboard Mobile and Axiboard Remote has the list of your **Prompts**, under the two arrows that go from one to another: tap one to go to it.
- In the terminal of Axiboard Mobile and Axiboard Remote a web address opens in the browser, and the link of an interface that an agent showed opens the interface.
- A session's menu in Axiboard Mobile and Axiboard Remote opens the session it continues, the one that started it and those it started, and the messages of its squad.
- **New session** in Axiboard Mobile and Axiboard Remote starts in any folder of the computer, one never used before too: **Choose a folder…** under the list of places.
- In Axiboard Mobile and Axiboard Remote, **Move to project…** makes a new track for the session (**New track from here…**), the button beside “+ N older” archives them all, and the menu of a closed session archives every session of its conversation.
- A project's page in Axiboard Mobile and Axiboard Remote says why a scheduled task did not start: **Skipped starts…** in the task's menu, which only the Schedules page had.
- The **Lens** of Node Knowledge, with its 3D map of the code, is in Axiboard Mobile and Axiboard Remote too. It comes through the encrypted connection with the computer, which opens no port for it.
- In Axiboard Mobile and Axiboard Remote a session that ended before its first message starts again with the options and the message it had, or with other options, and **Restart** works for a session with no conversation yet.
- **Improve the prompt** in Axiboard Mobile and Axiboard Remote opens a dialog: correct the prompt, choose its context, compare the rewrite with the original, correct it, or ask for another. With “Ask before improving” off it still rewrites at once, and a long press opens the dialog.
- The **View** menu of the sessions' cards in Axiboard Remote and on a tablet sets the width and the height of a card, the way the carousels go (across or down) and whether their cards fit or scroll, and **Reset view** puts the sizes back.
- The Git Graph of Axiboard Mobile and Axiboard Remote has every option of the computer's dialogs: merge or rebase onto a commit, merge a remote's branch as it is, annotated tags, what to do with a merge commit in a cherry-pick or a revert, no fast-forward and no commit, a soft reset, the message of a stash, a push to several remotes, a remote's branch under another name. They start from the same defaults and ask the same confirmations. Axiboard Server asks them too.
- What you type in a file on Axiboard Mobile or Axiboard Remote and do not save is kept, on the computer and, while there is no connection, on the device: the app can close, and the file opens with it again, there, on another device or at the computer. Leaving the file asks first, and the Files page lists the files with **Unsaved changes**.
- The pull requests of Axiboard Mobile and Axiboard Remote are searched by title, description, comment and changed file, and filtered by author (**People**), and **Prompt** copies a prompt about those shown. A check opens in the Actions view, and the page of a pull request or a merge request says which other open ones change the same files.
- A file open on Axiboard Mobile or Axiboard Remote is shown again by itself when it changes on the computer, where you are in it, and bars beside the line numbers mark what differs from git's copy of it, as on the computer.
- A commit of a file's **Timeline** in Axiboard Mobile and Axiboard Remote has a menu (long press): the file as that commit left it, the commit in the Git Graph, and its id and message to copy.
- The issues of Axiboard Mobile and Axiboard Remote, on GitHub and on GitLab, have the computer's search and filters, and every change the computer makes to one: edit the description and the comments, give reactions, hide a comment (GitHub), delete a comment, lock, pin (GitHub), set the due date and the confidentiality (GitLab), close or reopen with a comment, and delete the issue, which is asked first.
- Axiboard Mobile and Axiboard Remote filter the merge requests and the pipelines of GitLab as the computer does, edit a merge request's description and your comments on it, list its commits, and choose whether a merge squashes the commits and deletes the source branch. They also delete a pipeline, erase a job and delete its artifacts, each asked first.
- **Create status badge…** of a workflow, in Axiboard Mobile and Axiboard Remote, takes a branch and an event, as on the computer.
- A file of a commit, or of a comparison, has its menu in Axiboard Mobile and Axiboard Remote, with a long press or a right click: the file at that revision, its diff with the file as it is now, open it, put it back as it was, copy its path.
- An interactive rebase from the Git Graph of Axiboard Mobile and Axiboard Remote gives its command, to paste in a terminal it opens in the repository.
- The Git Graph of Axiboard Mobile and Axiboard Remote shows the authors' pictures, where **Fetch avatars** is on, and asks whether to trust the settings a repository keeps in `.axiboard-git-graph.json`.
- **Go to file** in the Files tab of Axiboard Mobile and Axiboard Remote finds any file of the project's folders by a part of its name or of its path (⌘P or Ctrl+P in Axiboard Remote), and goes to a line with `name:12`.
- In Axiboard Remote and on a tablet several files stay open in tabs beside the tree, and a second group opens at their side (**Open to the side**). The tabs are there again the next time.
- **New untitled file** in Axiboard Mobile and Axiboard Remote: write first, and choose the folder and the name when you save it. Until then the text is kept on the device, under **Unsaved changes**.
- In Axiboard Remote a file, and the changes of one, open in a window of their own.
- The conflicts of a pull request or a merge request are resolved from Axiboard Mobile and Axiboard Remote too: **Resolve by hand** takes a choice for each conflict, or a text of yours, then commits the merge and pushes it to the request's branch after you confirm; **Resolve with an agent** starts a session that does it.
- The editor of Axiboard Mobile and Axiboard Remote has the desktop's tools: sort, join and trim lines, delete the duplicates, change case, comment, fold and unfold, the indentation, the line ends of the file and its language. In Axiboard Remote and on a tablet a line under the text shows them, and ⌘S or Ctrl+S saves.
- **Sticky scroll** and **Show whitespace** in the editor of Axiboard Mobile and Axiboard Remote, and the **Minimap** and **Vim mode** in Axiboard Remote and on a tablet, as the computer's editors have them. A phone has neither of the last two, nor their settings.
- In Axiboard Mobile and Axiboard Remote an HTML file shows as a page, which reaches nothing of the app or of the computer, and a JSON file as a tree.
- **Compare with Selected** and **Symbols in Node Knowledge** in the Files of a project, and a search in the files Git ignores too, in Axiboard Mobile and Axiboard Remote.
- **Rename symbol** in Axiboard Mobile and Axiboard Remote can change files outside the projects and give files another name, after you agree to the list of them.
- A **Code Review** of a commit, or of a comparison of two, is made from Axiboard Mobile and Axiboard Remote too: the files not read yet are in bold, one you open counts as read, and the computer and every device go on from the same place.
- The menus of the Git Graph in Axiboard Mobile and Axiboard Remote open the issue and the new pull request of a branch, as the repository's settings say, and the impact of a commit in Node Knowledge; the menu of a worktree has the impact of its branch. How pull requests are made is set from there too.
- In Axiboard Mobile and Axiboard Remote a commit is stopped while its hooks run.
- The editor of Axiboard Mobile and Axiboard Remote works with the computer's language servers as you read and write: the problems of the file marked in the text and listed, suggestions as you type, and the parameters of a call. Each device has servers of its own, which stop when it disconnects.
- In Axiboard Mobile and Axiboard Remote: **Format document** and **Format selection**, as the computer's editors format; **Go to implementation**, **Go to type declaration** and **Go to what it implements**; and beside each name how many symbols use it, where the computer's editors show it.
- In Axiboard Remote, and in Axiboard Mobile on Samsung DeX, everything that has a window of its own on the computer has one there too: the session map, a project on its Sessions tab or on a file, a comparison of commits, a file at a revision, a file with no name yet, the prompt improver, the board of the voice, and the sidebar itself. A session has the button in its header and on its card, and a project in its menu. On DeX they are there however narrow the app's window is. A window of Axiboard Remote can stay above the others.
- On a phone the field of the chat grows over the buttons at its left while you write, and they come back when you leave it. A “/” typed at the start of a word opens the commands, and the one you pick goes where the cursor is.

### Changed

- The folder chips of a project's header and the folders' tabs of its Files tab show one row; **Show more** adds rows until all show, **Show less** hides them again.
- A forced push from the Git Graph asks first on the computer too, as on Axiboard Mobile and Axiboard Remote: it replaces the branch on the remote, and the commits that only the remote has are lost.
- An archive made from the Git Graph of Axiboard Mobile or Axiboard Remote is downloaded to the device, no longer left in the Downloads folder of the computer.
- In the chat of Axiboard Mobile and Axiboard Remote a message is no longer sent while the CLI shows a menu in place of its prompt, which would take it as its answer: it stays in the field, with a button that opens the terminal. It is so on the computer already.
- When a file changes on the computer while you edit it on Axiboard Mobile or Axiboard Remote, you compare the two texts and choose which stays. Saving only said that it could not, and a connection that came back could put the computer's text over yours.
- The session map opens beside the sidebar, which stays in sight: what you open from there shows beside the map, or in its place when nothing is beside it. Its button closes it too.
- In Axiboard Mobile and Axiboard Remote a card opened beside the session map shows the whole page of its project, with all its tabs, and not the session's chat and terminal alone.
- The status bar of Axiboard Remote, and of Axiboard Mobile on DeX, is laid out as the computer's: the figures at the left, the quotas at the right, each behind the mark of Claude or Codex.

### Fixed

- A file whose name has characters that Git reads as a pattern, such as `[id].ts`, is put back as it was at a commit by itself: others that the pattern took could go back with it, and a paired device could not ask for it.

## [2.2.0] - 2027-01-02

### Added

- Projects shows the sessions **By agent** too, between By project and All sessions, on the computer, in Axiboard Mobile and in Axiboard Remote.
- The search of projects and sessions has the buttons of an editor: match case, match whole word and regular expression, beside "titles only". Axiboard Mobile and Axiboard Remote have them too, with a computer on this version.
- **Session map**, the button before New project: who started whom, the questions asked to agents, and the files and web pages that came out of each session, as a map with arrows or as a tree, with a small map of the whole in a corner. Each card opens in a new window, beside the map or where it lives, and has its usual right-click menu; filters dim or hide the rest, and what is in sight is saved as SVG, PNG or Markdown. It is in Axiboard Mobile and Axiboard Remote too.
- On a Mac, a question about the screen, the mouse or the keyboard can be answered on Axiboard Mobile with a yes signed by your fingerprint or your face. Let the phone in once at the Mac (on the phone: Settings › Computer › Yes to the screen); Settings › Features on the Mac lists such phones and removes them.
- The plan of a task is read whole, approved, changed, explained and carried out from Axiboard Mobile and Axiboard Remote too. A step that uses the mouse and the keyboard then asks once more, at the computer or on a phone that signs its yes.
- Axiboard Mobile and Axiboard Remote speak to the voice of the computer: type or dictate what to do in Settings › Voice › Show the board, see what came of it, choose from a list and stop what it is doing.
- Axiboard Mobile and Axiboard Remote change the settings of the voice, the microphone, the screen and the mouse of the computer, which they only showed. On a phone the keys that open the microphone are shown and removed; Axiboard Remote records them.
- Axiboard Mobile and Axiboard Remote download, stop and try the local models for spoken commands, in Settings › Voice, and take back the yes of a CLI that thinks about your tasks, in Settings › CLIs.
- A project's own window has a **Sessions** tab, with the conversation of the session you pick.
- A web page that a session serves on this computer opens in Axiboard's web view, apart from the other pages.
- **Needs you** folds to one line with a click on its heading, and opens with another, in Axiboard Mobile and Axiboard Remote too.
- [Game-Anything](https://github.com/HKUDS/Game-Anything) comes with the installers: your agent turns a topic you want to learn into a game for the browser.
- **Manual**, a permission mode in which Claude asks before most edits, commands and network use. With Manual, update Axiboard Mobile and Axiboard Remote too: up to 2.1.8 they cannot open Hand over tonight and the duel of two agents.
- **Set up Axiboard** has a step for the permissions of Claude Code, with Auto suggested at the first start. It is saved only with Continue.
- An install where Claude runs in Bypass says so once, at the foot of the projects list. It changes nothing by itself. Axiboard Server does not show it.
- The dialogs of a scheduled task and of **Hand over tonight** say when Claude would stop to ask with nobody at the computer.
- In the Uncommitted Changes you can comment on the lines of a diff, one or more at a time, with the mouse or the keyboard. **Comments** lists them by file and puts the ones you choose in the prompt of a session, without sending them. They stay on this computer until you remove them, follow their lines when the file changes, and say when those lines are gone or can no longer be told from others like them.
- **Branch**, beside Uncommitted in the heading of the changes, shows all that the checked-out branch has more than its main branch, committed or not, to read and comment in the same way. It is also in the menu of that branch in the History and in the findings on the branch of a session. It uses no network. Git only.
- The diff of a renamed file, of one that is too long to stage in parts and of a Mercurial repository now shows line numbers.
- Agents and squads can be shared through a repository, in a `.axiboard-team` folder. Axiboard writes the files and leaves the commit to you. What others wrote there does nothing until you import it, and each agent waits for your approval. Secrets, folders of your computer and tailnet addresses stop a write, and only the strictest permissions are shared.
- A recipe in the guide starts a session when a ticket gets a label or enters a state in Linear or Jira. It is a script you copy, for macOS and Linux, and it only reads the tickets.
- **Awaiting**, a state for a session that ended its turn and waits for other sessions, a time, checks or a file. Its row, card and chat say what it waits for and for how long, on Axiboard Mobile and Axiboard Remote too. Axiboard Server does not show it.
- A Claude Code session whose turn is over says when a command or another task of it still runs in the background.
- Other CLIs: give a name and a command in Settings › CLIs, and Axiboard opens that CLI in a terminal of the project's folder. Start only: no history, status, usage or Axiboard tools.
- On Android, an image opened in Files of Axiboard Mobile can be zoomed, as on an iPhone: pinch, drag to move around it, double tap to zoom in where you tapped and back. On both it is fitted to the whole view.

### Changed

- The controls over the list of projects take two rows: a search field that widens when you use it, the grouping and New project, then the views as icons and the projects without sessions as a checkbox with their number. In Axiboard Mobile each icon has a word beside it.
- A session's row in the sidebar, in Axiboard Mobile and in Axiboard Remote has three lines: its title, then what it is doing in words, its track, its agent and who started it, then its figures. More of it is in sight.
- The question before a session asks an agent of another provider is answered on Axiboard Mobile and Axiboard Remote too.
- The questions of the voice reach Axiboard Mobile and Axiboard Remote, and are answered there. One about the screen is answered at the computer, or on a phone that signs its yes, and its notification says so.
- A paired phone writes to a session that may look at the screen as to any other, and answers its permissions and its changes: before, it could only stop it.
- A session that cannot look at the screen because it is locked says what to do: unlock the computer by hand, as no phone can.
- With IDE Emulation on, the sessions started from Axiboard Mobile, Axiboard Remote and Axiboard Server show Claude's changes to review too, there and on the computer.
- **Needs you** is in the sidebar only while something waits for you. It no longer says “Nothing needs you”.
- A new install, of Axiboard Server too, no longer starts Claude sessions in Bypass: until you choose a mode, Claude Code's own setting holds. An existing install keeps its mode.
- The usage of your Claude Code and Codex plans is now read through the two CLIs, with `/usage` and the Codex app-server. An older Claude Code may need an update to show it.
- An agent with permissions of its own waits for your approval again when an import changes its CLI: a permission is for one CLI, and without it the agent would get those of the folder.
- When the command of a scheduled task's condition fails, the task says its exit code: “the command failed (exit code 10)”.
- Axiboard Mobile and Axiboard Remote show why a scheduled task did not start.
- On a phone held on its side, the terminal keeps more room: its tools are behind a button in its corner, the keys show one row at a time (a key shows the other), and while you type the bars over the terminal step aside.
- A phone that pairs proposes its model's name (iPhone or iPad on iOS) instead of “Device”.
- The permissions you choose for Claude Code or Codex in **Configure…** are kept: your next sessions, scheduled tasks and night work start with them too. A folder with a mode of its own keeps it. The menus that start a session say the mode, and the dialogs of a scheduled task, of **Hand over tonight** and of a squad say when it is Bypass.

### Fixed

- The guide that sessions read no longer says that a new or changed agent is approved at the computer only: a paired phone approves it as well.
- A session that waits for other sessions, a time, checks or a file no longer counts as finished: you get no notification for it, and the sessions that wait for it go on waiting.
- The permission mode once called "Default" is described as what it is, Claude Code's own setting, also in the question before a session starts.
- A session started from a phone or Axiboard Remote before the settings of its folder were read there starts with the folder's permission mode, and no longer with none. In a folder in Bypass it still starts with none.
- An agent that a session starts in a folder in Dangerous Skip, or in Bypass Approvals and Sandbox for Codex, starts in its own stricter mode, such as Auto. It started in Bypass.
- A scheduled start that was missed and has to wait is one skipped start, and no longer one more for each minute it waits.
- In Axiboard Server, an agent keeps the main Claude account chosen for it, which went back to Automatic when its settings were saved.
- A `schedule-*.md` file with `permission-mode: default` is imported in Manual, and no longer with no mode.
- Text that Axiboard puts in a session's prompt for you to send, such as an agent's answer or the findings on a branch, could go out with a message that was being sent at the same moment. It now waits for that moment to pass, and if the session has started to work it says so and puts nothing.
- With `diff.relative` on in the configuration of git, a review of a folder inside a repository sees every file that changed, and no longer only those of the folder.
- A file that changed while its diff was being read no longer keeps the diff of before in the Uncommitted Changes: it is read once more.
- In Axiboard Mobile and Axiboard Remote, a command sent from a terminal's field while the computer cannot be reached is no longer lost: it stays in the field with its attachments, and you are told it was not sent. It is never sent later by itself.
- What you typed in a terminal's field is kept when the computer goes away or you leave the session, and Run in the Commands panel of a terminal says when the command did not reach the computer.
- A terminal that has ended keeps its name and says that it has ended, and a session with no saved conversation says so, instead of offering Resume and Fork, which could not work.
- On Android, typing in a terminal or a chat with the phone on its side no longer opens a field that fills the screen.
- “Fit to phone” stays on when you turn the phone, and with the phone on its side it no longer makes the computer's terminal only a few rows high.
- On the phone, a scheduled task you save, pause or delete shows at once in the list and in its calendar; pull the list down to read it again.
- On the phone, the Git tab reads the changes again when you come back to it, and Commit in its dialog works at the first tap while the keyboard is open.
- Turning the phone keeps Chat or Terminal as it was, and a terminal enlarged from its card stays enlarged.
- On the phone, a command or a message is no longer typed twice when the computer was slow to answer: Send asks before it types again, and only presses Enter when the computer says late that it has the text. Send stays busy while one is on its way, and a slow computer is told in plain words.
- On the phone, turning it keeps the terminal's text size, and with the phone on its side a long command scrolls in two lines instead of covering the terminal and the buttons.
- On a phone held on its side and on a tablet, the Session Overview is no longer drawn under the status bar, and New session no longer covers the sort menu of Projects.
- On Android, the clock and the icons of the status bar keep a colour that can be seen after a change of theme, and the navigation bar, with a dialog open too, follows the app's theme instead of Android's light or dark.
- On Android, on a phone held on its side, the right edge of the Session Overview is no longer under the navigation bar, the screens keep clear of a camera cut-out, and the strip beside the bar takes the app's colour.
- On Android, a change of the font size or of the display size leaves you on the page you were on.
- On the phone, **Run now** of a scheduled task says that it started, and says so when the computer does not have its CLI.
- In Axiboard Mobile and Axiboard Remote, “The computer took too long to answer” goes away once the terminal works again, and **Run** in the Commands panel asks first when the last command got no answer.
- On the phone, the name of an open file can be read on every width: the buttons that do not fit are in a “…” menu.
- On the phone, the Git tab, the full-screen changes, the worktrees and the open differences are read again when you come back to the app, and the last row of the full-screen pages can be scrolled above the navigation bar.
- In a wide window, a picture left zoomed in Files no longer stops the swipe between the project's other tabs.
- The chat's full-screen picture zooms around your fingers and is no longer dragged out of sight, and a double tap (a double click on a computer) zooms in where you tapped and back.
- The Schedules page of Axiboard Mobile and Axiboard Remote shows a scheduled task that changes on the computer while the page is open.
- In a window of its own, a project's Worktrees and Pull Requests and a repository's changes are read again when they are shown.
- The key numbers of Overview say “1 open todo”, “1 needs you”, “1 open PR” and “1 check failed”; on the phone, “Nothing needs you” stays inside its card and the name of an open file takes two lines.
- Resolving the conflicts of a pull or merge request: a file that one branch renamed is taken as that branch has it. A binary one was deleted when the branch that had not renamed it was chosen, and a side with no line end at its end got one.
- Solving a pull request's conflicts no longer adds a final newline neither side had, and where a line holds a carriage return a side is taken instead of a typed text, which would have split it.
- A file that is not UTF-8 (latin-1, Windows-1252) is no longer damaged: staging and unstaging lines keep its bytes, the editors refuse to save over it and say why, and the app's own changes (ignore lists, the brief, hgrc) leave every other byte as it was.
- Staging or unstaging a line added after a last line that had no line end no longer glues the two into one line: the index holds exactly the lines you picked.
- Saving a file with more than one kind of line end from an editor (the desktop's, Axiboard Server's or a phone's) keeps the line end of every line you did not touch, and a line holding a lone carriage return is no longer split. Choosing a line ending for the whole file still changes it.
- Of a long output of a commit's hooks, the first lines are kept too, with how many were left out, not only the last.
- A file of the computer saved from Axiboard Mobile or Axiboard Remote keeps its line ends, as does a proposed change accepted with edits there: one with Windows (CRLF) or lone CR line ends no longer becomes LF on every line, and **Save** is no longer offered for such a file that nobody touched.
- Dragging the edge of the sidebar saves its width alone. It could put back the old value of a setting that was changed at the same moment.
- Pressing **Dangerous Skip** a second time, in the settings of a session or of a scheduled task, puts back the permission mode that was there before. It went to Claude Code's own setting.

## [2.1.8] - 2027-01-02

This version brings all of 2.1.7, 2.1.6, 2.1.5, 2.1.4, 2.1.3, 2.1.2, 2.1.1 and of the versions below them which were not published.

## [2.1.7] - 2027-01-02

This version brings all of 2.1.6, 2.1.5, 2.1.4, 2.1.3, 2.1.2, 2.1.1 and of the versions below them which were not published.

## [2.1.6] - 2027-01-02

This version brings all of 2.1.5, 2.1.4, 2.1.3, 2.1.2, 2.1.1 and of the versions below them which were not published.

### Fixed

- The tests of every app now give up only on a real hang, not on a busy build machine.

## [2.1.5] - 2027-01-01

This version brings all of 2.1.4, 2.1.3, 2.1.2, 2.1.1 and of the versions below them which were not published.

### Fixed

- The tests of Axiboard Mobile no longer run out of time on a busy build machine.

## [2.1.4] - 2027-01-01

This version brings all of 2.1.3, 2.1.2, 2.1.1 and of the versions below them which were not published.

### Changed

- Small clean-ups of the code that the release's code analysis asked for, with no change in how the apps behave.

## [2.1.3] - 2027-01-01

This version brings all of 2.1.2, 2.1.1 and of the versions below them which were not published.

### Fixed

- Two tests of the main page no longer run out of time on a busy build machine.

## [2.1.2] - 2027-01-01

This version brings all of 2.1.1 and of the versions below it which were not published.

### Changed

- The release is built on another of our CI machines.

## [2.1.1] - 2027-01-01

This version brings all of 2.1.0, 2.0.4, 2.0.3, 2.0.2, 2.0.1 and 2.0.0 below, which were not published.

### Security

- PDF files in Axiboard Mobile and Axiboard Remote are drawn by pdf.js 6.5, without the weakness that could run the scripts of a PDF (CVE-2026-16633). The app never turned those scripts on.
- The tools that build, test and publish the apps no longer bring versions of node-forge, ws, tar, glob, minimatch and js-yaml with known weaknesses.

## [2.1.0] - 2027-01-01

This version brings all of 2.0.4, 2.0.3, 2.0.2, 2.0.1 and 2.0.0 below, which were not published.

### Changed

- The versions 3.0.0 to 3.0.4, which were never published, are now 2.0.0 to 2.0.4: the number went up by one too many. A computer or a phone that has one of them installs this version over it, and keeps its data.

## [2.0.4] - 2027-01-01

This version brings all of 2.0.3, 2.0.2, 2.0.1 and 2.0.0 below, which were not published.

### Added

- Name an agent with `@` in a session: the Chat of the computer, of the phone and of Axiboard Remote lists yours and the ready ones of the catalog, Claude Code's own `@` has them in its terminal, and the Commands of a session have an **Agents** tab, for Codex and OpenCode too.
- `agent_brief`, a tool with which a session gives one of your agents' instructions, memory and skills to a subagent of its own, for short work. An agent with permissions of its own still starts only as a session.
- Squads of agents: twelve ready ones, such as `@interface-squad` and `@bug-squad`, and two made of other squads. Name one with `@` in a session, which then leads it and starts its agents when their part is due, or choose it in **New squad…**, on the computer, the phone, Axiboard Remote and Axiboard Server.
- **Settings › Agents & Squads**, on the computer, the phone and Axiboard Remote: make and change squads, of ready agents, of yours and of other squads; choose which agents sessions can call and change their words; export and import both lists as JSON, from a file or pasted, seeing first what would change; and restore those of Axiboard without losing yours, nor what an agent remembers. The **Agents** tab has a **Squads** list.
- On the phone, swipe a notification to move it: to the right from **Unread** to **Read** and on to **Archived**, to the left back. A swipe never deletes one.

### Changed

- A session asked for an agent that you did not name proposes two or three, with what each is for, and waits for your choice. A message that names one lets the session give it work on files, no longer only a question.
- On the phone, the line with the computer's name and the figures of the **Task Manager** and **Stats** is on every page: in a project, over its chat, its terminal and every other tab, in a session, and on the pages inside, such as a file or a diff. It is closer to the title and fills the width of the screen.
- On the phone, the Git tab says which branch is checked out again, at the end of the row of Pull, Push and the other actions; the sheet of those actions has it in its title, whole.

### Fixed

- Sessions see the agents of Axiboard also when you have none of your own yet: `list_agents` gives the ready agents of the catalog by area, and OpenCode's sessions are told of the agents as the others are.

## [2.0.3] - 2027-01-01

This version brings all of 2.0.2, 2.0.1 and 2.0.0 below, which were not published.

### Changed

- On the phone, the figures of the **Task Manager** and **Stats** are in the thin line under the title, beside the computer's name, and no longer in a row of their own: an icon each for the CPU, the free memory and the free disk, and the marks of Claude and Codex with what is left of the week (**w**) and of the 5 hours (**h**).

## [2.0.2] - 2026-12-31

This version brings all of 2.0.1 and 2.0.0 below, which were not published.

### Added

- The **Task Manager** and **Stats** are back in sight on the phone: under the title of each page, one press away, with the computer's CPU, its free memory and its free disk, and what is left of the week of Claude and Codex (and of their 5 hours, for an account that has that limit). The computer is measured every 10 seconds while the page is on screen, the quotas every 5 minutes; pulling a page down reads them again.

## [2.0.1] - 2026-12-31

This version brings all of 2.0.0 below, which was not published: a check stopped its release.

### Added

- **Refresh** in every terminal of Axiboard Mobile and Axiboard Remote, in the corner of each card of Terminals and in the bar over a terminal: it draws the terminal again.

### Fixed

- A terminal opened on a phone after the computer's Axiboard restarted shows its screen at once: before, it could stay empty or old until **Fit to phone** was turned on and off.
- A terminal enlarged from its card in Terminals stays above the keyboard while you type in it, and the New session button is no longer over its last lines.
- The Overview of Axiboard Mobile no longer fails to open on Android and iOS.
- A phone that lets a terminal go gives it back the size it had, also when no window of the computer has shown it yet.

## [2.0.0] - 2026-12-31

### Added

- **Needs you**, on top of the sidebar: what waits for you in every project, with **Allow** and **Deny** for a command Claude Code asks to run, without opening its session. The same request can be answered from the Chat, above the message field.
- The start page: pick up one of the last sessions, or start a new session or project.
- **Copy Branch Name** in the menu of a record of the History, on the computer, in Axiboard Remote and, with a long press, on the phone.
- **Stop all sessions** in the menu of a project.
- Axiboard Mobile has **Needs you**: a page with what waits for you in every project, then the sessions at work and the ones not read yet.
- Axiboard Remote splits a session's page as the desktop does: Split right, Split down, Add to split, Maximize, Remove from split.
- **Open beside** shows two sessions together on a Surface Duo and on tablets; on a phone, a swipe on a session's header goes to the next open one.
- Axiboard Remote shows the computer in use at the top of the sidebar, with its state and network, and changes it from there.
- The menu of a session on a phone and in Axiboard Remote has **Copy session ID**, and **Fork** for a running session too.
- The Chat on a phone and in Axiboard Remote goes to the previous and the next prompt.
- New project on a phone and in Axiboard Remote shows what Create will make.
- The command palette of Axiboard Mobile and Axiboard Remote has the commands of Git, of the files and of the open file.
- Axiboard Remote, tablets and phones with two screens show a diff side by side.
- The Session Overview of Axiboard Remote and tablets has a **View** menu: columns, rows on a page, groups as sections or carousels.
- The editor of Axiboard Mobile and Axiboard Remote goes to a definition, finds the usages, renames a symbol, and shows what a name is, with the language servers of the computer (the computer needs this version), and lists the symbols of the file and goes to a line.
- PDF and PowerPoint files open in Axiboard Mobile and Axiboard Remote.
- The command palette of Axiboard Remote shows the keys of its commands.
- **Show conflicts** of a pull request or merge request works on a phone and in Axiboard Remote too. The computer needs this version.
- Settings › Installers on a phone and in Axiboard Remote: add and change entries, the install prompt, import and export. The computer needs this version.
- **TinyASR** is one more engine for dictation, in Settings › Voice: a download of 39 MB that uses little memory and answers at once, in English, Spanish, Italian and Portuguese. It gets more English words wrong in an Italian sentence than the other engines.
- A microphone on every text field of Axiboard: a click opens it, with a small bar that stays until you stop it, wherever you go meanwhile. The words go in the field that is selected at the stop, or in the clipboard when none is. **Settings › Voice › Dictation** turns it off.
- **Write while I speak**, in that bar and in Settings › Voice, writes each sentence as soon as it is said.
- **Set up Axiboard**, at the first start: which coding agents are on the computer, the download of dictation with a field to try it in, the notifications, the pairing of a phone and a first project. Each step can be left out. An install from before sees the voice alone, once. Settings › Application opens all of it again.
- **A catalog of ready agents.** The Agents tab has two lists: **Catalog**, with some two hundred ready agents by area (software, security, design, marketing, finance, research, games, maps and more), and **Used**. A ready agent has its instructions and, where good ones exist, its skills already in it. It has no memory until it works: from its first session, or the first question it answers, it is in **Used** and learns on its own. In Axiboard Mobile and Axiboard Remote too.
- **A penetration tester among the ready agents**, written for authorized engagements: it works only inside a written scope, proves each finding, and comes with the **artex** skill, which drives a self-hosted ARTEX instance.
- **Export all of an agent.** Export has two choices: a copy to share, as before, or all of it, with its settings, skills, every memory and the history of its instructions, to bring it back as it was somewhere else.
- **Reset an agent.** In its Settings, after two questions: it forgets what it learnt, and one of the catalog goes back to how the catalog has it. In Axiboard Mobile and Axiboard Remote too, and in the menu of the agent's page in Axiboard Server.
- A skill can have files beside its `SKILL.md` (references, scripts). You read them before you approve it, and the session of the agent has them.
- A question to an agent can leave it something to remember: it waits for your yes in its Memory, as what a session proposes.
- Sessions find the agents of the catalog with `list_agents` and call them with `ask_agent` and `start_session`.

### Changed

- Projects and sessions are one list in the sidebar, seen **By project** or as **All sessions**; **Projects without sessions** shows or hides the projects that have none. On the computer, on the phone and in Axiboard Remote.
- The sidebar's icons are in one row, with their numbers inside: the lists (Projects, Agents, Files), then the pages. **Terminals** opens the Session Overview, and Stats its page: the list stays where it is. Plans are in Files.
- A session has three rows over it: the project, the tabs and the session. Its title comes first, with its CLI and its context after it, and **Add to split** is an icon. In the Chat, the message field is one box with its buttons in it: attach, Commands, Improve prompt, the microphone and Send.
- The Session Overview has its filters, the order and a **View** menu on the page, in one row; under its title each card says where the session is and whether it needs you, with an orange border when it does.
- The commands of the Git History are on the row of the views, with Push beside Pull, on the computer and in Axiboard Remote; on a phone Pull and Push are in sight and the rest is in “…”.
- The pages of Settings are listed in groups on the left, with the page's title beside the search and switches in the accent colour; on a phone they are a list in groups.
- The widgets of a project's Overview are as tall as what they say. The suggested ones no longer have **Waiting for you**, which repeated Needs you: it is still in the catalogue.
- The bar of Axiboard Mobile has Needs you, Projects, Terminals, Agents, Files and Settings; the Task Manager and Stats open from the computer's name.
- Fewer text sizes, none under 12 px, larger touch targets and more readable greys.
- Axiboard Remote has the frame of the desktop app: its icons in one row, Terminals after the divider, and Note, Tasks, Schedules and New session in the project's header, on one row.
- Axiboard Remote has one band over a session, with the tools of the terminal in its corner. Its Git tab has the views and the commands in one row and the history in columns, and its Settings have an index of their pages on the left.
- A permission in a session of Axiboard Mobile and Axiboard Remote says why the command is asked, when Claude Code says it. The computer needs this version.
- On a phone, the bar stays under a project's page, whose Overview has what waits on top, as large cards. What there is to look at shares the row of the arrows between sessions.
- The Chat of Axiboard Mobile and Axiboard Remote names files from the session's folder; an opened tool shows the whole path.
- When a phone or Axiboard Remote loses the connection, the last screen stays, with its time, and writing stops until the computer is back.
- On a phone and in Axiboard Remote, what is done only at the computer is listed, with the reason.
- Who has chosen no dictation engine gets TinyASR: the microphone of a session is there from the start, and its first click downloads it. An engine you chose stays the one in use.
- The microphone of a Chat and of a terminal no longer closes by itself when you are silent: it listens until you stop it, for ten minutes at most, and writes all of it then.
- The search of the agents finds every word you type, in any order.
- An agent's skill is no longer said to name files that are gone when they are the skill's own, or examples of a skill published for everyone.

### Fixed

- Opening a project's Files tab no longer shows an error for a file that was open and has since been deleted: its tab closes.
- A zoomed image is moved by dragging it with the mouse.
- A session that waits for a permission shows its request in the Chat and on its card of the Session Overview also after you looked at it.

### Removed

- The **Stop N running** button over a session: **Stop all sessions** is in the project's menu.

## [1.42.0] - 2026-12-31

### Added

- Axiboard Mobile and Axiboard Remote make, change and approve agents, and use them as the computer does: memory, skills, actions, trials, Ask, learning, export and import, reviews, two-agent tries, branch checks and unattended work. The computer needs this version too.
- The pages of issues and merge requests on a phone have **Start a session**.

### Changed

- New session and the other starts on a phone show what an agent brings, permissions and account included, under **Runs with**.
- New session on a phone asks before it starts an agent that has warnings, as the computer does.
- When a session asks to make or change an agent, you can read it all and answer on a paired phone too.

### Fixed

- On a phone, a sheet with fields keeps its height when the keyboard is up.
- New session on a phone no longer leaves the first message field under the keyboard.

## [1.41.0] - 2026-12-31

### Added

- An **Agents** section: make your own agents, each with its instructions, CLI, model, permissions, Claude account and the parts of Axiboard it may use, and start sessions with them. A session keeps its agent on resume, fork and continue.
- Start a session with an agent from New session, with a first message; default agents per project and track, **Start with…** on plan items and todos, and scheduled tasks that run as an agent.
- Sessions show their agent, and can be grouped, filtered and searched by it.
- Agents have memories and skills of their own (you write them, or their sessions propose them and wait for your yes) and actions: named prompts with an optional shortcut.
- **Ask an agent** about a selected text or a session, and put the answer back in your prompt without sending it.
- A model can propose, only when you ask and after showing what is sent, memories and skills from a session or a finished phase, a new agent, or a tidier memory.
- Sessions can ask your agents, start sessions with them, and create or change one with your yes at the computer.
- Before a session with an agent starts, Axiboard says what is missing and where to set it right.
- Checks with no model: what to look at in a session's branch, tests that got weaker, whether a new test failed before, who changed a file, and two sessions on the same file.
- Reviews by an agent, a pass required before landing, the same work tried with two agents, and trials that compare two versions of an agent's instructions.
- Unattended work: hand todos and plan items to an agent for the night, a quota reserve, a weekly token limit per agent, **Continue at** a limit's reset, send back a pull request with failed checks, a morning summary.
- Export an agent as a readable folder, and import it, or a Claude Code subagent.
- Agents in Axiboard Server, and in Axiboard Mobile and Axiboard Remote (to read and to start sessions with them). Apps outside Axiboard and the voice can start a session with one.
- Share a text, a link or an image from another Android app to a new session.

### Changed

- **Settings › Agents** is now called **CLIs**, on the computer, on the phone and in Axiboard Server. It holds what it held.

### Fixed

- A comparison of commits in the Git tab whose files could not be read says so, instead of staying empty.
- Searching the messages of a pull request no longer slows down on a very long one.
- Alerts and notifications no longer show a token of a known shape that is in a session's title.
- A menu closed right after it opened no longer keeps the Escape key from what is behind it.

## [1.40.2] - 2026-12-31

### Changed

- This version brings all of 1.39.2, 1.40.0 and 1.40.1 below, which were not published: a check stopped each release.

### Security

- `ws` 8.23.4 and 7.5.16 in Axiboard Mobile, without two weaknesses made public on 31 December (GHSA-25qv-j4h4-x525, GHSA-8862-65x6-997w).

## [1.40.1] - 2026-12-31

### Changed

- Nothing a user would notice: the corrections that the code inspection asked for.

## [1.40.0] - 2026-12-30

### Added

- An image opened in the file viewer, in the chat or from a transcript can be zoomed: `Ctrl` + mouse wheel (`Cmd` + wheel too on macOS, or a touchpad pinch), up to 10 times the size that fits; scroll to move around it.
- A pull request or merge request with conflicts can be resolved: **Resolve by hand** (for each conflict the target's lines, the branch's, both or your own text, then a merge commit pushed to the request's branch once you confirm) or **Resolve with an agent** (starts a session on it, which asks before it pushes).

### Security

- A schedule file of a project (`.claude/commands/schedule-*.md`) written on purpose can no longer change objects that all of Axiboard uses.
- The name of a scheduled task, of a project or of a session's CLI can no longer put an attribute of its own in Axiboard's window. A schedule file of a project, written on purpose, could.
- Packages with a known weakness are raised: `js-yaml` 4.3.3 (GHSA-2xrw-5p2q-h55j) in Axiboard's updater, and it, `ws` (GHSA-rx28-c24h-x234) and `ua-parser-js` in Axiboard Mobile.

## [1.39.2] - 2026-12-30

### Added

- Axiboard Server: the changed files of a pull request, and of one of its commits, show as a tree of folders, as on the phone: Enter closes and opens a folder, `e` and `c` all of them, `t` turns to the flat list; the line above counts the added and removed lines and the files marked as viewed, and says when GitHub lists only the first 3000 files.

### Fixed

- On Android, Axiboard Mobile no longer closes at each start after the computer removed the phone.
- A new Terminal session takes the size of its view at once: it stayed at 120 columns by 30 rows until the window changed size.
- After a restart of Axiboard, a terminal that went on running keeps every line: one could be lost, and the prompt shown twice.
- After a restart, a Terminal session is marked as working while a command runs in it and as idle at its prompt, not the other way round.
- A program that ends as soon as it starts shows what it said, not an error of herdr-core, and a session that cannot be resumed says why.
- Axiboard Server: in Docker, an agent installed by its own installer, such as OpenCode, is found and starts, and what is copied reaches the clipboard of your terminal.
- Axiboard Server: Installation no longer lists dictation, the microphone and Axiboard Screen, which a server does not have.
- Axiboard Server: a session has the same sign in the side bar and in the lists, a scheduled task that ran once says so, and quitting leaves no “is starting…” behind.
- Axiboard Server: `install-server.sh --uninstall` says what stays and how to end the sessions still running, and the guide says how to pair a phone.
- Axiboard Server: a session chosen in the side bar opens, also after a tab of its project was in view, and a long last message no longer pushes the other sessions out of the list.
- A pairing link selected by hand in the terminal of Axiboard Server is accepted by Axiboard Mobile and Axiboard Remote.
- The deb for Linux brings two libraries Axiboard needs to start (`libasound2` and `libgbm1`), which a small Debian lacks.
- In Axiboard Mobile and Axiboard Remote, a tall terminal whose text is at its top no longer opens blank: the prompt and the cursor are in view when it opens, after a resize and when the keyboard opens.
- The pairing screens of Axiboard Mobile and Axiboard Remote, and the question asked before a computer is forgotten, also say how to do it on Axiboard Server.
- “Fit to phone” (“Fit to window” in Axiboard Remote) switches off when the computer takes the terminal's size back, instead of staying on.
- In Axiboard Mobile on its side, the terminal has room again: the key bar is behind a button there, as it took all of it.
- Axiboard Server: a terminal has the size of the server's own view again when a phone turns “Fit to phone” off, not 120 columns by 30 rows.
- A terminal open in Axiboard Mobile says when the connection to the computer is lost, or when the computer has removed the phone, instead of staying as it was with no word.

### Security

- An architecture decision record shown in the Knowledge tab can no longer bring a style sheet or a form of its own into Axiboard's window.
- The guard that holds dangerous commands in sessions started by other sessions denies a command it cannot read within 5 seconds. One written to take minutes to read could run unchecked, as Claude Code stops waiting for the guard.

## [1.39.1] - 2026-12-29

### Fixed

- 1.39.0 was not published: its release stopped at the code inspection. This release brings it.

## [1.39.0] - 2026-12-29

### Added

- Axiboard Server: Axiboard in a terminal, for a Linux server with no graphical interface (x64 and arm64, glibc 2.34 or newer), as a tar.gz that `install-server.sh` installs in the home folder without root, as a deb, and as the Docker image `ghcr.io/axiumine/axiboard-server`. It runs while it is open: closing it, or losing the SSH connection, stops schedules, notifications and phone access, while the sessions go on in herdr-core; to keep it on, use tmux or Docker. It says when a new version is out, and never updates itself.

### Fixed

- Search and replace from Axiboard Mobile works again: the computer refused the Preserve Case option the phone sends.
- Later… from Axiboard Mobile works without a reason: the computer refused a session set aside with an empty one.

## [1.38.0] - 2026-12-29

### Removed

- Axiboard Mobile has no Donate button on Android and iOS, as the stores do not allow one there. Axiboard and Axiboard Remote keep it.

### Added

- Axiboard Mobile has a demo: **Try the demo** on the pairing screen opens the app on made-up sample data, with no computer and no network. Nothing of it is saved, and **Leave demo** is on every screen.

### Fixed

- On Android the permanent notification of Axiboard Mobile no longer stays on “Connecting to …” once the app is connected.
- The iOS build on Expo stopped while installing the packages: it now uses the same Node as the other builds.

## [1.37.6] - 2026-12-29

### Fixed

- 1.37.5 was not published: its release stopped at the end-to-end tests. This release brings it, with 1.36.0 to 1.37.4.

## [1.37.5] - 2026-12-29

### Fixed

- 1.37.4 was not published: its release stopped at mutation testing. This release brings it, with 1.36.0 to 1.37.3.

## [1.37.4] - 2026-12-29

### Fixed

- 1.37.3 was not published: its release stopped at the code check. This release brings it, with 1.36.0 to 1.37.2.

## [1.37.3] - 2026-12-29

### Security

- Axiboard Mobile is built with node-forge 1.6.0, which closes the advisories on 1.4.4 (certificate checks, high). 1.37.2 was not published: this release brings it, with 1.36.0, 1.37.0 and 1.37.1.

## [1.37.2] - 2026-12-29

### Changed

- The jobs of a release on Axiumine's own Linux runners all run on `runner3`. 1.37.1 was not published: this release brings it, with 1.36.0 and 1.37.0.

## [1.37.1] - 2026-12-29

### Fixed

- 1.36.0 and 1.37.0 were never published: their release stopped at the code check. This release brings both, with the clean-ups that check asked for.

## [1.37.0] - 2026-12-28

### Added

- A pull request or merge request with conflicts has **Show conflicts**: the conflicting files, with the lines of the target branch and of its own branch. Needs Git 2.38 or newer.

## [1.36.0] - 2026-12-28

### Fixed

- The app's package holds only what the app reads when it runs: every release since 1.31.0 also carried the source tree with its tests (about 170 MB of the installed app), and a package built where the tests had run carried their coverage report too (a 511 MB deb).
- On Linux the windows of the installed app had no icon of their own, so a desktop that takes it from the window showed a generic one.

### Security

- The merge queue's program (git-mq) is built with ratatui 0.30, and no longer carries the lru 0.12 of ratatui 0.29 (GHSA-rhfx-m35p-ff5j, low).

## [1.35.0] - 2026-12-27

### Added

- Settings › Application › Message Count in Sidebar (on): turn it off to hide the number of messages on the rows of the sidebar's sessions.
- Sessions can detach folders from a project (`detach_project_folder`): up to 50 paths, or every attached folder that is gone from disk, after one yes of yours. Nothing on disk is deleted.

### Changed

- Axiboard runs on Electron 43.10.1, and Axiboard Remote on Electron 45.8.2.
- A release is started by hand (`gh workflow run release.yml --ref vX.Y.Z`): the run at 03:00 Europe/Rome that built the latest version tag is gone.

### Fixed

- A session no longer starts without Axiboard's tools, or without the IDE link, when the system refuses a free port once: it is asked for again.
- A Claude Code session started by another session or by a schedule no longer hangs on the trust question for an attached folder that got its own git repository after it was attached: the trust of the project's attached folders is recorded again before it starts.
- A Claude Code session that is stopped at a question before it starts shows as waiting and notifies you, instead of staying “starting”.
- Node Knowledge: the download of codebase-memory-mcp works on Linux systems with a glibc older than 2.43 (it takes the statically linked build), and where new folders can be written by their group (umask 002). Its installer also adds its folder to your `PATH`, as CBM's own installer does.
- Axiboard Mobile and Axiboard Remote tick, edit and add to a project's plan and todos by entry, so a change is no longer refused because another session moved its line.
- Axiboard Mobile and Axiboard Remote say when a repository has no view of GitLab because the computer has no GitLab CLI (`glab`).
- New project: a creation that fails without saying why now shows “Could not create the project.” in the dialog, instead of closing it as if the project had been made.
- Node Knowledge › Trace: picking one of the symbols offered for an ambiguous name traces that symbol, not the name typed again.
- Settings › Agents › Who does the work: after a model is picked, the list still shows all the models, not only those like the picked one. “Other…” lets you write a name.
- Settings › Node Knowledge: the text boxes are wide enough to read their values, such as the file limit under “Up to”.

### Security

- The packages that build Axiboard, Axiboard Mobile and Axiboard Remote take newer `semver`, `qs`, `glob`, `minimatch` and `ts-deepmerge`, which closes their security alerts.
- Axiboard Remote is built with `tar` 8 (and `node-gyp` 13), which closes the security alerts on `tar` 7 in its packaging tools.

## [1.34.1] - 2026-12-26

Everything listed under 1.34.0, with what the code checks of a release stopped put right. The app does the same.

## [1.34.0] - 2026-12-25

### Added

- On a Mac with macOS 14 or later, Axiboard can do a step of a plan with the mouse and the keyboard, in the apps the step names, once you turn it on in Settings › Features › Screen and set **Reasoning** to Claude Code in Settings › Agents. macOS asks for **Accessibility** for Axiboard Screen, and for Touch ID or your password.

## [1.33.0] - 2026-12-25

### Added

- Settings › Voice › **Without asking**: choose what the voice does as soon as you say it, with no yes of yours: write, start sessions, stop sessions, carry out a plan, use the mouse and the keyboard, and do what cannot be undone. **Allow all** turns them on together. All of them are off until you choose.

### Fixed

- The built-in project templates (Customer, Feature, Research) are there again in an installed app: they were not copied to the data folder, so a new project offered none.

## [1.32.0] - 2026-12-25

### Added

- On a Mac, dictation uses the speech models FluidVoice has already, where they are: nothing is copied or downloaded again. Settings › Voice lists Parakeet v3 and Fluid Parakeet Pro, and Qwen3-ASR when FluidVoice has it; press **Use**. The first time, macOS takes up to a minute to get Parakeet ready.
- Settings › Voice shows every file of a speech engine and of a model of Ollama, with its size, its path and a button that shows it in the Finder or in the file manager.

### Fixed

- Settings › Voice marks the engine you chose as **In use** at once, no longer only when the page is opened again.

## [1.31.1] - 2026-12-25

Everything listed under 1.31.0, with what the code checks of a release would have stopped put right. The app does the same.

## [1.31.0] - 2026-12-25

### Added

- **Voice**: speak where you would type. Hold Cmd/Ctrl+Shift+D, or click the microphone of a session, and your words are written there, never sent. A speech model you download in Settings › Voice does it on this computer, and the sound never leaves it. Until you have one, the shortcut only says where to get it.
- Voice commands, in Italian and in English: press Ctrl+Alt+V in any app (Win+Alt+V on Windows), or type them with Cmd/Ctrl+Shift+Y. "New Codex session in App" is done at once, and "undo" takes the last thing back. **Always listening**, off until you turn it on, waits for "Axiboard": it can open things and stop what is going on, but a yes, a note or a change of a plan needs the keys or a click, as a video could say the name too.
- Ask for things in your own words, with a local model that runs in Ollama: it reads your sessions, plans and files, and asks before it changes a plan, starts a session or sends a message. Choose and download it in Settings › Voice; it has to be in the GGUF format.
- Have a task thought through into a plan, by the local model or, after your yes, by Claude Code, Codex or OpenCode. You read each step and approve the plan before anything is done; then Axiboard starts its sessions, step by step.
- On Linux with X11, Axiboard can do a step of a plan you approved with the mouse and the keyboard, in the apps the step names, once you turn it on in Settings › Features › Screen and set **Reasoning** to Claude Code in Settings › Agents. Touch either and it waits. It never uses a terminal, a password manager or the system's settings.
- Sessions you started can look at a window and point at something on it, once you turn it on in Settings › Features › Screen: each asks you first, for one program and 10 minutes. On macOS 14 or later, on Windows and on Linux; with Wayland you choose what to share, and nothing is drawn.
- In a plan you follow yourself with **Guide me**, press **Show me where** in a step, or say it: Axiboard looks once at the window of that step's app and marks the place, and presses nothing. With the local model the mark can be in the wrong place: read what is there before you press it. It needs “Let sessions look at the screen”; it is not there with Wayland, nor when Codex or OpenCode thinks for you.
- Settings › Agents › **Who does the work**: the provider, the model and the effort that think your tasks through, and those of the sessions another session starts without naming them.
- Settings › Application › **Installation** says whether what Axiboard works with is in order, such as the CLIs, gh, glab and Ollama, with the command to copy where something is wrong. Axiboard never runs it. A paired phone and Axiboard Remote show the same list.
- Axiboard Mobile and Axiboard Remote: dictate in a session's chat, for up to two minutes. Your computer writes what you said at the cursor, and nothing is sent by itself. It needs a speech engine on the computer.
- Axiboard Mobile and Axiboard Remote: Settings › Voice, to download, choose and delete the computer's speech engines and choose the model for commands.
- Axiboard Mobile and Axiboard Remote show the plan the computer is carrying out, with **Pause** and **Stop**. A plan is approved, changed and resumed only at the computer.
- A session you started from the phone says so in the lists.
- Axiboard's questions say how long is left, and whether you can answer by voice or only with a click.
- The editor finds the usages of a symbol (`Shift+F12`) and its implementations (`Ctrl+F12`, `Cmd+F12` on macOS), and goes to its type and to what it implements from the right-click menu: with the language server, else from the project's code graph (Node Knowledge).
- The editor shows beside each function, class and type how many symbols use and implement it; a click lists them. **Usages** in Settings › Editor turns it off.
- The editor goes to the last edit (`Ctrl+Shift+Backspace`), to the next and previous problem (`F8`, `Shift+F8`) and to the next and previous method, and the command palette has these commands too.
- A project's Files tab: `Ctrl+Tab` switches between the open files, the ones used last first.

### Changed

- The app for Android and iOS is called Axiboard on the phone and in the stores, no longer Axiboard Mobile.
- From a phone, a session that may use the screen of the computer can only be stopped: nothing else is typed in it, and the phone says why.
- Axiboard Mobile: when the computer refuses what you type in a session's terminal, the phone says **Not typed** and why. Until now the key was lost without a word.
- Go to Definition (now `Ctrl+B` or `Cmd+B` too) on a definition lists its usages, and with `Ctrl` or `Cmd` held the name under the pointer looks like a link.

### Fixed

- A scheduled session whose conversation goes on under another id, as after a fork, stays its schedule's, which no longer starts a second one beside it.
- A session keeps who started it when its conversation goes on under another id.
- Prompt Improver: the first letter of a prompt that Claude Code only suggests is no longer read as text you typed.
- In a project's own window, the commands for its tabs (Project Git, Project Files and the others) switch its tab.
- Go to Definition through the code graph goes straight to a name written the same way, and no longer asks between names that differ only in upper and lower case.

### Security

- A page that is not one of Axiboard's own, such as the preview of an HTML file, can no longer use the microphone or the camera.
- A session's question is answered only from one of the app's own pages, or from a paired phone.
- Axiboard's questions write out more of the characters that are drawn as nothing, so that a command cannot hide part of itself.
- On macOS and Linux, a signal sent by another program no longer opens Node's inspector in the installed app.
- On a Mac, the permission to record the screen is asked for by a small program of its own, Axiboard Screen, so that no session gets it. You unlock it with Touch ID or your password.

## [1.30.0] - 2026-12-25

### Added

- Agents can send you a text and files, up to 500 MB each, on the devices you choose: ask a session to put a file on your phone, on a computer with Axiboard Remote or on all of them. Two new tools do it, `list_devices` and `send_to_devices`; Settings › Notifications turns them off with the other notifications from agents.
- Apps outside Axiboard with **Read, plan and start**, those already connected too, can do the same with the files of the projects they see.

## [1.29.1] - 2026-12-24

### Added

- A project’s Files tab: drag files or folders from your computer onto the tree to move them into the folder you drop them on (a file’s row means its folder, the empty part means the root). A name already there is not overwritten.

### Fixed

- Axiboard Mobile, on Android: the keyboard no longer covers the field for a new todo in a card low on a project's Overview.
- Axiboard Mobile and Axiboard Remote: with a large text, a row of a project's Overview keeps room for its name beside the tab and the time.
- Axiboard Mobile and Axiboard Remote: with a large text, the names over a chart of a project's Overview are no longer cut in half.
- Axiboard Mobile and Axiboard Remote: Back, or Escape, while a row of a list is dragged puts it back in its place, and nothing else.
- Axiboard Remote built again on the same computer after a new version shows that version, not the one before.
- Axiboard Mobile and Axiboard Remote: the Overview's **At a glance** no longer cuts its last number in a small card.

## [1.29.0] - 2026-12-24

### Added

- A project's Overview is made of widgets, 76 in all, that sum up all its tabs, in Axiboard, Axiboard Mobile and Axiboard Remote. A row opens the exact session, file, pull request or job.
- **Edit overview**, in Axiboard, Axiboard Mobile and Axiboard Remote: add, move, resize and remove widgets, with the mouse, by touch or from the keyboard, for all projects or for one.
- The Overview's widgets show when each item of the plan was closed and by whom, and todos opened and closed by week, counted from this version on.
- Axiboard Mobile and Axiboard Remote: the Preload tab lists the running sessions to restart however `local.sh` was changed, not only after you save it from the app.

### Changed

- A project's Overview shows a suggested set of widgets in place of the page there was before; **Start from** › **Classic** brings its contents back.
- Preload tab: the sessions to restart now include those in a window of their own, and a `local.sh` saved outside Axiboard counts.
- The Git tab asks GitLab's CLI again a minute after it gave no answer, and keeps its last answer meanwhile.
- Axiboard Mobile and Axiboard Remote: in the Factory tab a long spec scrolls inside its box, so **Approve** and **Reject** stay close.

### Fixed

- Git tab: in a project with a folder that is not a Git repository, the History opens the commit, file or repository asked for at every visit, not only the first.
- GitLab tab, in Axiboard, Axiboard Mobile and Axiboard Remote: the list no longer marks as **Approved** a merge request that nobody approved, in a project that requires no approval.
- Axiboard Remote: on a touch screen, the field in use is scrolled back into sight when the on-screen keyboard covers it.
- Axiboard Remote: scrolling the Factory tab no longer takes the focus from a field.
- Axiboard Mobile and Axiboard Remote: the page of a GitLab merge request no longer says **Approved** when nobody approved it, in a project that requires no approval.

## [1.28.3] - 2026-12-24

The same app as 1.28.2.

### Fixed

- Releases: the end-to-end tests expect the sidebar as it is, in two rows. They stopped every release after all its other checks had passed.

## [1.28.2] - 2026-12-24

### Changed

- Releases: pushing a version tag no longer starts the build. The latest tag is released at 03:00 Europe/Rome.

### Fixed

- The status bar no longer says "Indexed 1 sessions" every few seconds while a session runs. It speaks of the first reading of the sessions, of one that takes more than two seconds and of a failure, which now stays in sight for at least half a minute. The lists and the search are kept up to date as before.
- A project's note panel shows only while that project is in front, and each project has its own: it no longer stays over the other projects.

## [1.28.1] - 2026-12-24

### Fixed

- With many sessions open the window could almost stop answering: terminals that were not on screen were still drawn each time a program in them turned mouse tracking on.

## [1.28.0] - 2026-12-23

### Added

- Settings › Agents › Apps outside Axiboard: Claude on the web or on your phone, or another app that uses MCP servers, can use Axiboard through the Cloudflare or ngrok tunnel of Mobile access. Each app has a token of its own, the projects it sees and what it may do: read, change the plans, start sessions. It is off until you turn it on.
- A session an app outside Axiboard asks for starts only after your yes, on the computer or on a paired phone, with its prompt and permissions in the question. Its row says which app started it, in Axiboard, Axiboard Mobile and Axiboard Remote.

## [1.27.1] - 2026-12-23

### Added

- Chat, in Axiboard, Axiboard Mobile and Axiboard Remote: a question of Claude Code is answered in its card: pick the options or write an answer, then **Submit**.
- Chat, in the three apps: a plan that waits for approval has **Approve** and **Change plan**, where you write what Claude should change.

### Fixed

- Chat: the last answer of a question is shown again when one of the answers was written by hand (Claude Code 2.1.357 words that result in another way).

## [1.27.0] - 2026-12-23

### Added

- The sessions in a window of their own come back in it when Axiboard starts again, each window where it was and with its panes. A window whose sessions have all ended stays closed: none is started for it.
- The Sessions tab's page has a button after New session that opens every session shown there, each in a window of its own; more than six are asked about first.
- Command palette: `>!` lists the open sessions alone, by their names.
- The mouse over the memory or the quotas in the status bar shows their details and a button that opens the Task Manager or Stats in a window of its own.
- Axiboard Mobile and Axiboard Remote: the merge queue of a project, and its automatic fixer, can be turned on and off from the Queue tab.
- Axiboard Remote, and Axiboard Mobile on DeX and wide tablets: a session opens in a window of its own from its menu, and a button after New session opens all the running ones shown.
- Axiboard Mobile on DeX: the status bar of the computer. There and in Axiboard Remote it also shows the quotas of Claude and Codex, and the mouse over a part shows its details and a button that opens its page in a window of its own.
- Axiboard Mobile and Axiboard Remote: set up the computer from the app: Node Knowledge's program (install, update, choose, set up for the agents), a folder's own settings, Claude accounts, a project's language servers, the memory updates and the worktree command for agents' worktrees.
- Axiboard Mobile and Axiboard Remote: update Axiboard on the computer (Settings › Application): check, download, and restart to install.
- Axiboard Mobile and Axiboard Remote: schedules get the one-time date, catch-up, session settings, conditions (with Test check), templates, a list of all tasks and the month calendar.
- Axiboard Mobile and Axiboard Remote: create pull requests, merge requests and issues, and edit the title, labels, assignees and milestone of issues and merge requests (and a merge request's reviewers).
- Axiboard Mobile and Axiboard Remote: GitLab pipelines: run one with variables, manage schedules, and see runners, environments (with Stop), deployments and the CI file with its check. GitHub Actions: the Pending jobs page.
- Axiboard Mobile and Axiboard Remote: the Git Graph has the repository's settings and remotes, squash merge, force push with lease, tag details and archives; Init Git in a project folder, and Write commit message in the Commit dialog.
- Axiboard Mobile and Axiboard Remote: the full New project form (several folders, worktrees, repositories found inside, template and icon), Tasks… to run a folder's tasks, adopting and exporting a plan, stopping everything in a project and removing its icon.
- Axiboard Mobile and Axiboard Remote: sessions can be set aside until later, show their pull requests (with link and unlink) and the changes they made in Axiboard, with Undo; the lists offer Group by → Next step, Later and the pull request and quiet marks.
- Axiboard Mobile and Axiboard Remote: the open questions in the notification center, the review of the agent setup warnings, editing a proposed file change before accepting it, and restarting sessions after a `local.sh` is saved there.
- Axiboard Mobile and Axiboard Remote: the Installers of a session's commands (run, update, cancel), the use of your skills, and a command palette (Ctrl/Cmd+Shift+P with a keyboard, or a button on the Sessions tab).
- Axiboard Mobile and Axiboard Remote: the interfaces an agent shows with `show_ui` are drawn in the chat.
- Axiboard Mobile and Axiboard Remote: the live dashboard of the merge queue, and a Refresh button on Stats.
- Axiboard Mobile and Axiboard Remote: the project's Sessions tab has one Chat, Terminal, Cards switch and opens on the view you chose last; cards have Resume, Stop, the context used and who launched the session, and a phone has New session in the header.
- Axiboard Mobile and Axiboard Remote: **Continue in…** carries a session's work on with another CLI, also from the notice that a limit is reached; **New squad…** is in a project's menu.
- Axiboard Mobile and Axiboard Remote: download CI logs and artifacts (GitHub and GitLab) and a project's activity history to the device.
- Axiboard Mobile and Axiboard Remote: Node Knowledge has a Code map of an indexed folder, its most called functions and the calls between them.

### Changed

- Software factory: L3 With merge is fully autonomous. It merges also where the base branch does not require pull requests, in Axiboard's own repository, when nobody answered its question (one whose answer can be undone is no longer asked), when the change is too long for the reviewers to read whole, and when it touches CI, dependencies, migrations, `shared/`, authentication, payments and the other delicate files: the notice of the merge names them, with the answer it gave itself. What the approver does not let through goes back to the builder instead of to you, and a job stacked on another goes on to its merge by itself. A project already at L3 follows the new rule: lower its level to L2 to keep reading every pull request.
- The icons on top of the sidebar are in two rows: above, smaller, the Task Manager, Stats, Notifications, Global settings, Mobile devices and the sidebar's own window; below, Projects, Sessions, Plans, Files and Hide sidebar. The command palette has no icon there any more: its keys are in Settings › Shortcuts.
- The command palette lists the last five commands you used first, a session, project or tab you went to among them.
- The status bar counts the running sessions out of all of them (`13/406 sessions`), and the mouse over them says how many are active and archived.
- A project's Queue tab comes right after Git, before Factory.
- A project's Settings tab is as wide as the page, with the same sides as the global Settings.
- Axiboard Remote, and Axiboard Mobile on DeX: the icons of the sidebar are in two rows, the pages above and the lists below, and the status bar counts the running sessions out of all of them.
- Axiboard Mobile and Axiboard Remote: the Queue tab comes before Factory.
- On the desktop a session is pinned ("Pin session"), as in the companion apps; projects are still starred.
- Axiboard Mobile and Axiboard Remote: on a computer the Sessions sidebar and its cards share one toolbar and one search, and Stop N running is in the bar of a project's Sessions tab in every view.
- On the desktop, a project's Cards have the search field always in sight, in the bar.

### Removed

- Saving the answers of side questions (`/btw`), in every app: Axiboard takes its hook out of the Claude Code settings by itself, and the answers already saved stay on disk.

### Fixed

- A session of Claude Code or Codex starts also when its first prompt begins with "-", such as a list of things to do: the prompt was taken for an option and the session ended at once.
- Git tab, History: Fetch is off while a pull or another fetch runs, as Pull was, so the two no longer collide.
- Axiboard Mobile and Axiboard Remote: in Git › History, Fetch, Pull and Push can no longer run at the same time.

### Security

- Software factory: a commit of the builder with a file that may hold a secret (`.env`, keys, certificates, credentials) no longer reaches GitHub. The branch was sent after the checks and before the review; now it goes back to the builder first, also when a later commit took the file away.

## [1.26.2] - 2026-12-23

The first published version with everything listed under 1.26.0: the releases of 1.26.0 and 1.26.1 stopped at their code checks. The app is the same.

## [1.26.1] - 2026-12-23

Not published: its release stopped at its code checks. The app is the same as 1.26.0.

## [1.26.0] - 2026-12-23

### Added

- Software factory: where a project's merge queue is on, a job that merges alone lands through the queue after all its checks, several at a time; a rejected commit goes back to the builder, and a withdrawn one, or a queue turned off, asks you. Stopping or rejecting a job, or taking back its consent, takes its commit out of the queue; one that lands anyway is told to you.
- Merge queue: a Queue tab in each project, off until you turn it on, checks the commits its sessions send and lands those that pass; rejected ones show why, with Retry, Withdraw and Open session (on Windows it runs on an engine of Axiboard's own).
- Axiboard Mobile and Axiboard Remote show a project's merge queue on a Queue tab, with Retry, Withdraw, Pause, Resume, approving a landing, Start a fixer and the session that sent each commit; turning the queue on or off stays on the computer.
- With a project's merge queue on, its sessions get tools to send their commit (land), follow it, withdraw it and update their worktree; each is told by a message whether it landed, was rejected or was withdrawn.
- Merge queue: a rejected commit that no session deals with offers Start a fixer (a new session in its worktree, or in a new one from that commit), can start one by itself if you turn that on, and tells you when nobody is on it.
- The macOS and Linux apps carry the program of the merge queue (git-mq), so it needs no install; the Linux one runs whatever the distribution's C library. It is used before one installed on the computer. Building the app from the source now needs Rust, or `AXIBOARD_SKIP_GIT_MQ=1`.
- Installers: git-mq, a local merge queue for agents that work at the same time, at the commit the merge queue of Axiboard is written for (macOS and Linux).
- Preload tab: after you save a `local.sh`, the running agent sessions that load it are listed, each with **Restart session**, which stops it and resumes it with the new variables. Nothing restarts by itself. OpenCode sessions are not offered it: their tools run in OpenCode's shared service.
- In the desktop's Chat, a file named in the text of a message (`src/app.ts:12`) is a link that opens it, when the computer finds it, as on the phone.
- **Close pane**, a shortcut with no keys until you give it some: the session in front leaves the split and keeps running.
- A shortcut to switch from the Chat of a session to its terminal and back: give it keys in Settings › Shortcuts.
- A scheduled task with a condition lists its skipped starts, each with the reason: Skipped starts in the task's menu.
- The software factory asks you when its reviewers find the same problem in two reviews in a row, without using up the rounds that are left.
- A limit on account usage for sessions started by sessions: from the percent set in Settings › Agents, a session starts no other one. It is off (0) until you set it, and never holds a session you start yourself.
- Worktrees tab, on the computer and the phone: **Select** ticks several worktrees to remove them together. The confirmation lists every one; the main checkout is never offered, changed and locked ones stay unless you say otherwise, one that fails does not stop the others, and the result of each is shown.
- Software factory: the builder can run on OpenCode, on a model of OpenRouter. It keeps its conversation from round to round, never gets your OpenRouter key, and a change to the git config, the hooks or the job's branch on the remote during a build stops the job for you. It has no system sandbox, and a free model does not reach the end of a job. A project that allowed OpenCode for its judges allows it again before its builder can run there.
- Sessions can put Axiboard in order: `update_sessions` renames, stars, archives and moves sessions, `update_project` renames or closes a project and adds, renames or closes its tracks, and `undo_change` takes such a change back. Each change is logged. A session changes only its own project, unless you let sessions read every project.
- **Changes it made**, in the menu of a session that changed something with those tools, shows each change with the values before and after, and undoes it.
- Sessions can show you a file at a line beside their terminal, a tab of a project or another session (`open_in_axiboard`), only while you are looking at the session that asks.
- Cmd/Ctrl+F finds in the diffs shown as text, in the Git tab and in a pull request.
- Sessions can create a project or attach folders to one (`add_project_folder`), read and start the tasks of `tasks.json` (`read_tasks`, `run_task`), and make, change and run repeating scheduled tasks (`update_schedules`). What starts commands or cannot be taken back waits for your yes, and no answer in time is a no.
- The questions of those sessions show in a corner of the window, on Axiboard Mobile and on Axiboard Remote, with **Allow** and **Don't allow**. The session that asks counts as one that needs you, and its notification leads to it. **Allow** waits a moment after the questions move and for the end of a long one, and the values read from an `envFile` are not shown.
- `start_session` can go on from another session: `resume` opens a closed one again with a new prompt, and `forkFrom` starts a new one with a copy of its conversation (Claude and Codex). The same limits hold, and it takes the settings of that session's folder.

### Changed

- With the merge queue on, a new worktree branch starts from the target branch as origin has it.
- Sessions can reopen a project or a track that has scheduled tasks, after your yes to starting them again.
- A prompt that a session wrote for a scheduled task is sent to the CLI as text, so it runs no command such as `/clear`.
- The sessions of the agents, the stages of the software factory and the checks of the merge queue run at a low priority, with every test and build they start: the other apps and Axiboard itself come first when the computer is busy. They still use every core that nobody else wants. A terminal of yours and the tasks keep their priority; a session that was already running gets it when Axiboard starts again, for what it runs from then on.
- The project brief tells agents that the sessions' environment variables go in `local.sh`, and not to read or print what is in it.

### Removed

- Intel Macs are no longer supported: Axiboard and Axiboard Remote for macOS are for Apple silicon only. An Axiboard already installed on an Intel Mac keeps working, but cannot install this version or a later one.

### Fixed

- A prompt given with a resume or a fork reaches Claude and Codex, and with a resume OpenCode: it was dropped before.
- Two sessions started at about the same time from a session window, such as two splits, no longer can take each other's place.
- A main window that is loaded again no longer takes back the sessions that are in windows of their own: it shows them as being there.
- After a restart, an OpenCode session that kept running shows at once that it is working or waiting for you, not only from its next change.
- The output of a `!` command typed in OpenCode now reaches the message viewer: the command shows once it has finished, with its output.
- A session started in a worktree no longer gets the other attached checkouts of the same repository (such as its main checkout) as extra directories.
- Worktrees tab: removing or moving a worktree also updates the other projects that had it attached, or started sessions inside it.
- Worktrees tab: after an action the worktrees are read once, not twice.
- Axiboard Mobile and Axiboard Remote: when a session's id changes (a fork, or Codex getting its own), the chat reads the new conversation from its start instead of going on from where the old one was.
- Axiboard Mobile: on Android the keyboard no longer covers the fields of a schedule, or the last lines of a file while you edit it.
- Axiboard Mobile: on Android the keyboard no longer covers the settings, the consents and the OpenRouter key of the Factory tab.
- Axiboard Mobile: a file of this phone opened again is read again, so it shows what another app wrote in it, and a save that finds such a change offers to reload the file as well as to write over it.
- Claude sessions: after a first `/branch` or accepted plan, the app follows the later ones of the same session too, instead of staying on an earlier conversation.
- Tasks from `tasks.json` and a worktree's post-create and pre-remove commands now load the project's `local.sh` files, as sessions do.
- Axiboard Mobile and Axiboard Remote: a setting saved while the settings cannot be read again shows what the computer stored, not the value from before beside "Saved".
- Axiboard Mobile and Axiboard Remote: quick changes to the same Node Knowledge setting are saved one after the other, and the settings are read again after each save.
- Search in messages (First, Last) runs beside the app instead of holding up its windows and terminals while it reads.
- Axiboard Mobile: saving a file another app opened it with asks before writing over a change that app made since you opened it.
- Axiboard Mobile: on Android, choosing a photo or a file to attach no longer detaches the terminal and turns off "Fit to phone" (for two minutes at most).
- A file opened with Axiboard or dropped on the sidebar is listed under its real path: opening it through a symbolic link, as `/var` for `/private/var` on macOS or in another letter case on Windows no longer gives two entries and two windows.
- Axiboard Mobile and Axiboard Remote: a pull request's or a commit's file that GitHub takes for binary, but that reads as text, shows its diff when you open it, as on the desktop (with a computer that has this version).
- Stop on a Claude, Codex or terminal session now ends what the session started too, also a child that ignores the hangup, as the Task Manager's Stop does.
- Claude accounts on macOS: a folder written once with a final slash and once without no longer shows its usage as n/a.
- Projects Folder now refuses a path that is not a full one on this computer, such as a Windows path on macOS or Linux, instead of creating projects in an unexpected place.
- OpenCode and Codex sessions show up and are followed live also when the CLI's database or sessions folder is made while the app is open, as on its first run.
- OpenCode: a first prompt that starts with a dash now reaches the session instead of being read as an option.
- "Continue in…" tells the new session that the last turn may have stopped halfway, so it checks before running a command again.
- Windows: uninstalling no longer leaves an empty registry key for Axiboard under Applications.
- Actions: the Workflow file tab of a finished run shows the file as soon as it is read, instead of staying on “Reading the workflow file…” until something else redraws the page.
- Editor: a view with the minimap inside a scrolling box no longer gets a horizontal scrollbar one pixel wide.
- In a narrow window, such as the detached sidebar, a submenu with no room on either side opens under its row (or over it) instead of covering the menu it comes from.
- Chat: an interface that shows its own title no longer has that title repeated in the head of its card.
- Settings › Node Knowledge: after a save, a field shows the value codebase-memory-mcp kept (a number too large for it is lowered), and a field that was skipped while you were in it shows the saved value when you leave it.
- A CLI turned off in Settings › CLI Agents is no longer offered by the New session, split, track, plan item and Add File to New Chat menus.
- Session Overview: a session started or resumed from the page while Settings or the Task Manager covered it before it was up no longer switches to the Projects tab; it is there, in focus, when the page comes back.
- Session Overview: during a search, only the sessions started from the page join the results, not those a schedule, the phone or another window starts meanwhile.
- Session windows: bringing back a split that was started while the Session Overview was open sizes its terminal at once, even when it is hidden.
- Session windows: in the placeholder of a session in its own window the focus goes to Show window, so that an Enter meant for the terminal no longer closes that window; the window button of its Overview card says Show window; and its window follows changes of the prompt improver's settings.
- Split sessions: a split made while the Session Overview is open no longer changes the session in front; a session's window no longer takes a session that ended out of the other windows' layouts; and a session missing from the list for a moment keeps its pane in the saved layout.
- Chat: the file panel stays open beside the chat, so a file opened from the chat is on screen.

### Security

- Tasks that `schedule-*.md` files bring arrive turned off, with a notification: a file that anything can write no longer starts a session by itself.

## [1.25.0] - 2026-12-23

### Added

- Software factory: the computer does not go to sleep on its own while a stage runs, or while a merge waits for its checks.
- Software factory: a merge the factory makes itself waits for the checks of the pull request on GitHub, on the very commit it merges, up to the time you set (Wait for checks, two hours).
- Software factory: the check command runs on the base branch before a build, once for each new commit. While it fails, new jobs wait instead of spending their rounds on it; Start anyway lets the job that repairs it through.
- Software factory: before a job stops for you, a second opinion reads what happened and may run the stage again, give the builder one more round with a new way, or have the spec written again. Never for safety, an escalation or a spec to read; once for the same stop and twice at most for a job. The report lists these jobs under "Went on by itself". Recover by itself, in the settings, turns it off with the recoveries below.
- Software factory: checks that fail run once more on the same commit before they cost a round, and the pull request says when only the second run passed; a failure that comes back makes the builder take another way, and the last round gets a stronger Claude model.
- Software factory: while the provider of a stage has no quota left, another one takes its stages: Claude Code, or Codex when the project agreed to it.
- Software factory: caps in dollars for a job and for a day, with a notice at 80%, and a cap on the pull requests the autopilot leaves waiting for you. All three are off until you set them.
- Software factory: a question can have a deadline (Wait for an answer, off until you set it). It then says what the factory would go on with, and when the time is up the job goes on with that, only if the choice can be undone. The pull request says what was assumed, such a job is never merged alone, and an answer that comes late on the issue becomes feedback.
- Software factory: the intake reads what you answered and why you rejected earlier jobs of the project, so it does not ask the same thing twice. They are precedents, never permissions; the intake of an issue reads only what was already said on issues.
- Software factory: a pull request that waits for you is followed. Its failed checks, and the changes asked for by reviewers who can write to the repository, go back to the builder, three times at most. Follow pull requests, in the settings, turns it off.
- Software factory: after a merge of its own, the factory watches the checks of the base branch; when the merge broke them it prepares a draft pull request that undoes it, tells you, and merges nothing.
- Software factory: with the autopilot on, the factory can find work by itself: the checks of the base branch that fail on GitHub, and the high or critical Dependabot alerts that have a fix. Each becomes a marked todo, one of each kind at a time. Off until you turn them on.
- Software factory: an item that is larger than one pull request can be split: the parts left out go to the todos, five at most, and the autopilot goes on with them (Split large items, off until you turn it on). The parts of an issue wait for your mark.
- Software factory: once a week the factory can read what went wrong in its last jobs and propose up to three small changes as todos; none starts before you mark it (Propose lessons, off until you turn it on).
- Software factory: the report says what the jobs of the last 30 days took: rounds, cost and how often you stepped in.
- Software factory: a stage that says nothing for 30 minutes with no command running, or makes the same failing call six times in a row, is stopped and started again.
- Software factory: a folder can have a screenshot command. It runs before the UX and UI review, and those reviewers open the pictures it leaves instead of judging from the code alone.
- Software factory: a message can be sent to a builder at work, from its panel: it stops, reads it and goes on in the same round.
- Software factory: a builder on Claude Code can run in Claude Code's sandbox, where it writes only in its worktree and in what a commit and the package managers need (Sandbox the builder, off until you turn it on; macOS and Linux).
- A session at work that has written nothing for 5 minutes, or whose command has been running that long, says so on its row, on its card and above its chat. After 30 minutes you are told, once a turn; nothing is stopped. Settings › Notifications sets the minutes, Settings › Features turns it off ("Show quiet sessions").
- The pull requests of a session, on its row and its card, with their state on GitHub: Claude Code's are found by themselves, others are linked from the session's menu. “Next step”, a new grouping of the Session Overview and of the projects' sessions, tells what needs you, what works, what is in review and what is done (Settings › Features › Show the pull requests of a session).
- A session can be set aside until later, from its menu: it leaves the lists for a group at their end, and comes back at the date you pick with a notification, or sooner when it asks you something. Stopping it too is up to you. Settings › Features turns it off.

### Changed

- The sessions of the agents, and the stages of the software factory, run at a low priority, with every test and build they start: the other apps and Axiboard itself come first when the computer is busy. They still use every core that nobody else wants. A terminal of yours and the tasks keep their priority; a session that was already running gets it when Axiboard starts again, for what it runs from then on.
- Software factory: a conflict with the base branch, checks that fail once it came in, and checks that fail on GitHub go back to the builder, twice at most for a job, before they come to you.
- Software factory: a change whose builder or approver says that an acceptance criterion is not met goes back to the builder.
- Software factory: a stage that hits a rate limit or a fault of the provider is tried up to three times, an answer in the wrong shape twice, and a read of git or GitHub that the network fails is asked again. When one reviewer fails, only that one is asked again.
- Software factory: the pause after 3 failed jobs ends by itself after an hour, with one job at a time; two that end well end it, and one that fails doubles the wait. A pause you make stays until you end it.
- Software factory: the approver takes each acceptance criterion as not met until it finds the evidence.
- Worktrees, "Remove merged" also lists the branches merged with a squash or a rebase, and those whose pull request GitHub merged, and says how each is known. It checks each again right before removing it, and keeps one that got new commits meanwhile.

### Fixed

- Axiboard no longer closes on its own (out of memory) when a phone or Axiboard Remote opens or follows a very long session. The device was sent all it had missed in one answer, hundreds of megabytes at times, and asked again after each failure. An answer to a device now holds 4 MB of a conversation at most, so that a slow link (a tunnel) keeps up with it, and one to the Chat on the computer 8 MB: past that comes the latest part, with the rest under the earlier messages. An answer that cannot be sent is an error of that request and no longer ends the connection.
- Software factory: the pause of a provider whose quota is used up is kept when the app restarts, and ends when the provider said, also when it named a date.
- Mobile app access: a phone or Axiboard Remote on a slow link (a tunnel) no longer reconnects every few seconds, with the computer busy answering it each time. The computer ends a connection that is far behind only when the device has read nothing for 30 seconds (or past 64 MiB waiting), and Axiboard Mobile and Axiboard Remote wait longer before each try when a connection keeps dropping soon after it opens.
- Mobile app access: a connected phone or Axiboard Remote no longer keeps the computer busy while sessions work. Each device asked for the lists of sessions after every change, up to once a second, and for each of them the computer checked the folders of every session again, which could report one more change. The computer now checks them once every 30 seconds at most (what a session writes is still seen at once), and the phone app and Axiboard Remote read the lists every 10 seconds at most while sessions work. The open chat, the marks of the sessions and a session that just started do not wait.
- Software factory: a damaged entry among the pauses of the providers, the decisions kept or the merges watched is left out; it kept the good ones from being used.
- Activity: sessions on Claude Opus 5.6 and Claude Sonnet 5.6 show what they cost, for what they do from this version on.

## [1.24.6] - 2026-12-22

### Added

- Mercurial repositories: a project that has one gets a Mercurial tab that works as the Git tab does (history, changes, commit, bookmarks, shelves, merge, rebase, push and pull), and a project with no Git repository no longer shows the Git tab. It needs `hg` on the computer.
- Axiboard Mobile and Axiboard Remote: a project with a Mercurial repository has a Mercurial tab that mirrors the Git tab (History and its actions, the changes and their commit, Worktrees), and a project with no Git repository no longer shows the Git tab.
- Mercurial: the Worktrees view lists a repository's shares (`hg share`) and makes, removes and moves them, each on a bookmark of its own, and a new session starts in one as in a Git worktree. A share with uncommitted or shelved changes is kept unless you discard them. Mercurial has no locks, prune, repair or remote branches, so they are not offered.
- Alerts carry what the agent said: the start of its last message when a turn ends, and the text of its question or permission request, with recognized secrets masked. Settings › Notifications turns it off for this computer and, separately, for paired phones (both on by default). An alert waits a few seconds for the text of a question, so that you are alerted once.
- Activity names each Claude Code subagent by its type, with its task (secrets masked) and model in the tooltip, and can show only the actions of the main agent or of one type of subagent. On Axiboard Mobile and Axiboard Remote too, with the types and the filter.
- Software factory: a job that deletes a test file, or renames it out of the tests, goes to a person (folder setting "Ask me when tests are removed", on by default).
- Each open session shows how many tokens its context holds: on its row in the sidebar, on its Session Overview card and above its chat, and on Axiboard Mobile and Axiboard Remote. Where the CLI says how big the window is (Codex), a bar shows how full it is and warns near the end.
- Settings has a Features tab, on the phone too, with a switch for each new feature. The first is "Show context usage" (on by default).
- The Chat shows a question that the agent asks you (Claude Code, OpenCode) as a card with its options and, then, your answer. While it waits, "Answer in terminal" opens the session's terminal. Axiboard Mobile and Axiboard Remote show it too. Settings › Features turns it off ("Show agent questions as cards").
- An open pull request or merge request says which other open ones change the same files, with the shared files and a link to each. Settings › Features turns it off ("Show overlapping pull requests").
- Files and images can go with a message of the desktop Chat: choose them with +, paste them or drop them on the box. Settings › Features turns it off ("Attachments").
- Typing / at the start of the desktop Chat box lists the commands of the session's CLI, as on the phone: the arrows and Tab or Enter, or a click, put one in the box. Settings › Features turns it off ("Command suggestions").
- Activity shows how much each tool gave back, in characters: an Output column in Tools most used, the Largest outputs, and a signal for the review of the harness. Only the size is kept, never the text. A project's Settings can turn it off ("Tool output size"). The transcripts that are still there are read again once.
- Project memory updates: a switch in a project's settings, under Activity (off by default), adds to its Activity tab a button that starts a session to update and tidy `memory.md`, and one to restore the copy made before.
- "Continue in…" on a session: carry on its work in a new session of the same CLI or another, which starts with a short prompt and may read the conversation of the old one.
- When a Claude or Codex limit is reached, the status bar offers to continue the session in another CLI (Settings › Features, "Offer another CLI").
- A scheduled task can start only when something changed since the last time: new commits, failed checks, updated pull or merge requests, or the output of a command. The check runs on the computer and uses no quota (Settings › Features › Schedules, "Conditions").
- The notification center lists the questions your agents still wait on, from every project, with Answer and Dismiss (Settings › Features › Notifications, "Open questions").
- Code blocks in the Chat on the computer show their language, have a Copy button and are coloured as in the editors (Settings › Features › Chat, "Syntax highlighting").
- Commands says how often each of your own skills and commands was used in Claude Code, can list only those not used, and opens their files (Settings › Features › Sessions, "Show skill usage").
- A new scheduled task can start from a ready-made template, under Start from: Morning triage, Review pull requests or Look into failed checks (Settings › Features › Schedules, "Templates").
- Worktree settings can run the post-create command in worktrees that agents create with `start_session` (Claude and Codex, macOS and Linux). Off by default.
- A warning when a project's `local.sh`, `.mcp.json`, agent hooks or OpenCode plugins change, with the differences and without secret values (Settings › Features › Projects).

### Changed

- The project brief asks agents to search `memory.md` before relying on an earlier decision, to date each entry with its source, and to mark a decision that changed as superseded.
- The code graph section of the project brief says how to search (by exact name, or by topic within one subfolder), that no callers is not proof, to check index coverage a few files at a time, and to run `detect_changes` after changing a signature.
- "Hold dangerous commands in Claude sessions started by sessions" also checks the commands of Claude Code's PowerShell tool, with built-in rules for PowerShell's own deletions, process and elevation commands. A rule list of your own applies to both shells, in any case of letters in PowerShell.
- Software factory: the reviewers' diff starts with the list of every changed file and leaves out the content of files that may hold secrets and, by default, of lock files (folder setting "Leave lock files out of the review diff").

### Fixed

- Type and quality-gate fixes. 1.24.2 and 1.24.3 were not published: the last published release before this one is 1.19.0, so it also brings what 1.20.0 to 1.24.2 list below.
- On Windows the command guard's hook is a PowerShell command, so that it does not depend on Git Bash being installed, and its settings are given to Claude Code as a file, so that cmd.exe and Windows PowerShell cannot change them on the way.
- Software factory: the reviewers are told when the diff they read was cut, and which files changed.
- For a session shown as a Chat, Insert in Commands writes into the Chat box, not into the terminal hidden behind it.
- The desktop Chat does not send while the CLI shows a question in place of its prompt, such as Codex's "Update now": Enter accepted it.
- Inserting a command into a message that starts with a path keeps the path, on the computer and on the phone.
- The desktop Chat stays on the newest message when an image loads or a bar shows above its box: it stopped following, or covered the last lines.
- A content block of a type that Axiboard does not know yet, from a newer Claude Code or Codex, is no longer read as text: it does not change whether a call failed or was stopped, or a Codex conversation, and the alert at the end of a turn still shows the answer.
- Software factory: a reviewer gives the line of a problem as the file has it. At times it gave the line of the patch it had read.
- HTML-like tags inside code in the Chat showed as `&lt;tag&gt;` instead of the characters written.
- The Chat, on the computer and on the phone, left out what looks like a tag inside code: `load<T>()` showed as `load()`, and an HTML or JSX example lost its elements.

### Security

- Software factory: a change to a file whose name says that it may hold a secret (`.env`, `.envrc`, keys, keystores, certificates, credentials) always goes to a person, and its content is not put in the reviewers' diff.
- In PowerShell, a typographic apostrophe in a session's first prompt or options could end the quoted text and run the rest as a command.

## [1.24.2] - 2026-12-22

### Added

- Six more installers come with the app: [promptfoo](https://github.com/promptfoo/promptfoo), which tests prompts and agents; [Open Code Review](https://github.com/alibaba/open-code-review), a code review that your own agent does; [Arbor](https://github.com/RUC-NLPIR/Arbor), an experiment loop for anything you can measure; [rtk](https://github.com/rtk-ai/rtk), which shortens the output of shell commands; [Open Science](https://github.com/aipoch/open-science), a workbench for scientific research; and [Hindsight](https://github.com/hindsightai/hindsight), a long-term memory for coding agents.

### Fixed

- Type and quality-gate fixes. The last published release before this one is 1.19.0, so it also brings what 1.20.0 to 1.24.1 list below.

## [1.24.1] - 2026-12-22

### Added

- One more installer comes with the app: [last30days](https://github.com/mvanhorn/last30days-skill), which researches what people said about a topic in the last 30 days.

### Security

- Axiboard Mobile takes `plist` 5.2.2, which the Expo build tools read through `xcode`: the versions before 5.0.1 recurse without a limit in their binary parser (GHSA-rwwr-mcmf-whxp).

## [1.24.0] - 2026-12-22

### Added

- Two more installers come with the app: [Archify](https://github.com/tt-a1i/archify), which draws interactive diagrams of an idea or a codebase, and [Claude-BugHunter](https://github.com/elementalsouls/Claude-BugHunter), skills for bug bounty and authorized security tests.

## [1.23.0] - 2026-12-21

### Added

- The command palette has the commands of the Files tab's editor (a new file or folder, Format document, Go to line, Go to symbol, the preview), of Git (its views, Commit, Pull, Push, Fetch, Create branch, Switch branch, Stash, New worktree, through the Git tab's own dialogs) and of Settings (its pages, the theme, the zoom of the window, Compact the database).
- **Start a session…** in the palette asks the CLI, among the ones that are on, then the model, and starts the session in the project you are in. A command with choices lists them in the same box; one choice alone is taken at once.
- In the palette, `@` lists the symbols of the file open in the Files tab, and `?` what each prefix does.

## [1.22.0] - 2026-12-21

### Added

- **The command palette**: `Cmd+Shift+P` (`Ctrl+Shift+P` on Windows and Linux) runs any command of Settings › Shortcuts by its name, among the ones that can run where you are, with their keys beside them and the last ones used first. Without the `>` in front it finds a file of the project, as Go to File does.
- The palette also has the Files tab's searches (in the files, the ignored ones too, Replace, Go to file), Check for updates, and, once something is typed, the tabs of the project on screen, the projects and the open sessions to go to by name. A button in the sidebar's strip opens it too.
- A new untitled file can be opened from the command palette too.

### Changed

- **Improve prompt** is now `Cmd+Shift+B` (`Ctrl+Shift+B`), as `Cmd+Shift+P` opens the command palette, as in VS Code. Keys you set yourself stay; in a session the palette offers Improve prompt first.

## [1.21.1] - 2026-12-21

### Changed

- **Go to File** has a button too, beside Search in the header of a project's Files tab.
- 1.21.0 has no published release: what it brings comes with this one.

## [1.21.0] - 2026-12-21

### Added

- A project has an **Activity** tab: what its agents did, read from the transcripts of Claude Code, Codex and OpenCode, the past ones and the subagents' too. Every tool call with its target, how it ended and how long it took; the tools used most, the commands that come back, a search, and the timeline of each session, with the way to where each action happened in the conversation. Axiboard keeps no answer of a tool, and masks the secrets it recognises in commands.
- Tokens and cost for each session, model and week, at the prices of the API: a measure to compare with, not what a plan costs.
- **Review the sessions**, in the Activity tab, starts a session that reads what the past ones did and proposes, as todos of the project, the scripts, skills and lines of `CLAUDE.md` that would make the next ones work better; **Schedule...** makes it a scheduled task, such as every Monday. The tab also counts signals by itself, with no model, and shows the actions of each one.
- **Download the history**, in a project's Settings, writes a Markdown file with the parts and the days you choose: a PRD put together from the brief, the plan, the factory's specs and the todos, a summary, the signals, the reviews, and the sessions with their first prompt, files, commands and timeline.
- Each part can be turned off in a project's Settings; turning the index off deletes what is kept of the project.
- Sessions have three more tools: `search_actions`, `read_activity` and `read_action`.
- Axiboard Mobile and Axiboard Remote have the Activity tab and its switches, with this version on the computer.
- Settings › Application has a **Database** section: how much Axiboard's database takes on the disk, how much of it is empty and what fills the rest, with **Compact now** to give the empty part back. The file only grew until now. Axiboard also compacts it when it quits, if a fifth of it and at least 50 MB are empty, and merges the search index once a week.
- A project's Settings have a **Data** group: about how much of the database is of the project, and **Delete old data…**, which deletes its activity, the factory's jobs that are over and the archive of its plan from before a day you choose, after saying how much there is of each. What was deleted is not read again from the transcripts. **Download the history…** is in the Activity tab too.
- Axiboard Mobile and Axiboard Remote have the Database section and the Data group too, with this version on the computer.
- GH Actions, in a project's Git tab, has a Pending jobs page (under Management): every job of the repository that has not started, with how long it has waited and why (runners busy or offline, no runner with its labels, waiting for approval, a concurrency group, GitHub's own queue), as the Axirunners dashboard shows it but read through the GitHub CLI with your own login, with no GitHub App and no exporter. The Columns button chooses which columns the table shows, and the choice is kept.
- **Go to File** in a project's Files tab: `Cmd+P` (`Ctrl+P` on Windows and Linux) finds a file by a part of its name or path, in all the project's folders, and opens it. The files Git ignores, such as `.env`, are among them.
- The search of a project's Files tab has **Include ignored files**: it looks in the files Git ignores too, such as `.env`, which it left out without saying so. `node_modules` and the build folders stay out.

### Changed

- The Mac apps, Axiboard and Axiboard Remote, are signed with an Apple Developer ID and notarized by Apple, the dmg and the app in it: a download opens without a question, with no right-click › Open and no `xattr`, even offline. The identity of the app is now its team, so macOS takes each version as the same app: the updates go by themselves, and the Keychain and the app's permissions are asked once, not at each version. A Mac on Axiboard 1.20.1, the first published version that accepts a Developer ID update, updates to this one by itself. A Mac on 1.20.0 (only builds made by hand exist) or on 1.19.0 or older, signed with the certificate of Axiboard's own, installs this version by hand once: its updater refuses it, says "update failed. The download is not signed as this app is: it was not installed." and stays as it was. Download the dmg from the release page (the **Download page** button) and drag the app over the old one in Applications; the system asks once more for the Keychain password and the app's permissions. From then on updates install by themselves. A build made on the computer is signed with the Developer ID when it has the certificate, and ad hoc when it has none.
- The release workflow signs and notarizes with five secrets of the `macos-signing` environment (`APPLE_DEVELOPER_ID_P12_BASE64`, `APPLE_DEVELOPER_ID_P12_PASSWORD`, `APPLE_API_KEY_P8_BASE64`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER_ID`), which replace `MACOS_CERTIFICATE_BASE64` and `MACOS_CERTIFICATE_PASSWORD`. A tag without them stops before the gates, and the Mac files are checked (signature, notarization, ticket, team) before the draft release is made. `docs/guide.md` (Code signing) has the details.
- On a Mac, a build made on the computer and installed by hand no longer asks for the login password after every update: it keeps its secrets (the tunnel tokens, the OpenRouter key and, in Axiboard Remote, the keys of the paired computers) with a key of its own in the login keychain, made and read by Apple's own `security` tool. The builds of a release keep using the system keychain. A secret saved by an earlier version is read as it was and sealed again in the build's way, and one that cannot be read is left untouched and said so. Windows and Linux are as before. `docs/guide.md` tells what each way protects from.
- The tunnels no longer freeze the app at start while the system keychain asks: a tunnel starts when its token has been read.

### Fixed

- Removing a project deletes what the database holds of it: the activity of its agents, the reviews, and the jobs of its software factory with their files. They stayed for good. A project whose factory has jobs that are not over is not removed, and says which. Only the sessions of a project are read into the activity.
- Node Knowledge: a search in the code that finds nothing says that the graph leaves out the files Git ignores, and opens the same search over them in the Files tab.
- A Claude session is no longer said to have finished while it still works: Claude Code 2.1.348 marks its title idle in the middle of a turn, and Axiboard now waits for the end its progress report gives, so the real end of the turn is announced.
- On a new install, a project made before any Claude session shows in the list, and so do projects whose folders have no session yet, as soon as the first index of the sessions is done.
- Axiboard Mobile: a drag on the terminal scrolls a program that fills the screen (Claude Code in full screen, OpenCode, vim) back to the start of its history. It moved only the part of the screen that does not fit on the phone.

## [1.20.1] - 2026-12-21

### Security

- DOMPurify, which cleans the HTML of the markdown the app shows (pull requests, issues, chats, notes), is at 3.5.2: 3.5.1 has a known flaw (CVE-2026-155438) with an option Axiboard does not use.

## [1.20.0] - 2026-12-20

### Added

- The Factory tab of Axiboard Mobile and Axiboard Remote does what the one on the computer does, with the same words and the same confirmations: it turns the factory on, gives and takes back the consents, changes the level of autonomy and the settings (folders, limits, hours, models, budgets, Codex, OpenCode and the OpenRouter key), chooses the work to build, marks work, trusts a bot, and follows a job with its files and its live log. It needs this version on the computer too; with an older Axiboard there it shows the shorter tab and says to update Axiboard on the computer.
- Each pull request the factory merges by itself at L3 sends a notice of its own, to the computer and to the paired phones: it merged alone into the base branch, the pull request's number, that nobody read it before, whether a test changed with it, and the `git revert -m 1` line that undoes it.
- Turning L3 on for a project, from the computer or from a phone, sends a notice that says so and where to lower it.

### Changed

- On a Mac, this version takes as its next one also a version signed with an Apple Developer ID, which the next ones will be: from this version the update goes by itself, from an older one it has to be installed by hand once.
- Merging alone (L3 With merge) is open from the first day, for a project and for a single run, on the computer and on a phone: the wait for ten merged jobs, with its lock and its hint, is gone. The other rules stay: the project's name typed, a base branch that requires pull requests (checked when the merge starts and again right before it), the checks run twice, the approver, the mandatory escalations, the protected paths, the daily cap, and never Axiboard's own repository.
- Going to L3, and the consent *Allow merging alone*, explain **The risks** in plain words: nobody reads a change before it is merged, the reviewers are agents that can miss the same mistake, the checks are only as good as the project's tests, other jobs build on what was merged, a merge that deploys goes live, and a merge is undone with `git revert`.
- Marking work at the level that merges alone is no longer refused from a phone: it works as it does on the computer. The factory keeps its own rules whoever asks: the project's name typed, a protected base branch, and never Axiboard's own repository.
- A merge that is held back, or fails, says in its notice why and what to do: merge it yourself, or open the job and send it back. A refusal of git or GitHub is told the same way, with no path of the computer, and a job that cannot merge alone (no GitHub remote, a base branch that does not require pull requests) says why in the notice of its ready pull request.
- The notice of a merge made alone and the one of turning L3 on reach you even when you turned off notifications from agents.

### Fixed

- Jobs that merge into the same base branch of the same folder now merge one at a time, each on top of the one before: two could pass their checks together and merge without a check on the two changes together.
- A job that was stopped (Stop all) no longer stays marked Active on the Factory tab, on the computer or on a phone, after its process has ended.
- On Android, the dialogs and sheets with a text field (the Factory's words boxes and consents, the commit message, the prompts that ask for a name or a line) stay above the keyboard instead of under it, with their field and buttons in sight, also with the phone held sideways, where the keyboard no longer takes the field over.
- On the Factory tab of Axiboard Mobile and Axiboard Remote, Pause, Resume, Stop all and the other buttons answer as soon as the computer did. When the connection went quiet they stayed dimmed for about a minute, until the state they had changed was read again, and said nothing.
- On Android, with the phone held sideways, a dialog with a text field (the prompt that asks for a line, the Factory's words box, the project name typed to agree) no longer asks for the keyboard again each time you hide it, and its Cancel and OK buttons close it: the field is no longer mounted again when the dialog packs itself for the keyboard.
- On Android, a tap on a dialog's button (Cancel, Add, Commit) with the keyboard up reaches the button at once: on a project's tabs, in Settings and in the Git views, the first tap no longer only hides the keyboard.
- On a phone with a short screen, the dialogs that ask you to type the project's name (work without branch protection, L3) show the name and the button first when the keyboard is up, so the button is not left out of sight under the name being typed, and the dialog shows its top again when it packs instead of staying scrolled to the text.
- On the Factory tab of Axiboard Mobile and Axiboard Remote, the words you were writing to a job (an answer, feedback, a reason to reject) or in Ask the factory are no longer lost when the connection to the computer drops and comes back: the box is open again with your words in it.
- On Android, opening Axiboard Mobile again right after leaving it with Back no longer ends in a crash at the first tap that opens a screen (a project, a session): the new screen no longer loses its navigation to the old one being taken away.

## [1.19.0] - 2026-12-20

### Added

- Axiboard Mobile and Axiboard Remote have GH Issues in a project's Git tab: the issues of a repository on GitHub by state (Open, Closed, All), an issue's page with its description, comments and events, and Comment, Close (as completed or as not planned) and Reopen, as far as your account may. It needs this version on the computer too.

### Changed

- A project has one **Git** tab again, in place of GitHub and GitLab. The repositories are on top, and under them the views of the one you pick: History and Worktrees, then GH Pull Requests, GH Issues and GH Actions for a repository on GitHub, or GLab Merge Requests, GLab Issues and GLab Pipelines for one on GitLab. A repository on both has both groups; one on neither has only History and Worktrees, with a line that says why and how a GitLab server of your own is made known. Picking a repository on the other service opens the view in the same place there. A window of the GitLab tab that was open opens on Git.
- The Git tab of Axiboard Mobile and Axiboard Remote is laid out the same: the repositories on top, and the same views with the same names in a bar that scrolls. With an older Axiboard on the computer it shows the views that one offers.

### Fixed

- A GitLab server `glab` holds a login for but cannot reach is said to be unreachable, instead of asking you to sign in again.
- On the phone, a merge request's event is its first line, a pipeline whose jobs wait says that jobs are waiting and not running, and the line that says a change was done goes away by itself after a few seconds.
- The GitLab pipelines are no longer read again and again while another view is on screen.

## [1.18.2] - 2026-12-19

### Changed

- Nothing changes in the apps: the code and the tests are tidied where the release's checks asked for it (the GitHub and GitLab views share more of their code). 1.18.0 and 1.18.1 have no published release; this one carries their changes.

## [1.18.1] - 2026-12-19

### Added

- A scheduled task can run once, at a date and time: pick **Once** in the task's dialog and the date and time. It starts one session at that minute and stays in the list as done (move its date to arm it again); with **Catch up on missed runs** on, which a new one-time task starts with, it starts at the next launch if Axiboard was closed then. Sessions can make one with the new `schedule_task` tool, for work the user wants done later: it is checked as `start_session` is, takes the folder's own settings when it runs, shows in the user's scheduled tasks, and is turned off with **Let sessions start other sessions**. Axiboard Mobile and Axiboard Remote show a one-time task with its date.
- Scheduled tasks have a calendar: **Calendar…**, in the menu of a project's Schedules button and of a folder's clock, shows a month with what is planned on each day (a one-time task on its date, a repeating one on each day it will run, and the ones that run every few minutes or every hour as one entry a day), and under it the runs of the chosen day. A one-time task that ran stays on its day as done, and one whose time went by with no run as missed. A run opens its task's dialog.

### Fixed

- In the software factory, correcting the check command (or the base branch) of a folder in the settings makes the next Retry read the folder again, instead of repeating "No check command" for up to 10 minutes.
- A repository whose `origin` is on GitHub no longer works in local mode, with no pull request, when `gh repo set-default` names another remote: the factory resolves `origin` itself.
- Factory, "While you were away": a job no longer stays under Needs you once it has moved on or was rejected.
- Factory, "Run one item": the Folder select no longer sticks out past the dialog's padding.
- GitLab tab: Read again, in the empty states, is a button with room for its words and no longer wraps in an icon-sized box. The same room above the button is now there in every empty state that has one (Pull Requests, Issues, Actions, Git changes), as it already was in the Worktrees list.
- The project header no longer shrinks the project's name to one letter on a narrow window: the buttons move to a line of their own, and the name is its title when it is cut short (the project page and its own window).
- Node Knowledge overview: the Refresh button of a folder card is no longer clipped at the card's edge.
- Settings, About & licenses: the bundled GitLab CLI's licence is listed beside the GitHub CLI's.

### Security

- A GitLab job log (saved as text, or shown in the Pipelines view) or a `gh pr create` answer with a very long run of unfinished section marks or `https://` no longer freezes the app for minutes: the patterns that read them are bounded.

## [1.18.0] - 2026-12-19

### Added

- A software factory in each project's **Factory** tab: plan items, todos and labeled GitHub issues go through intake, spec, build, checks, review and approval to a pull request (or its merge) with nobody at the keyboard, on the project's Claude account. Choose work with a picker, a mark on plan and todo rows, **Build with the factory** in a Start menu (also on an issue of the GitHub tab's Issues view), or the autopilot. Four levels of autonomy per project (Manual, Assisted, To the pull request, With merge), each change confirmed in a dialog that says what it changes; merging alone needs a typed consent, a protected base branch and 10 merged jobs, and is off for Axiboard's own repository. A Needs you inbox, a board and a Gantt view of the stages, a report of what happened while you were away, and Ask the factory. Jobs run side by side (3 by default) while the quota, the daily cap and the load and memory of the computer allow it; the project pauses itself after three failed jobs in a row. The base branch and the check command of each folder are found in its repository, and a folder may give each job a code graph of its worktree. Stepping the level down, from the dialog or from the settings, takes the merge from the jobs that were to merge, and the code graph a run reads is served by a small server of the app that is bound to the graph of the job's own folder (or worktree), with a token that dies when the run ends, so no run can reach another project's graph. Also on the phone and in Axiboard Remote. [How it works](docs/software-factory.md).
- In the software factory, a Codex run, which reports tokens and no dollars, shows as "not measured" (with its tokens) in the job's runs, its total and its card, on the computer and on the phone, instead of $0, and the budgets setting says that Codex has no dollar cap per run.
- In the software factory, a Claude Code run that stops on a usage limit, a missing login or an overloaded service no longer fails the job and feeds the breaker: Claude Code is paused (until the reset time when the CLI says it) and its jobs start again by themselves; a rate limit or an overloaded service is tried once more.
- In the software factory, the judges of a job that comes from a GitHub issue get no code graph (they read the files), because an issue is written by anyone and can end in a public pull request; the judges of plan and todo items, and every builder, have the graph tools (names, paths, source text and read-only queries) of their own job's graph, and no other.
- The software factory can run a stage on **Codex** (macOS only; Codex 0.177 or newer) or on **OpenCode** with a model of **OpenRouter** (judges only; its key is kept encrypted by the app), besides Claude Code, for each stage and with a consent for each project that says where its code goes. A provider whose quota is used up, or that needs a new login, is paused and its jobs wait; the others go on. OpenCode is experimental and off until a project ticks **Offer OpenCode (experimental)**: while it is off the app starts no `opencode`, asks OpenRouter for nothing and shows nothing of it but that box. An OpenCode judge runs with rules and folders of its own that the user's own OpenCode settings cannot widen, and the Codex builder cannot read the logins of other tools in the home folder, nor the app's own data folder (database, settings, remote access, tunnels) but for its `factory/` folder. Taking a consent back stops the stages that run on that provider.
- A project has a GitLab tab, beside the GitHub one, through the GitLab CLI: merge requests (list, filters, discussions, changes, approvals, merge, rebase, create, Start a session), issues (list, filters, notes, every change, new issue from templates, Start a session) and pipelines (list, stages and jobs, live job log, retry, cancel, run with variables, downloads, the CI file with its lint, schedules, runners, environments). It works on gitlab.com and on self-managed servers, with groups of any depth. Every app carries the GitLab CLI (`glab`); a `glab` installed on the computer comes first, and it reads the same login.
- Axiboard Mobile and Axiboard Remote have a GitLab view in a project's Git tab, for a repository on GitLab (it shows only then): the merge requests (their discussions, changed files and pipelines, with comment, reply, resolve, approve, merge and close), the issues (with comment, close and reopen) and the pipelines (their jobs and a job's log, which follows along while it runs, with retry and cancel). It reads GitLab through the computer's glab, as the desktop's GitLab tab does, and a computer that has it needs no other change: a paired phone may call the GitLab channels (the downloads stay on the computer).
- A project's GitHub tab has an Issues view that works as GitHub's Issues tab: the list with GitHub's own search (`is:open label:bug`), the Author, Labels, Milestones, Assignees and Sort filters and the open and closed counts; an issue's page with its description, timeline, comments, reactions and sidebar; and New issue, with the repository's templates. You can create issues, edit the title and the text, comment, close (as completed or as not planned) and reopen, change labels, assignees and milestone, lock, pin and delete, as far as your account may. A Start button on each issue, as on a todo, starts a session on it, and the issue shows how many sessions started on it.
- The Pull Requests view of the GitHub tab has a New pull request button, as GitHub's own: choose the branch to merge and the one to merge into (the repository's branches are offered as you type, and the base starts as its default), write a title and a description, and create it as a draft if you want. The list is read again and says which pull request it made.
- Axiboard Remote and tablets show the Sessions tab as the desktop's Session Overview: every open session is a card with its live terminal, under the same search, filters, sort and groups as the list, and a project's Sessions tab has the same cards. Maximize gives one terminal the whole page; closed sessions are light cards with Resume. Phones keep the list.

### Changed

- The project's Git tab is now called GitHub.

### Fixed

- Opening a file in its default application no longer ends in the popup "Error invoking remote method 'open-file-externally': reply was never sent" on Linux: when the system does not say within 10 seconds whether it opened the file (`xdg-open` that does not exit), the file is taken as opened, and the log names the file.
- Every running session is in the Sessions tab, the grid and the Session Overview, not only the ones opened from the Projects tab: after a restart the sessions that kept running (and the ones a squad or a schedule starts) get their terminal back at once, hidden, with the screen they had. A session that ended meanwhile is not started again.
- On Linux and Windows, Ctrl+Shift+C in a terminal copies the selection instead of sending an interrupt to the program, and Ctrl+Shift+V pastes. On every system, right-click in a terminal opens Copy, Paste and Select All; in a program that uses the mouse, Shift+right-click does.
- A new session that could not start is started again with the options it was launched with (its project, model, permissions, the session it forks and its plan item), also when it ended before it wrote anything, instead of the folder's defaults.
- "Resume with config…" opens with the options the session was launched with. A session that ended before it wrote anything resumes with its whole launch (its first prompt, the session it forks, its worktree) in any window, also after it was moved to a session window, after the app restarts, and when it ends just as its window closes.
- The messages of a session whose command line tool ended at once can be opened again: the view no longer says that it could not be drawn.
- A terminal or a session that a project window or a session window asked for, and that could not start, is shown there as failed at once, with its reason, instead of staying as running or making the session window wait 20 seconds.
- In a checkout with too many new files to list them one by one, Discard and Discard All no longer fail as a whole: the changes are discarded, and the new folders that cannot be listed are left as they are, as the question says. On the phone too.
- A question or a plan that Claude Code waits for you to approve is shown as waiting for you also when its terminal gets no status records (the built-in terminal engine, or herdr-core answering late), from Claude Code's own list of its running sessions.

## [1.17.2] - 2026-12-18

### Changed

- The packages the app is built with are newer: the Mac app is signed with `@electron/osx-sign` 2 (its signature is the same as before), and CodeMirror's YAML packages and the build tools have their latest patch versions.

## [1.17.1] - 2026-12-17

### Fixed

- A Claude Code session (2.1.352 and later) is no longer shown as working for ever after its turn ended, which also kept the messages of other sessions from reaching it. A question or a permission it waits for is shown at once, and an answer that only mentions a permission is no longer taken for one.
- A file on a drive that does not answer is no longer said to be gone, nor offered for removal, on the phone too. A file you open from the system or drop on the sidebar gets 30 seconds, and you are told when it cannot be opened.

## [1.17.0] - 2026-12-17

### Added

- Sessions can look at Axiboard itself, through two new tools. `read_axiboard` tells what you have in front, how each project is, which sessions wait for you, the unread notifications, memory and CPU, how much of your plans is used, the CLIs and the scheduled tasks; `search_sessions` finds past sessions by the words in their titles and messages.
- Settings › Agents: What sessions can read of other sessions. By default a session reads only what was said in its squad, as before; you can let it read its project, or every project.
- The tools sessions had tell more: `list_sessions` when each session was last active, its track, and whether it is unread, starred or archived, 50 at a time; `list_projects` and `list_sessions` the archived ones when asked; `read_session` goes further back; `read_plan` gives the index of every project at once.

### Changed

- A file that changed on disk since you opened it is no longer overwritten when you save: the viewer asks first (Reload, Keep Mine, Compare), and an autosave never writes over newer text. This holds for the project's CLAUDE.md and AGENTS.md too.
- A text file that is not UTF-8 is no longer saved from the viewer, which turned its accented letters into other characters.
- Remote access limits what a connection may cost before it has signed in: its size, how long it waits, and how many wait at once.
- Installers: Run and Run in background ask in a dialog, which says what is about to happen and what to expect. For the background, that is within how many minutes a notification tells how it went, from the time limit in Settings › Installers.

### Fixed

- A session that works in a worktree made by `start_session` starts others with the settings of the folder that worktree came from, as it started itself. It gave them the global settings, which could allow more than that folder does.
- Remote access: a malformed request from a computer on the network no longer raises an error in the app, a server that ran out of file handles for a moment can be turned off and on again, and a phone that stops reading no longer slows the app. A port that is busy is tried again until it is free, and a tunnel program that cannot start says why and is started again.
- An error that nobody caught no longer shows a raw error box or stops the start: it is written to the app's log. A window whose page crashes loads again by itself (three times in five minutes, then it asks), and one that stops answering offers Wait or Reload.
- A view that fails to draw shows a short message with a Draw it again button instead of leaving the window blank, and a part of the app that fails to start no longer takes the ones after it with it.
- A database that is damaged, locked or read-only stops the start with a message that names the file and says what to do; nothing is deleted. A migration that fails leaves the file as it was, and a second launch no longer opens the database under the running app.
- Quitting: one step that fails no longer skips the others, and a window that does not answer no longer holds the quit or an update for ever. An update whose restart was stopped by unsaved text can be installed again.
- A schedule that comes due while the main window is closed or still loading runs once when the window has loaded, instead of being skipped without a word.
- herdr-core: after a lost connection that could not be made again, terminals and sessions open again without restarting Axiboard; a herdr-core that stops answering no longer holds the start or an opening for ever; a program whose start was cut by a lost connection is found again instead of running on with no terminal.
- Terminals: output no longer piles up in a minimized or covered window, which froze it when it came back; what a session printed just before it got its real id is no longer lost; typing into or resizing a terminal whose program has just ended no longer raises an error.
- Long conversations no longer freeze the windows: a transcript is read in pieces, apart from the windows, when you open it, load earlier messages or hover its session.
- The session list: an indexing that hangs is ended instead of holding the list until a restart, and one folder that cannot be indexed no longer stops the others.
- The Git tab no longer spins for ever when git does not answer, and works in a folder with a huge list of untracked files. History keeps its settings when git fails, and no longer reads a huge or binary file whole into the diff.
- The Files tab: copying, moving and deleting a big folder no longer freezes the app, and a copy that fails half way removes only what it made. Replace in files writes each file whole, stops cleanly when it runs out of time, and says how much it changed.
- The viewer follows a file that git or another editor replaces, or that is deleted and comes back. A save that fails says so and keeps your text. The JSON reader shows a long list 500 items at a time.
- Files saved from the viewer, CLAUDE.md and AGENTS.md are written whole, also through a link, so a crash or a full disk cannot leave them cut.
- The text typed in a session's Chat is kept when you switch view or session.
- A divider of the split view that disappears while you drag it no longer leaves every pane unclickable.
- A web page or the Lens whose process crashes says so, with a way to load it again.
- Language servers: one that dies while you type no longer raises an error in the app, and files of one language opened together share one server.
- Node Knowledge: a codebase-memory-mcp that has stopped answering is ended and started again, and Restart always does it; one that is only busy is left alone.
- The prompt improver and the Installers tab end the whole run when it times out or is cancelled, so a session is no longer stuck as being improved. The Task Manager's Stop works, and says what it could not do, when the list of processes cannot be read.
- macOS: a locked Keychain no longer freezes the app.
- Windows: looking for the WSL shells never stops the app, and a saved WSL shell works before the list is ready and when wsl.exe fails. When its distribution is gone, a terminal says so instead of opening another shell.
- Memory: task logs, editors of History and Compare, and the file tabs of closed sessions are let go when they are no longer shown.
- A repository that fails or does not answer no longer empties the whole Git tab: it says why, with Try again, and the others are shown within 15 seconds, on the phone too. A large repository that always needs longer says so once, and is waited for from then on.
- The History says when a repository could not be read, with Try again, and choosing another repository no longer leaves the former one's commits and menus on screen.
- The Git tab no longer adds a whole folder to .gitignore from a row that looked like a file: with too many untracked files to list, it says that each new folder is one entry, and asks before ignoring one, on the computer and on the phone. Such a row no longer opens with an error, and offers only what works on a folder.
- The opened and pinned files of the Files tab and the unsaved drafts are looked up in the background, so a slow or disconnected drive no longer freezes the app.
- A session or terminal that cannot start comes on screen with the reason, is no longer shown as running, and starts again on a click. A second click does not start a plain terminal twice, and one closed while it starts no longer comes back or leaves its shell running.

## [1.16.1] - 2026-12-17

### Fixed

- Settings are as wide as the page, with a sixteenth of it left empty on each side: the last tab no longer falls on a second row.

## [1.16.0] - 2026-12-16

### Added

- Axiboard Mobile, the companion app for Android and iOS, and Axiboard Remote, the same app for another Windows, macOS or Linux computer, are in this repository, in `companion/`. Every release has their files beside the desktop app's: an APK for Android, and the installers of Axiboard Remote. They are not in the app stores yet.
- Send, in the notification center: a text and files, up to 500 MB each, from the computer to your phones and the computers with Axiboard Remote, from one of them to the computer, or from one to the others. Write, drop or choose the files (on a phone, pick files, photos and videos) and tick who gets it. It arrives as a notification on each, read on one and still to read on the others; its files are saved where you want them, and wait on the computer for who is offline. A device whose app is older is shown as one to update.
- In the sidebar, the sessions and terminals split in one page are a group, under the name of the one at the top left of the page; when that one leaves, the next gives the name. A new session beside another no longer goes to the top of the project's list by itself. The group folds, and a click on its name shows the page.
- Updates from inside the app, at the end of Settings › Application: Axiboard says when there is a new version, downloads it when you press Download and installs it when you press Restart. This one is still installed by hand, as the versions before it cannot update themselves.

### Changed

- Axiboard, Axiboard Mobile and Axiboard Remote have one version number, and come out together.
- Axiboard Mobile and Axiboard Remote are under the GNU General Public License, version 3, as Axiboard is.
- The Contributor License Agreement, now version 1.1, names the three apps.
- For who builds Axiboard: a release is built only when the tests cover every line, branch and function of every file (`npm run coverage:strict`), and a change may not add an unused local or private member (`noUnusedLocals`). The tests now cover all of it, and code that nothing could reach was removed; what the app does is unchanged.
- The Mac app is signed with a certificate of Axiboard's own, the same for every version. After this update macOS may ask once more for the Keychain password and the app's permissions, then no longer at each version.
- The box under the projects list asks for a star on GitHub, no longer for a donation. It stays away when the GitHub account in use, gh's or the one Git keeps for github.com, has already starred the repository. The donation box is only at the end of Settings › Application.

### Fixed

- Git › History: every change in the Branches dropdown shows in the graph at once. A branch or tag taken out loses its label, also where another branch keeps its commits in sight, and so do the remote branches with Show Remote off. Deselect All on the branches empties the graph, where the release tags used to bring the whole history back; tags picked one by one still show what they reach. Ticks made quickly one after the other are no longer lost, and a branch deleted since it was selected no longer leaves the graph empty.

## [1.15.0] - 2026-12-16

### Added

- A new untitled file, with `Cmd+Shift+N` on macOS and `Ctrl+Shift+N` on Windows and Linux, from any window of Axiboard, a terminal included: an empty editor in a window of its own, for a text to paste. It is in no file until you save it: Save asks where, starting in the folder of the session or project you are in (else the projects' folder), and suggests `.md`; any extension will do. Closing it, or quitting, with text in it asks first.
- New, for where you are, with `Cmd+N` on macOS: in a session, one like it; in a project, its usual session, or a new file, phase or todo on the Files, Plan and Todos tabs; in the list of projects, a new project.
- The + menu of the project or folder you are in, with `Cmd+Shift+J` or `Ctrl+Shift+J`, to choose in with the arrows and Enter.
- Settings › Shortcuts: change or remove the app's shortcuts, the Session Overview's, Commands' and Improve prompt's among them, and give keys to 37 more commands that start with none: fork, split, rename or stop a session, the tabs of a project, the sidebar, and others. It refuses keys the system or the editor use, and says when a terminal's program or another command has them.
- The OpenTUI skill, for building terminal user interfaces, is one of the installers that come with the app, in a new category, Developer tools.

## [1.14.1] - 2026-12-16

### Changed

- "Copy file path" is beside the path of every open file, the ones beside a session's terminal too; it is larger, and lights up with the pointer on the name or the path.

### Fixed

- A project's note moves by the whole of its bar, its path too. It is no longer left held by the pointer, with nothing in it to click, when the release of the mouse is lost to a menu or another window.

## [1.14.0] - 2026-12-16

### Added

- Installers, the last tab of a session's Commands: a list of skills, plugins and frameworks an agent can install, by category. Insert the install prompt in the session, run it there, or run it in the background with no session; how it ended is kept and goes to the notification center. Add, change and delete entries; the first six come with the app, from a JSON file that pull requests can add to.
- Settings › Installers: whether to ask first, where to install, the CLI and the time limit of the installs in the background, the install prompt, import and export of your entries, and the way back to the app's.

### Changed

- The tabs of Settings go to a second row when there is no room for all of them, instead of scrolling out of sight.
- A number wider than its icon, such as the app's version on the gear, is no longer squeezed to the icon's width: it has the size of the others and comes out at both sides.

### Fixed

- The prompt improver no longer takes a menu of Codex 0.177 ("Trust this folder?", "Hooks need review") for the prompt you are writing.

## [1.13.0] - 2026-12-16

### Added

- The notification center: every notification is kept, in a bubble that the new bell on top of the sidebar opens, or in a window of its own. Unread, read and archived ones, each moved or deleted alone or all at once; a click opens the session. A session's own alerts share one unread line, with how many times it was raised in its icon.
- `notify_user`, a tool for the sessions' agents: ask to be notified when something is done, and the agent tells you at that moment and goes on with its work.
- Settings › Notifications: which notifications there are, the number in the bell, and after how many days the read ones are archived and the archived ones deleted. Desktop Notifications moved there from Application.
- Paired phones can read and change the same list (Axiboard Mobile of the same version).

### Changed

- A message from an agent to you (`send_message` to `owner`) is kept in the notification center. It no longer disappears when its session goes on working, and no longer marks the session as waiting for you.

## [1.12.0] - 2026-12-16

### Added

- The icons on top of the sidebar have a number in their lower part: the active projects, the running sessions, the plans, the open files, the Claude accounts, the share of the computer's memory Axiboard and its sessions use, and the app's version on the gear.
- A paired phone can ask how many plans and opened files there are, for the same numbers on its tabs (Axiboard Mobile of the same version).

## [1.11.0] - 2026-12-15

### Added

- In the Task Manager's disk ring, every folder of a project, and **Other files**, opens to its ten largest entries, folders and files; every folder in them opens in turn, and **N more** opens to the next hundred. A folder that holds a project says so. The projects behind "N other projects" open to their folders, too.
- The Task Manager shows how much disk the code graphs of codebase-memory-mcp take: in the disk's ring, and in a table of their own, in all, for each project, and those nothing uses any more, because their folder is gone or is in no project. **Free** deletes the graphs whose folder is gone; any other can be deleted or indexed again one by one.
- In the Task Manager, a button at the top right of each card gives it the whole page (Esc goes back).
- A terminal that runs has a **Stop** button on its row in a project's list, where a session has Archive. It asks first, as the Stop of the right-click menu does.
- A paired phone can open the folders of the Task Manager's disk ring, see how much disk the code graphs take, delete them and index them again (Axiboard Mobile of the same version).

### Changed

- The disk ring measures the projects several at a time instead of one after the other, so the first measurement is faster.
- Under the Task Manager's cards a switch picks the table, **RAM** or **Disk**; **Merge views** shows both, each under its card. The page takes all the width there is.

### Fixed

- The Node Knowledge tab downloads codebase-memory-mcp 0.13.0. With 0.12.1 on macOS, the nightly cleaning of `/tmp` could delete a lock file of its running daemon; after that no session could start it ("CBM daemon is active or starting but could not accept this client") until the daemon was stopped by hand. After the update, each project is indexed again in full once.

## [1.10.1] - 2026-12-15

The first published version of 1.10: the release of 1.10.0 stopped at a security check (a false alarm, now marked as such), so this one brings its changes too.

## [1.10.0] - 2026-12-15

### Added

- The panel that opens a file beside a terminal has **Open in a window of its own**: the file alone in a window, with what is typed and not saved. Its tab stays in the panel.
- On Windows, sessions keep running when Axiboard quits, and the next start picks them up again, as on macOS and Linux: the Windows app (x64) now carries herdr-core, with the ConPTY it ships. It runs from a copy in the app's data folder, so installing a new version does not end them. **Quit and Stop All Sessions** still ends them, and so does restarting Windows. The app for Windows on Arm runs its sessions inside itself, as before: herdr-core has no build for it.

### Changed

- A new install starts Claude sessions in Bypass permission mode. An existing install keeps the mode it had; change it in Settings › Agents.

### Fixed

- In a narrow panel the buttons over a file take a second row; the last ones were cut off.

## [1.9.0] - 2026-12-14

### Added

- A session's **Split** offers a terminal in each folder of its project, as **New session** does: the session's own folder first, then the project folder and each attached one. It is the same in every split menu (the Split button, Split right and Split down, the Session Overview).

## [1.8.1] - 2026-12-14

The first published version of 1.8: the Linux build of 1.8.0 stopped, so this one brings its changes too.

### Fixed

- The Linux app runs on the distributions it ran on before Electron 43 (Ubuntu 22.04, Debian 12, Fedora 35 and later): its database module is compiled for them, and the release checks the C++ library its modules need, not only the C one.

## [1.8.0] - 2026-12-14

### Added

- A project's plan has an archive. A phase that is done goes into it with its items, and so does a ticked todo; unticking one, or adding an open item to an archived phase, brings it back. A phase's "…" menu has **Archive**, for one that is dropped unfinished, and **Unarchive**. The Plan tab lists the active phases, then the archived ones while **Show archived** is ticked (it is at first; the choice is kept, for every project). The progress counts both. What was done before the update is archived at the first start.

### Changed

- The `read_plan` tool gives sessions an index of the plan: the active phases with how many items are open, and how many todos are. The items of a phase (`phases`), the open todos (`todos`) and the archive (`archived`) are read when asked for, so a long plan no longer fills a session. `update_plan` has `archive` and `unarchive`.
- An item added from a phone goes into the last active phase, not into one that is done.
- The limits of sessions started by sessions (sessions one session can start, levels, running at once) can be set up to 1000; they were 20, 5 and 50. The defaults are the same.
- The app runs on Electron 43 (it was 41). The system's file dialogs now open in the Downloads folder when the app names no folder, and on Linux hidden files are shown in them with `Ctrl+H`.

### Security

- Electron 43.9.2, KaTeX 0.18 and newer build tools fix the vulnerabilities reported for the versions before.

### Fixed

- The projects open in the sidebar (their sessions drawers, and the "No project" row) stay open after the app is closed and started again.
- The Markdown preview plays the videos of a README: a GitHub upload's address alone in its paragraph shows a player with its link, and a relative `<video>`, `<source>` or `poster` is read from the file's folder.
- A Claude Code session written to in the moment its transcript was being read no longer misses those lines in search and in the session list until its next message: the transcript's size is checked as well as its time.
- Opening the Settings again and again no longer keeps every earlier Settings page in memory (about 1,300 elements each): the update status, the Prompt Improver section and the donation box let go of the page they drew.

## [1.7.0] - 2026-12-13

### Changed

- A project's plan is only its phases with their items, and its todos: it has no free text any more. The text a plan had in 1.6 is copied to `.axiboard-backup/plan-text-<date>.md` and added to the project's note (`note.md`, the Note button) at the first start, and then emptied. The text of a `plan.md` moved from 1.5, or written by a session started before the update, and the lines of the tracker and the todos that are not a phase or a checkbox, go into the note too.
- Adopting a plan written in Claude Code's plan mode adds its steps to the project's plan as phases with their items: each heading with a list under it is a phase.
- The brief tells sessions to write a plan as phases with `update_plan`.

### Removed

- The Plan tab's Plan text editor, and its comparison of a `plan.md` written by a session (Use it, Discard).
- The `edit_plan` tool of the `axiboard` MCP server; `read_plan` gives the phases and the todos only.
- The remote methods `get-plan-text`, `save-plan-text` and `resolve-plan-straggler`. A phone's `plan.md` reads empty and is not saved.

## [1.6.0] - 2026-12-13

### Changed

- A project's plan, its phases and its todos are kept in Axiboard's database instead of `plan.md`, `plan-tracker.md` and `todos.md`, so two sessions changing them at the same time no longer lose each other's changes. Sessions change them through new tools of the `axiboard` MCP server (`read_plan`, `edit_plan`, `update_plan`), and the brief tells them so. A tick is credited to the session that made it, no longer to the project's most recent session.
- On the first start, each project's three files are moved into the database once, after a checked copy in `.axiboard-backup/plan-files-<date>/` in the project folder (with a README; the folder is left out of the project's code graph). Lines of the tracker or the todos that are not a phase or a checkbox are added to the end of the plan text. If the move fails, nothing is removed: the Plan tab shows the files read only, with the reason and a Retry button. A project whose folder cannot be reached (an unmounted drive) is moved as soon as the folder is back.
- A plan file written after the move by a session started before the update is imported (new items and ticks, never a removal) and moved to `.axiboard-backup/stragglers/`; a `plan.md` opens a comparison, with Use it and Discard.
- An installed phone keeps working: `plan.md` opens and saves through the database, and the tracker and the todos read as before.
- To go back to an earlier version, export the plan as Markdown first (Plan tab) and copy the files into the project folder.

### Added

- The Plan tab can delete an item, a todo or a phase (with Undo), add and rename phases, move items, edit the plan text in place (a change saved meanwhile by a session opens a comparison) and export the plan as Markdown.
- The remote API has `get-plan-text`, `save-plan-text`, `apply-plan-ops` and `resolve-plan-straggler`, listed in the `hello` for a phone that knows them.

## [1.5.0] - 2026-12-13

### Added

- The pairing code has a **Copy link** button, to pair another computer with Axiboard Remote: paste the link there, or open it. The link works once, within ten minutes, while the window that shows it stays open; the code on screen lasts two.
- A phone, or Axiboard Remote, can drive an Axiboard that runs on Windows: it takes Windows paths, and its folder browser shows the drives. Network paths (`\\server\share`) are refused.
- Test packages: a build made to try a change beside the installed Axiboard has the icon on a yellow background (`build/icon-test.png`, `build/icons-test/`, drawn by `npm run generate-icons`). A program whose executable name ends in `-test` (`axiboard-test`) keeps its own data folder, `~/.axiboard-test` (the database, the Electron profile, the phone access on port 47210, the herdr-core session), and its own projects folder, `~/Axiboard-test`, so it never touches the data of the installed app. `AGENTS.md` says how to build one.

### Changed

- The addresses of virtual machines' and containers' network cards (WSL, Hyper-V, VirtualBox, VMware, Docker) are the last a paired device tries, so that it connects sooner.

### Fixed

- The note panel can be resized again: its corner grip was hidden under the editor's status bar, which took the drag.
- The file editor's change marks (the bars beside the line numbers for new, edited and removed lines) go away when the file is saved: from then on they show only what was typed since the save, instead of staying until the change was staged in Git.

## [1.4.1] - 2026-12-12

The first published version of 1.4: the build of 1.4.0 stopped, so this one brings its changes too.

### Fixed

- The **Save** button saves a changed file edited in the Git tab's History (Uncommitted Changes), in conflict or not: a click on it did nothing, and only Cmd/Ctrl+S saved. It also follows the typing after the panel is expanded, closed or opened again, and each of several files in edit mode has its own.
- The icons of files and folders show again in the Files and Git tabs.

## [1.4.0] - 2026-12-12

### Added

- The project folder can be a Git repository of its own: the Git tab (History, Pull Requests, Actions, Worktrees) and the phone show it first, as "project", beside the attached folders. While it is not one, the History offers **Init Git in project folder**, which runs `git init` there. A block of its `.gitignore`, kept by Axiboard, leaves out `local.sh`, `repos/` and the attached folders inside it.
- Several Claude accounts at once, one for each folder that `CLAUDE_CONFIG_DIR` names. The status bar shows the usage of the account of the session in front, with its folder, and Stats has a tab for each account.
- Choose the account when a session starts (**New session** in a project's menu has a row for each one) or for a whole project (**Claude account…** in its menu, or its Settings). A new folder can be written with `~/`. Settings › Claude Code lists the folders.
- The conversations of every account are in the sidebar and in the search, and a resumed or forked one goes on in its own account. Plans, memories, side questions (`/btw`), folder trust, the Commands palette and the code graph follow the account too, and the phone shows each one's usage.
- **Attach folder** and the New project dialog take several folders at once: select them together in the folder picker. One question asks how the project should work in the Git repositories among them.

### Changed

- The panel with a worktree's uncommitted files and unpushed commits shows the files as a folder tree, and is larger.

### Fixed

- The Markdown preview reads the relative `src` of a raw HTML `<img>` (`<img src="docs/logo.png">`) from the file's folder, as it already did for `![](...)` images.

## [1.3.1] - 2026-12-10

### Added

- The sessions' IDE servers live in the IDE bridge, a process of its own that outlives a restart of Axiboard: a Claude session kept running stays connected to its IDE, and its diffs reach the file panel again. Settings › Application has the first port it uses (IDE Port, under IDE Emulation).
- A find bar like VS Code's in the terminal, the Chat and the message viewer: Match Case, Match Whole Word and Use Regular Expression, the count of matches, the previous and next match, and a history. In the Chat it also finds text in closed blocks, which open when a match is reached.

## [1.2.3] - 2026-12-09

### Changed

- The Env tab is now the Preload tab, and its file `local.env.sh` is now `local.sh`. An existing `local.env.sh` is renamed at startup (kept out of Git when the old one was), and a phone that still asks for `local.env.sh` is given `local.sh`.

## [1.2.2] - 2026-12-08

### Added

- Contributor License Agreement (`CLA.md`), `CONTRIBUTING.md`, `SECURITY.md` and this changelog.
- Branches `dev` -> `staging` -> `main`, with a promotion runbook (`docs/promotion.md`) and rulesets that require the checks and signed commits.

### Changed

- Axiboard is now licensed under the GNU General Public License, version 3 (GPL-3.0-only).
- Building the app needs Node 24 (24.23.0 or newer, below 25); `npm install` stops on any other.
- The checks run on private runners; the tests run in UTC and in English, whatever the computer is set to.
- Updated the editor (CodeMirror), electron-log, electron-updater, dotenv 18 and the file icon theme package.
- Electron, better-sqlite3 and TypeScript majors, and pptx-renderer 1.3 or later (it needs an MPL-2.0 package), are held back; the licence PSF-2.0 is accepted.
- Axiboard Mobile is described as a separate paid app that is not available yet.

### Security

- Every file of a release carries a signed build provenance attestation: `gh attestation verify <file> --repo Axiumine/axiboard`.
- Dependency review of pull requests, secret scanning with push protection, Dependabot updates, private vulnerability reporting, and every action of a workflow pinned to a commit.
