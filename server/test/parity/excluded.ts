// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a terminal does not need or cannot do, of the desktop app's channels and of a phone's methods, each with why
// (parity.test.ts). "No screen yet" is no reason: that goes in pending.ts.

const SIDEBAR = 'the side bar in a window of its own: a terminal has one screen';
const WINDOWS = 'opens a second window of the app, or brings one forward: a terminal has one screen, and shows the same in a view';
const RELAY = 'one window of the app passes something on to another: a terminal has one screen';
const SESSION_WINDOW = 'a session in a window of its own: a second window is the whole program (axiboard-server --attach), and zoom and split panes serve';
const IMPROVER = 'the window of the prompt improver: its view here types into the session itself';
const ASKS_ITSELF = 'the window asks before it closes or drops what is not saved: the interface asks in its own words (ui/unsaved.ts)';
const ON_TOP = "keeping a window above the others is the window manager's, not a program's in a terminal";
const ZOOM = "the size of the text is the terminal's own";
const FIGURES = "the numbers on the window's strip of icons: there is no strip here; the side bar and the status line count what runs and what was not read, and Plans and Opened files list what the others count";
const VISIBILITY = 'whether the window is on screen: the terminal says its focus instead (views/terminal/seen.ts)';
const FRONT = 'what the window has in front: the terminal says what it shows with set-viewing';
const FIT = 'the interface does it with attach-terminal, fit-terminal, unfit-terminal, detach-terminal and launch-session';
const REPLAY = "guards the window's replay of a terminal: the interface gets terminal-reset and drops what a replay answers";
const SHELLS = 'get-global-settings gives the shells with the setting that picks one';
const LIVE = 'the live sessions come from get-session-states';
const PREVIEWS = 'the list shows get-session-previews: the phone does not call this either';
const MESSAGES = 'the chat reads the messages with read-session-tail, read-session-entries and read-session-before';
const SHARED = 'heard by the live state of shared/src/session-rows (applyLiveEvent), which names it';
const HANDOFF = 'the interface writes a handoff with continue-session and plans it with plan-continuation';
const STORE = "the window's own store of its state: the interface reads the settings with get-global-settings and keeps its own in the data folder";
const CLICK_ALERT = 'a click on a system notification opens a session: a terminal tells of no click, and Needs you leads there';
const AGENT_CLICK = "the click of an agent's notification reaches the window's page: Enter on it in the notification centre opens the agent's page here (views/alerts/notifications-model.ts)";
const QUESTION = "brings the window of a question's session forward: Needs you goes to it by itself";
const ALERTS = 'how a phone reads the alerts to raise its own: the terminal gets them from the engine (ui/alerts.ts), and what waits from the Overview sources';
const BROWSER = 'opens a browser on the computer that runs the app, not where the person sits: an address is shown and copied';
const WEB = 'a terminal shows no web page';
const MENU = "the window's menu asks its page to show the licences: Settings opens them here";
const FILE_MANAGER = 'shows a file or a folder in the file manager: a server has none, and Files opens it';
const SHARE = "the system's share sheet: a terminal has none";
const LOG_FILE = 'opens the file manager on the log: the check of the installation shows the log in a page of its own (views/installers/log-view.tsx)';
const CLIPBOARD = 'the terminal copies with OSC 52 (ui/clipboard.ts)';
const PASTED = 'a pasted picture is saved with save-session-attachment, the same store: bytes do not go through the link';
const PAGE_ERROR = 'an error of a web page of the window';
const SCREEN = 'a server has no screen of the person to look at, to draw on or to move a mouse on';
const CLAUDE_FOLDER = 'opens a dialog for a folder: the folder is typed, and added with add-claude-folder';
const FOLDERS = 'opens a dialog for folders: folders are picked by walking list-folders';
const HERE = 'the files are on this computer already: there is nothing to send from another device';
const PROJECT_ICON = 'the window sends the picture it read: the interface gives a path to import-project-icon, and takes it off with remove-project-icon';
const PLAN_FILES = 'opens a dialog for a folder: the interface writes plan-tracker.md and todos.md itself';
const MEMORY = 'the memory files are read and saved as files of the list: read-listed-file and save-listed-file';
const BY_ID = 'the terminal changes a plan by id (apply-plan-ops): this is for a computer from before it';
const ARCHIVE = 'opens a save dialog: create-git-graph-archive writes the archive to Downloads';
const GITLAB_SAVE = 'opens a save dialog: prepare-gitlab-download gives the file, saved at a typed path';
const ACTIONS_SAVE = 'opens a save dialog: prepare-actions-log and prepare-actions-artifact give the file, saved at a typed path';
const HISTORY_SAVE = 'opens a save dialog: prepare-history-download gives the history, written at a typed path';
const SENT_SAVE = 'opens a save dialog: a file sent here is read with read-sent-file-chunk and saved in a typed folder';
const SEND_FILES = 'the window picks and measures the files to send with a dialog: Send walks the folders or reads the paths typed, and measures them itself';
const PICTURE_HTML = 'the terminal draws the Markdown itself: it cannot draw the HTML GitHub makes of it';
const EXPORT_AGENT = 'opens a save dialog: save-agent-export-to takes a typed path';
const IMPORT_AGENT = 'opens a file dialog: read-agent-import takes a typed path';
const AGENTS_FILE_IN = 'opens a file dialog: read-agents-file takes the text of a file read at a typed path';
const AGENTS_FILE_OUT = 'opens a save dialog: get-agents-file gives the same text, to write at a typed path';
const AGENT_PAGE = "the terminal is the computer: it reads an agent with the computer's own channels (link/agent-methods.ts), which give all of it";
const CLOCK = "the computer's clock opens a task's session with it: the views ask run-schedule";
const STATUS = 'get-knowledge-status answers the settings with the status';
const BINARY = 'the window never asks it: get-knowledge-binary says which program runs';
const PICK_BINARY = 'opens a file dialog: the path is typed and kept with set-knowledge-global';
const INSTALLERS = 'the terminal reads and writes the file of the installers at a path of this computer: a phone sends its text';
const KEYS_HELD = 'holds the keys of the window while one is recorded: a dialog of the terminal takes every key';
const GITLAB_HOST = "a phone's way to set the GitLab of the authors' pictures: the terminal is the computer, and uses the window's confirm-git-graph-avatars-gitlab-host after the same question";
const RENAME_WRITES = "the window's editor writes a server's rename with it: rename-code-symbol lists every file, writes them only for the list that was shown, and refuses a file it would damage";
const SYMBOL = "a phone's one question about a symbol, which starts a second server and names no place outside the project: the terminal asks the file's own language server and the code graph, as the window's editor does";

const OTHER_APP = "hands a file to an application of a desktop, which a server has none of: 'Open With…' in Files runs the program of VISUAL or EDITOR, or one the user names, in a terminal of Axiboard";
const OUTSIDE = 'the terminal is the computer: its page of the apps outside Axiboard (views/access) uses the external-apps- methods of the computer';
const DRAFTS = 'the terminal is the computer: its editor keeps unsaved text with draft-get, draft-set and draft-remove (views/files/editor-drafts.ts)';
const ON_DISK = 'the terminal is the computer: its editor follows a file with watch-file, and saves its line ends with save-file-for-panel';
const CODE = 'the terminal is the computer: its editor asks the language servers itself (lsp-open, lsp-send) and formats with editor-format';
const SHORTCUTS = 'the terminal is the computer: its Shortcuts view reads and writes them with get-shortcuts, set-shortcut and reset-shortcuts';
const LENS = 'the terminal shows no web page: its Lens tab asks knowledge-lens (views/knowledge/tab-lens.tsx)';
const SQUAD_STORY = 'the terminal is the computer: Squad messages reads get-squad-story (views/sessions/session-kin.ts)';
const STARTED_AGAIN = 'the terminal is the computer: Restart and Resume start a session again with launch-session and the options it kept (views/sessions/start-again.ts)';
const GO_TO_FILE = 'the terminal is the computer: Go to File lists the files by name (views/search/name-view.tsx)';
const OPENED = 'the terminal is the computer: it adds a file to Opened files with add-opened-files, by its path (ui/open-given.ts)';
const FOLDER_TASKS = 'the terminal is the computer: Tasks reads list-project-tasks for the folder chosen (views/sessions/place-menu.ts)';
const ARCHIVE_HERE = 'the terminal is on this computer: create-git-graph-archive writes the archive in its Downloads folder';
const AVATAR = 'the terminal is the computer: views/git/avatar.tsx reads a picture with get-git-graph-avatar-url';
const PATCHER = 'the terminal saves with set-global-settings and set-folder-settings, which reach the same patcher';
const NEVER_A_YES = 'it lets a typed or spoken yes count, and typed words are never a yes: questions are answered by a press';
const NO_MIC = 'a server opens no microphone';
const TYPED = 'a server opens no microphone: commands are typed, or dictated on a paired phone';
const MIC_PAGE = 'a server has no microphone page';
const OWN_DICTATION = "only the computer's own dictation, which a server has none of";
const PHONE_FIELD = "a phone's dictation goes into the phone's own field";
const PHONE_DICTATION = "a phone's dictation, which the engine answers: the terminal opens no microphone";
const PHONE_MICROPHONE = "a phone's question whether it may show its microphone";
const PHONE_VOICE = "a phone's summary: the terminal reads the turns and the whole board";
const PHONE_PLAN = "a phone's way: the terminal uses act-on-voice-plan";

export const EXCLUDED: Readonly<Record<string, string>> = {
  'open-file-externally': OTHER_APP,
  'open-file-with-app': OTHER_APP,
  'lsp-apply-edits': RENAME_WRITES,
  'get-code-symbol': SYMBOL,
  'sidebar-window-close': SIDEBAR,
  'sidebar-window-close-requested': SIDEBAR,
  'sidebar-window-focus': SIDEBAR,
  'sidebar-window-get-on-top': SIDEBAR,
  'sidebar-window-reveal-main': SIDEBAR,
  'sidebar-window-set-on-top': SIDEBAR,
  'open-project-window': WINDOWS,
  'focus-project-window': WINDOWS,
  'switch-project-window-tab': WINDOWS,
  'open-git-compare-window': WINDOWS,
  'open-git-file-window': WINDOWS,
  'open-git-changes-window': WINDOWS,
  'open-file-window': WINDOWS,
  'open-tool-window': WINDOWS,
  'open-commands-window': WINDOWS,
  'open-voice-window': WINDOWS,
  'open-prompt-improver-window': WINDOWS,
  'open-untitled-file': WINDOWS,
  'project-window-run': RELAY,
  'relayed-start-failed': RELAY,
  'ask-tab-window': RELAY,
  'tab-window-action': RELAY,
  'tab-window-ready': RELAY,
  'task-manager-open-owner': RELAY,
  'insert-in-chat': RELAY,
  'chat-insert-done': RELAY,
  'chat-insert-request': RELAY,
  'get-session-owners': SESSION_WINDOW,
  'open-session-window': SESSION_WINDOW,
  'focus-session-window': SESSION_WINDOW,
  'close-session-window': SESSION_WINDOW,
  'session-owner-changed': SESSION_WINDOW,
  'session-window-run': SESSION_WINDOW,
  'move-session-to-window': SESSION_WINDOW,
  'session-window-viewing': SESSION_WINDOW,
  'get-prompt-improver-window-state': IMPROVER,
  'apply-prompt-improvement': IMPROVER,
  'prompt-improver-apply-request': IMPROVER,
  'prompt-improver-applied': IMPROVER,
  'set-overview-unsaved': ASKS_ITSELF,
  'overview-close-asked': ASKS_ITSELF,
  'answer-overview-close': ASKS_ITSELF,
  'confirm-unsaved-changes': ASKS_ITSELF,
  'set-untitled-dirty': ASKS_ITSELF,
  'save-untitled-file': 'the window asks where to save in a dialog of its own: the terminal asks the path and writes it with save-file-for-panel',
  'untitled-close-asked': ASKS_ITSELF,
  'ack-untitled-close': ASKS_ITSELF,
  'answer-untitled-close': ASKS_ITSELF,
  'get-window-on-top': ON_TOP,
  'set-window-on-top': ON_TOP,
  'zoom-page': ZOOM,
  'get-sidebar-counts': FIGURES,
  'window-visibility': VISIBILITY,
  'front-session': FRONT,
  'open-terminal': FIT,
  'terminal-resize': FIT,
  'close-terminal': FIT,
  'terminal-replayed': REPLAY,
  'get-shell-profiles': SHELLS,
  'get-active-terminals': LIVE,
  'get-session-last-message': PREVIEWS,
  'read-session-jsonl': MESSAGES,
  'session-context': SHARED,
  'session-quiet': SHARED,
  'plan-handoff': HANDOFF,
  'write-handoff': HANDOFF,
  'set-setting': STORE,
  'delete-setting': STORE,
  // The width of the window's side bar: the interface keeps that of its own.
  'save-sidebar-width': STORE,
  'open-session-alert': CLICK_ALERT,
  'open-agent-page': AGENT_CLICK,
  'open-question-session': QUESTION,
  'get-session-alerts': ALERTS,
  'open-external': BROWSER,
  'open-web-window': WEB,
  'license-documents-open': WEB,
  'get-gen-ui-page': WEB,
  'save-pasted-attachment': PASTED,
  'show-licenses': MENU,
  'show-log': LOG_FILE,
  'open-path': FILE_MANAGER,
  'reveal-file': FILE_MANAGER,
  'open-plan-backup': FILE_MANAGER,
  'share-file': SHARE,
  'clipboard-write-text': CLIPBOARD,
  'page-error': PAGE_ERROR,
  'get-screen-control': SCREEN,
  'screen-control-changed': SCREEN,
  'ask-screen-control': SCREEN,
  // A yes to the screen of a Mac, which a paired phone signs in its chip, and the phones let in to sign one.
  'get-screen-questions': SCREEN,
  'get-screen-yes-text': SCREEN,
  'answer-screen-question': SCREEN,
  'add-screen-phone': SCREEN,
  'get-screen-phones': SCREEN,
  'remove-screen-phone': SCREEN,
  'choose-claude-folder': CLAUDE_FOLDER,
  'browse-folder': FOLDERS,
  'browse-folders': FOLDERS,
  'add-project-file-bytes': HERE,
  'upload-project-file-chunk': HERE,
  'set-project-icon': PROJECT_ICON,
  'export-plan-files': PLAN_FILES,
  'save-plan': 'the editor saves a plan file as any file of this computer (save-file-for-panel), only over the version it read',
  'read-memory': MEMORY,
  'save-memory': MEMORY,
  'append-plan-item': BY_ID,
  'edit-plan-item': BY_ID,
  'save-git-graph-archive': ARCHIVE,
  'save-gitlab-job-log': GITLAB_SAVE,
  'save-gitlab-job-artifacts': GITLAB_SAVE,
  'save-actions-log': ACTIONS_SAVE,
  'save-actions-artifact': ACTIONS_SAVE,
  'download-history': HISTORY_SAVE,
  'save-sent-file': SENT_SAVE,
  'choose-files-to-send': SEND_FILES,
  'describe-files-to-send': SEND_FILES,
  'render-pull-request-markdown': PICTURE_HTML,
  'save-agent-export': EXPORT_AGENT,
  'read-agent-import-text': 'a device sends the text of a file it has: the terminal is on the computer, and read-agent-import reads it by its path',
  'pick-agent-import': IMPORT_AGENT,
  'pick-agents-file': AGENTS_FILE_IN,
  'export-agents-file': AGENTS_FILE_OUT,
  'get-agent-page': AGENT_PAGE,
  'resolve-schedule-launch': CLOCK,
  'get-knowledge-settings': STATUS,
  'get-knowledge-global': BINARY,
  'knowledge-pick-binary': PICK_BINARY,
  'knowledge-ingest-traces': 'a phone sends the traces it has as data: the terminal is on the computer, and knowledge-import-traces-file reads the file at its path',
  'export-installers-text': INSTALLERS,
  'import-installers-text': INSTALLERS,
  'pause-shortcuts': KEYS_HELD,
  'set-git-graph-avatars-gitlab-host': GITLAB_HOST,
  'get-external-apps': OUTSIDE,
  'set-external-apps-on': OUTSIDE,
  'add-external-app': OUTSIDE,
  'update-external-app': OUTSIDE,
  'renew-external-app': OUTSIDE,
  'remove-external-app': OUTSIDE,
  'get-file-draft': DRAFTS,
  'save-file-draft': DRAFTS,
  'drop-file-draft': DRAFTS,
  'list-file-drafts': DRAFTS,
  'watch-open-file': ON_DISK,
  'unwatch-open-file': ON_DISK,
  'set-file-line-ends': ON_DISK,
  'find-code-places': CODE,
  'get-code-usage-counts': CODE,
  'format-code-file': CODE,
  'open-code-file': CODE,
  'change-code-file': CODE,
  'close-code-file': CODE,
  'get-code-completions': CODE,
  'get-code-signature': CODE,
  'get-computer-shortcuts': SHORTCUTS,
  'set-computer-shortcut': SHORTCUTS,
  'reset-computer-shortcuts': SHORTCUTS,
  'read-computer-log': LOG_FILE,
  'open-lens': LENS,
  'ask-lens': LENS,
  'read-lens-piece': LENS,
  'turn-on-lens': LENS,
  'read-session-end': MESSAGES,
  'read-session-place': MESSAGES,
  'read-squad-messages': SQUAD_STORY,
  'start-session-again': STARTED_AGAIN,
  'find-project-files': GO_TO_FILE,
  'add-opened-file': OPENED,
  'list-folder-files': OPENED,
  'list-folder-tasks': FOLDER_TASKS,
  'use-knowledge-program-file': PICK_BINARY,
  'prepare-git-graph-archive': ARCHIVE_HERE,
  'read-git-graph-avatar': AVATAR,
  'patch-setting': PATCHER,
  'confirmation-in-sight': NEVER_A_YES,
  'get-listening': NO_MIC,
  'listening-changed': NO_MIC,
  'open-voice-command': TYPED,
  'close-microphone': NO_MIC,
  'open-dictation': NO_MIC,
  'end-dictation': OWN_DICTATION,
  'put-dictated': PHONE_FIELD,
  'dictation-heard': OWN_DICTATION,
  'get-microphone-wanted': MIC_PAGE,
  'microphone-wanted': MIC_PAGE,
  'microphone-heard': MIC_PAGE,
  'microphone-lost': MIC_PAGE,
  'microphone-devices-changed': MIC_PAGE,
  'start-dictation': PHONE_DICTATION,
  'send-dictation-piece': PHONE_DICTATION,
  'finish-dictation': PHONE_DICTATION,
  'cancel-dictation': PHONE_DICTATION,
  'get-dictation': PHONE_MICROPHONE,
  'get-voice': PHONE_VOICE,
  'pause-voice-plan': PHONE_PLAN,
  'stop-voice-plan': PHONE_PLAN,
};
