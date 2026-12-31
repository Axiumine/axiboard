// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fonts, the accent colours and how far sessions may read, as the settings offer them (settings-model.ts).

interface FieldChoice {
  value: string | null;
  label: string;
  desc?: string;
}
interface AccentPreset {
  color: string;
  label: string;
}

// The fonts of app-font.js (the desktop app, its terminals apart), the app's
// own first, each with the editor it comes from.
const UI_FONT_CHOICES: FieldChoice[] = [
  { value: 'default', label: 'Axiboard' },
  { value: 'inter', label: 'Inter (WebStorm)' },
  { value: 'vscode', label: 'System font (VS Code)' },
];
const CODE_FONT_CHOICES: FieldChoice[] = [
  { value: 'default', label: 'Axiboard' },
  { value: 'jetbrainsMono', label: 'JetBrains Mono (WebStorm default)' },
  { value: 'firaCode', label: 'Fira Code (WebStorm)' },
  { value: 'sourceCodePro', label: 'Source Code Pro (WebStorm)' },
  { value: 'inconsolata', label: 'Inconsolata (WebStorm)' },
  { value: 'vscode', label: 'Menlo / Consolas (VS Code default)' },
];

// The accent colours of accent.js.
const ACCENT_DEFAULT = '#8088ff';
const ACCENT_PRESETS: readonly AccentPreset[] = [
  { color: ACCENT_DEFAULT, label: 'Indigo (default)' },
  { color: '#5b9dff', label: 'Blue' },
  { color: '#2fc4b2', label: 'Teal' },
  { color: '#5cc46a', label: 'Green' },
  { color: '#e8b23a', label: 'Amber' },
  { color: '#ff8a4c', label: 'Orange' },
  { color: '#f06464', label: 'Red' },
  { color: '#f06aa8', label: 'Pink' },
  { color: '#b07cff', label: 'Violet' },
];

// What a session may read of other sessions, from its own squad to all of them.
const SESSION_READ_CHOICES: FieldChoice[] = [
  { value: 'squad', label: 'Their squad' },
  { value: 'project', label: 'Their project' },
  { value: 'all', label: 'Every project' },
];

/** A switch of the Features tab. `where`: a phone does not change it. */
interface FeatureField {
  key: string;
  tab: 'features';
  section: string;
  kind: 'bool';
  choices?: undefined;
  label: string;
  help: string;
  default: boolean;
  folder: false;
  where?: 'computer';
}

// Features: what the app does beyond its sessions, each with a switch. A new one
// is an entry here and its control's id in the desktop's CONTROL_IDS.
const FEATURE_FIELDS: readonly FeatureField[] = [
  { key: 'showContextUsage', tab: 'features', section: 'Sessions', kind: 'bool', label: 'Show context usage', help: 'Tokens in the context of each open session.', default: true, folder: false },
  { key: 'quietSessions', tab: 'features', section: 'Sessions', kind: 'bool', label: 'Show quiet sessions', help: 'How long a session at work has written nothing, or one command has run, after 5 minutes. When to be told is in Notifications.', default: true, folder: false },
  { key: 'sessionPullRequests', tab: 'features', section: 'Sessions', kind: 'bool', label: 'Show the pull requests of a session', help: 'Those it made or worked on, with their state on GitHub. The grouping “Next step” tells what is in review from what is done.', default: true, folder: false },
  { key: 'sessionLater', tab: 'features', section: 'Sessions', kind: 'bool', label: 'Set a session aside until later', help: 'From its menu. It leaves the lists until the date you pick, or until it asks you something.', default: true, folder: false },
  { key: 'skillUsage', tab: 'features', section: 'Sessions', kind: 'bool', label: 'Show skill usage', help: 'In Commands, how often each skill was used, and a button that opens its file.', default: true, folder: false },
  { key: 'scheduleConditions', tab: 'features', section: 'Schedules', kind: 'bool', label: 'Conditions', help: 'Tasks set to run only when something changed. Off: they do not start.', default: true, folder: false },
  { key: 'scheduleTemplates', tab: 'features', section: 'Schedules', kind: 'bool', label: 'Templates', help: 'Start a new scheduled task from a ready-made one.', default: true, folder: false },
  { key: 'offerOtherCli', tab: 'features', section: 'Sessions', kind: 'bool', label: 'Offer another CLI when a limit is reached', help: 'A button in the status bar continues the session in front in another CLI.', default: true, folder: false },
  { key: 'chatAttachments', tab: 'features', section: 'Chat', kind: 'bool', label: 'Attachments', help: 'Attach, paste or drop files and images in the Chat on the computer.', default: true, folder: false },
  { key: 'commandSuggestions', tab: 'features', section: 'Chat', kind: 'bool', label: 'Command suggestions', help: 'The commands of the CLI, listed above the Chat box on the computer as you type /.', default: true, folder: false },
  { key: 'questionCards', tab: 'features', section: 'Chat', kind: 'bool', label: 'Show agent questions as cards', help: 'A question of the agent shows in the Chat with its options and its answer.', default: true, folder: false },
  { key: 'chatSyntaxHighlighting', tab: 'features', section: 'Chat', kind: 'bool', label: 'Syntax highlighting', help: 'Code blocks in the Chat on the computer take the colours of the editor.', default: true, folder: false },
  { key: 'promptNavigation', tab: 'features', section: 'Chat', kind: 'bool', label: 'Prompt navigation', help: 'Previous prompt, Next prompt and the list of your prompts in the Chat on the computer.', default: true, folder: false },
  { key: 'overlappingPulls', tab: 'features', section: 'Projects', kind: 'bool', label: 'Show overlapping pull requests', help: 'Reads the other open pull requests from GitHub.', default: true, folder: false },
  {
    key: 'warnAgentSetup',
    tab: 'features',
    section: 'Projects',
    kind: 'bool',
    label: "Warn me when a project's agent setup changes",
    help: 'When a session starts or ends a turn, compares local.sh, .mcp.json, agent hooks and OpenCode plugins with what you last reviewed. Secret values are hidden.',
    default: true,
    folder: false,
  },
  { key: 'showOpenQuestions', tab: 'features', section: 'Notifications', kind: 'bool', label: 'Open questions', help: 'Unanswered agent questions of every project, in the notification center.', default: true, folder: false },
  {
    key: 'agentsSeeScreen',
    tab: 'features',
    section: 'Screen',
    kind: 'bool',
    label: 'Let sessions look at the screen',
    help: 'A session you started may ask to see a window, and draw on the screen to point at something. You say yes here, for each app and for 10 minutes. “Show me where”, in a plan of the voice, needs this too, and looks once for each click. On a Mac it takes macOS 14, a permission of the system, and Touch ID or your password once for each start of Axiboard.',
    default: false,
    folder: false,
    where: 'computer',
  },
  {
    key: 'axiboardUsesScreen',
    tab: 'features',
    section: 'Screen',
    kind: 'bool',
    label: 'Let Axiboard use the mouse and the keyboard',
    help: "For the steps of a plan you approved in the voice's window: only in the apps the step names, for 15 minutes at most, with a frame on the screen that says what it does. Touch the mouse or the keyboard and it waits. Never in a terminal, a password manager or the settings of the system. For now it works on Linux with X11 and on a Mac, and only with Reasoning set to Claude Code, in CLIs & sessions: otherwise you do such a step yourself.",
    default: false,
    folder: false,
    where: 'computer',
  },
];

export type { FieldChoice, AccentPreset, FeatureField };

/** A line of Settings › Notifications: a kind of notification to have, or after how long. */
interface AlertField {
  key: string;
  tab: 'notifications';
  section: string;
  kind: 'bool' | 'int';
  choices?: undefined;
  label: string;
  help: string;
  default: boolean | number;
  folder: false;
  min?: number;
  max?: number;
}

const ALERT_FIELDS: readonly AlertField[] = [
  { key: 'notifyAttention', tab: 'notifications', section: 'Notifications', kind: 'bool', label: 'When a Session Needs You', help: 'A session asks a question, waits for a permission or wants a change reviewed while you are not looking at it.', default: true, folder: false },
  { key: 'notifyFinished', tab: 'notifications', section: 'Notifications', kind: 'bool', label: 'When a Session Finishes', help: 'A session ends its turn while you are not looking at it.', default: true, folder: false },
  { key: 'notifyQuietMinutes', tab: 'notifications', section: 'Notifications', kind: 'int', label: 'When a Working Session Is Quiet For (minutes)', help: 'It has written nothing, or one command has run, for this long. Once a turn; nothing is stopped. 0 turns it off.', default: 30, folder: false, min: 0, max: 1440 },
  { key: 'notifyAgents', tab: 'notifications', section: 'Notifications', kind: 'bool', label: 'When an Agent Notifies You', help: 'An agent you asked to tell you something does it (its notify_user tool), or sends you a message, and goes on working.', default: true, folder: false },
];

export { UI_FONT_CHOICES, CODE_FONT_CHOICES, ACCENT_DEFAULT, ACCENT_PRESETS, SESSION_READ_CHOICES, FEATURE_FIELDS, ALERT_FIELDS };
