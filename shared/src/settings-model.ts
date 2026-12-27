// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// settings-model.js — the catalog of the app's settings, for the desktop
// (its Settings panel and main process) and the phone (its Settings screens).
//
// One list says which settings exist, where they sit (tab and section), what
// they are called, how they are explained, what values they take and which
// of them a folder can override. The panel, the phone and the main process all
// read it, and the checks below are the ones the main process runs on every
// save: a setting is saved as it changes, so a patch holds one field (an
// Editor preference holds one name). Labels and help are the panel's own;
// a test keeps the panel and this file in step. Shared with the phone app
// (@axiboard/shared): no DOM, no Node.
import * as SessionConfig from './session-config';
import * as AppThemes from './app-themes';
import { ACCENT_DEFAULT, ACCENT_PRESETS, CODE_FONT_CHOICES, ALERT_FIELDS, FEATURE_FIELDS, SESSION_READ_CHOICES, UI_FONT_CHOICES } from './settings-choices';
import type { AccentPreset, FieldChoice } from './settings-choices';
import { VOICE_FIELDS } from './settings-voice';
import { WORK_FIELDS } from './settings-work';

type TabKey = 'computer' | 'application' | 'notifications' | 'features' | 'agents' | 'editor' | 'knowledge' | 'improver' | 'voice';
interface Tab { key: TabKey; label: string }

type FieldKind = 'bool' | 'int' | 'text' | 'path' | 'choice' | 'color' | 'harnesses' | 'editorPrefs';

interface FieldBase {
  key: string;
  tab: Exclude<TabKey, 'computer'>;
  section: string;
  label: string;
  help: string;
  default: unknown;
  /** A folder's own settings can override it (null there = use the global one). */
  folder: boolean;
  min?: number;
  max?: number;
  maxLength?: number;
  /** A text of several lines (the guard's rules); the others are one line. */
  multiline?: boolean;
  /** Each line a regular expression, as the command guard reads them (the guard's rules). */
  expressions?: boolean;
  /** Shown only with this app theme. */
  onlyTheme?: string;
  /** Changed on the computer only: a phone may not. */
  where?: 'computer';
}

/** A 'choice' field names its choices; for shellProfile these are only 'auto': the rest come from the computer. */
type SettingField = FieldBase & ({ kind: Exclude<FieldKind, 'choice'>; choices?: undefined } | { kind: 'choice'; choices: FieldChoice[] });

type EditorPrefName = 'minimap' | 'stickyScroll' | 'whitespace' | 'usageHints' | 'vim';
type EditorPrefs = Record<EditorPrefName, boolean>;

interface EditorPrefInfo { name: EditorPrefName | 'languageServers'; label: string; help: string; fallback: boolean }
interface ThemeChoice { value: string; label: string }

interface KnowledgeConfigField {
  key: string;
  label: string;
  help: string;
  /** A free number rather than a switch or a list. */
  number?: boolean;
  /** A limit CBM can switch off. */
  limit?: boolean;
}

interface PatchContext { harnessIds?: string[]; shellProfileIds?: string[] }
type PatchResult = { ok: true; patch: Record<string, unknown> } | { ok: false; error: string };

/** A setting the search looks through. */
interface SearchableSetting { title: string; description: string }
interface SearchFound<T> { titles: T[]; descriptions: T[] }

// The tabs of the desktop's Settings; the phone has one more at the start:
// the settings of the app on the phone itself.
const DESKTOP_TABS: readonly Tab[] = [
  { key: 'application', label: 'Application' },
  { key: 'notifications', label: 'Notifications' }, { key: 'features', label: 'Features' },
  { key: 'agents', label: 'Agents' }, { key: 'voice', label: 'Voice' },
  { key: 'editor', label: 'Editor' },
  { key: 'knowledge', label: 'Node Knowledge' },
  { key: 'improver', label: 'Prompt Improver' },
];
const PHONE_TABS: readonly Tab[] = [{ key: 'computer', label: 'Computer' }, ...DESKTOP_TABS];

// The themes of the whole app (app-themes.js): the app's own look, then the
// built-in ones and the community ones.
const APP_THEME_CHOICES: ThemeChoice[] = [
  { value: AppThemes.DEFAULT_THEME_ID, label: AppThemes.DEFAULT_THEME_NAME },
  ...['builtin', 'community'].flatMap(category => AppThemes.listAppThemes()
    .filter(t => t.category === category).map(t => ({ value: t.id, label: t.name }))),
];

// The editor's preferences (editor/prefs.mjs: label and fallback; the help is
// the one of editor-settings.js). The first four are saved together under
// `editorPrefs`; the language servers are a setting of their own, since the
// main process keeps that one.
const PREF_FALLBACKS: Readonly<EditorPrefs> = { minimap: true, stickyScroll: true, whitespace: false, usageHints: true, vim: false };
const LANGUAGE_SERVERS: EditorPrefInfo = { name: 'languageServers', label: 'Language Servers', help: 'Hover, errors, go to definition, rename and suggestions from the language servers installed on this computer, started for the languages found in a project\'s folders (each project\'s Settings) when a file of theirs opens. Off: none starts, in any project, and the running ones stop.', fallback: true };
const EDITOR_PREFS: readonly EditorPrefInfo[] = [
  { name: 'minimap', label: 'Minimap', help: 'A small view of the whole file at the right of each editor, with the matches of a search and the changes of a diff. Not in narrow editors.', fallback: PREF_FALLBACKS.minimap },
  { name: 'stickyScroll', label: 'Sticky Scroll', help: 'The first lines of the blocks you are scrolling through stay at the top of the editor; a click goes to one.', fallback: PREF_FALLBACKS.stickyScroll },
  { name: 'whitespace', label: 'Show Whitespace', help: 'Draw spaces and tabs, and mark the ones at the end of a line.', fallback: PREF_FALLBACKS.whitespace },
  { name: 'usageHints', label: 'Usages', help: 'Beside each function, class and type, how many symbols use and implement it, from the project\'s code graph (Node Knowledge); a click lists them.', fallback: PREF_FALLBACKS.usageHints },
  { name: 'vim', label: 'Vim Mode', help: 'Edit with Vim\'s keys and modes. The app\'s keys (find, save, go to line, go to symbol) stay the app\'s.', fallback: PREF_FALLBACKS.vim },
  LANGUAGE_SERVERS,
];
const EDITOR_PREF_NAMES: EditorPrefName[] = EDITOR_PREFS.map(p => p.name).filter((n): n is EditorPrefName => n !== 'languageServers');
const editorPrefDefaults = (): EditorPrefs => ({ ...PREF_FALLBACKS });

// Node Knowledge: CBM's own settings (moved from project-knowledge-settings.js)
// and where the binary the app runs came from.
const KNOWLEDGE_CONFIG_FIELDS: readonly KnowledgeConfigField[] = [
  { key: 'auto_watch', label: 'Refresh the agents\' projects', help: 'Re-index the project of an agent\'s session when its git state moves.' },
  { key: 'watch_non_git', label: 'Watch folders without git', help: 'Also re-index such folders when files change (a scan of the tree).' },
  { key: 'ignore_worktrees', label: 'Leave git worktrees alone', help: 'Do not index linked worktrees on the automatic paths.' },
  { key: 'auto_index', label: 'Index new projects', help: 'Index a folder when an agent first opens a session in it. On unless you turn it off.' },
  { key: 'auto_index_limit', label: 'Up to', help: 'Files at most, for that automatic index: 2147483647, the most CBM takes, unless you change it.', number: true },
  { key: 'doc_candidates', label: 'Docs to code', help: 'Link documentation to the code it describes (auto: on in a full index).' },
  { key: 'index_max_files', label: 'Files per index', help: 'A limit, or off.', limit: true },
  { key: 'index_max_source_mb', label: 'Source per index (MB)', help: 'A limit, or off.', limit: true },
  { key: 'index_max_rss_mb', label: 'Memory while indexing (MB)', help: 'A limit, or off.', limit: true },
  { key: 'index_max_duration_seconds', label: 'Time per index (s)', help: 'A limit, or off.', limit: true },
];
const KNOWLEDGE_SOURCE_LABELS: Readonly<Record<string, string>> = { override: 'from AXIBOARD_CBM', settings: 'chosen here', agents: 'the one your agents use', installed: 'installed on this computer' };

// folder: a folder's own settings can override the field (null = use the global one).
const FIELDS: readonly SettingField[] = [...FEATURE_FIELDS, // the Features tab (settings-choices.ts)
  { key: 'disabledHarnesses', tab: 'agents', section: 'CLI Agents', kind: 'harnesses', label: 'CLI Agents',
    help: 'Scan for the sessions of an agent, show them, and offer it when starting one', default: [], folder: false },
  ...WORK_FIELDS, ...VOICE_FIELDS, // who does the work, and the voice (settings-work.ts, settings-voice.ts)
  { key: 'permissionMode', tab: 'agents', section: 'Claude CLI Options', kind: 'choice', label: 'Permission Mode',
    help: 'Permission mode passed to the claude command', default: null, folder: true, choices: SessionConfig.PERMISSION_MODES },
  { key: 'worktree', tab: 'agents', section: 'Claude CLI Options', kind: 'bool', label: 'Worktree',
    help: 'Enable worktree for new sessions', default: false, folder: true },
  { key: 'worktreeName', tab: 'agents', section: 'Claude CLI Options', kind: 'text', label: 'Worktree Name',
    help: 'Custom name for worktree branches', default: '', folder: true, maxLength: 200 },
  { key: 'chrome', tab: 'agents', section: 'Claude CLI Options', kind: 'bool', label: 'Chrome',
    help: 'Enable Chrome browser automation', default: false, folder: true },
  { key: 'addDirs', tab: 'agents', section: 'Claude CLI Options', kind: 'text', label: 'Additional Directories',
    help: 'Extra directories to include in Claude sessions', default: '', folder: true, maxLength: 4096 },
  { key: 'codexSandbox', tab: 'agents', section: 'Codex CLI Options', kind: 'choice', label: 'Sandbox',
    help: 'What codex is allowed to touch. Leave on Default to use codex\'s own config.', default: 'workspace-write', folder: true, choices: SessionConfig.CODEX_SANDBOX_MODES },
  { key: 'codexApproval', tab: 'agents', section: 'Codex CLI Options', kind: 'choice', label: 'Approval',
    help: 'When codex stops to ask before running a command', default: '', folder: true, choices: SessionConfig.CODEX_APPROVAL_POLICIES },
  { key: 'codexModel', tab: 'agents', section: 'Codex CLI Options', kind: 'text', label: 'Model',
    help: 'Passed as --model; blank uses codex\'s default', default: '', folder: true, maxLength: 120 },
  { key: 'preLaunchCmd', tab: 'agents', section: 'Session Launch', kind: 'text', label: 'Pre-launch Command',
    help: 'Prepended to the claude command (e.g. "aws-vault exec profile --")', default: '', folder: true, maxLength: 2000 },
  // Sessions that start sessions: on or off for a folder, the limits for the whole app.
  { key: 'agentSessions', tab: 'agents', section: 'Sessions started by sessions', kind: 'bool', label: 'Let sessions start other sessions',
    help: 'Sessions get Axiboard\'s tools to start sessions in your projects, read them and message them.', default: true, folder: true },
  { key: 'agentSessionsMaxChildren', tab: 'agents', section: 'Sessions started by sessions', kind: 'int', label: 'Most sessions one session can start',
    help: 'Counts every session it has started, including those that have ended.', default: 6, folder: false, min: 1, max: 1000 },
  { key: 'agentSessionsMaxDepth', tab: 'agents', section: 'Sessions started by sessions', kind: 'int', label: 'Most levels of sessions started by sessions',
    help: 'With 1, a session started by another session cannot start more.', default: 2, folder: false, min: 1, max: 1000 },
  { key: 'agentSessionsMaxRunning', tab: 'agents', section: 'Sessions started by sessions', kind: 'int', label: 'Most sessions started by sessions running at once',
    help: 'Across all projects. Sessions you start yourself do not count.', default: 10, folder: false, min: 1, max: 1000 },
  { key: 'agentSessionsQuotaPercent', tab: 'agents', section: 'Sessions started by sessions', kind: 'int', label: 'Usage at which sessions start no more sessions (%)',
    help: 'Percent of the 5-hour or weekly limit of the account the new session would use. 0 turns this off. Sessions you start yourself are never held.', default: 0, folder: false, min: 0, max: 100 },
  { key: 'agentSessionsRead', tab: 'agents', section: 'Sessions started by sessions', kind: 'choice', label: 'What sessions can read of other sessions',
    help: 'What was said in them, and what their agents tell you. A session always sees the names and the state of those of its project.', default: 'squad', folder: false, choices: SESSION_READ_CHOICES },
  // The command guard (agent-guard.js), off unless turned on: Claude only.
  { key: 'agentSessionsGuard', tab: 'agents', section: 'Sessions started by sessions', kind: 'bool', label: 'Hold dangerous commands in Claude sessions started by sessions',
    help: 'Checks the shell commands (Bash and PowerShell) of Claude sessions only. Codex and OpenCode sessions started by sessions are not checked.', default: false, folder: false },
  { key: 'agentSessionsForbid', tab: 'agents', section: 'Sessions started by sessions', kind: 'text', multiline: true, expressions: true, label: 'Commands to hold (one regular expression per line; empty for the built-in list)',
    help: 'Start an exception with !, a comment with #.', default: '', folder: false, maxLength: 8000 },
  { key: 'appTheme', tab: 'application', section: 'Application', kind: 'choice', label: 'Theme',
    help: 'Color theme of the whole app, terminals included, on this computer and on the phone: the app\'s own look, or a theme', default: AppThemes.DEFAULT_THEME_ID, folder: false, choices: APP_THEME_CHOICES },
  // `onlyTheme`: shown only with that theme (isFieldShown).
  { key: 'accentColor', tab: 'application', section: 'Application', kind: 'color', label: 'Accent Color',
    help: 'The color of buttons, selections, active tabs and highlights across the app, in every window. It changes as you pick it. Only the Axiboard theme takes it: the others have their own.', default: null, folder: false, onlyTheme: AppThemes.DEFAULT_THEME_ID },
  { key: 'uiFont', tab: 'application', section: 'Application', kind: 'choice', label: 'Interface Font',
    help: 'The font of the text of the desktop app, in every window, terminals apart. It changes as you choose it.', default: 'default', folder: false, choices: UI_FONT_CHOICES },
  { key: 'codeFont', tab: 'application', section: 'Application', kind: 'choice', label: 'Code Font',
    help: 'The fixed-width font of the editors, diffs, code and logs of the desktop app, in every window, terminals apart. It changes as you choose it.', default: 'default', folder: false, choices: CODE_FONT_CHOICES },
  // The choices are 'auto' and the profiles of the computer (ctx.shellProfileIds).
  { key: 'shellProfile', tab: 'application', section: 'Application', kind: 'choice', label: 'Shell Profile',
    help: 'Shell used for terminal and Claude sessions. Changes take effect for new sessions only.', default: 'auto', folder: false, choices: [{ value: 'auto', label: 'Auto (detect)' }] },
  { key: 'visibleSessionCount', tab: 'application', section: 'Application', kind: 'int', label: 'Max Visible Sessions',
    help: 'Show up to this many sessions per folder or project track before collapsing the rest', default: 5, folder: false, min: 1, max: 100 },
  { key: 'sessionMaxAgeDays', tab: 'application', section: 'Application', kind: 'int', label: 'Session Max Age (days)',
    help: 'Sessions older than this are hidden behind "+N older" even if under the count limit', default: 3, folder: false, min: 1, max: 365 },
  { key: 'sidebarMessageCount', tab: 'application', section: 'Application', kind: 'bool', label: 'Message Count in Sidebar',
    help: 'Show the number of messages of each session in the sidebar.', default: true, folder: false },
  { key: 'navBackDepth', tab: 'application', section: 'Application', kind: 'int', label: 'Mouse Back Button Steps',
    help: 'How many screens the mouse back button goes back through, with the pointer to the right of the sidebar. 0 turns it off', default: 20, folder: false, min: 0, max: 200 },
  { key: 'terminalEngine', tab: 'application', section: 'Application', kind: 'choice', label: 'Terminal Engine',
    help: 'Where sessions run. In herdr-core they keep running when Axiboard quits, and only Stop (or Quit and Stop All Sessions) ends them. Takes effect at the next start.', default: 'hc', folder: false,
    choices: [{ value: 'hc', label: 'herdr-core (keep running)' }, { value: 'inside', label: 'Inside Axiboard' }] },
  { key: 'projectsRoot', tab: 'application', section: 'Application', kind: 'path', label: 'Projects Folder',
    help: 'Where new projects are created. Existing projects stay where they are.', default: '', folder: false, maxLength: 4096 },
  { key: 'mcpEmulation', tab: 'application', section: 'Application', kind: 'bool', label: 'IDE Emulation',
    help: 'Emulate an IDE so Claude can open files and diffs in a side panel. Disable to use your own IDE instead. Changes take effect for new sessions only.', default: false, folder: false },
  { key: 'ideBasePort', tab: 'application', section: 'Application', kind: 'int', label: 'IDE Port',
    help: 'The first port of the IDE servers that Claude connects to: each session takes the first free one from here and keeps it while Axiboard restarts. Changes take effect for new sessions only.', default: 49746, folder: false, min: 1024, max: 65535 },
  // The notification centre (notifications-model.ts), and which notifications there are at all.
  { key: 'desktopNotifications', tab: 'notifications', section: 'Notifications', kind: 'bool', label: 'Desktop Notifications',
    help: 'Show a system notification on this computer too, when you are not looking at the session. Click it to open the session.', default: true, folder: false },
  ...ALERT_FIELDS, // which sessions the user is told of
  { key: 'agentTextComputer', tab: 'notifications', section: 'Notifications', kind: 'bool', label: 'Agent\'s Words in This Computer\'s Alerts', default: true, folder: false,
    help: 'Alerts and the notification center show the start of the agent\'s last message, question or permission request, with secrets masked. Off: a fixed sentence.' },
  { key: 'agentTextPhone', tab: 'notifications', section: 'Notifications', kind: 'bool', label: 'Agent\'s Words in the Phones\' Alerts', default: true, folder: false,
    help: 'The same on paired phones: their notifications and the list they show. Off: they get a fixed sentence, never the agent\'s text.' },
  { key: 'notificationsNumber', tab: 'notifications', section: 'Notification Center', kind: 'bool', label: 'Number of Unread Notifications',
    help: 'Show it in the icon that opens the list.', default: true, folder: false },
  { key: 'notificationsArchiveDays', tab: 'notifications', section: 'Notification Center', kind: 'int', label: 'Archive Read Notifications After (days)',
    help: 'Counted from when you read them. 0 leaves them where they are.', default: 0, folder: false, min: 0, max: 365 },
  { key: 'notificationsDeleteDays', tab: 'notifications', section: 'Notification Center', kind: 'int', label: 'Delete Archived Notifications After (days)',
    help: 'For good, counted from when they were archived. 0 keeps them.', default: 0, folder: false, min: 0, max: 365 },
  { key: 'editorPrefs', tab: 'editor', section: 'Editor', kind: 'editorPrefs', label: 'Editor', help: '', default: editorPrefDefaults(), folder: false },
  { key: 'languageServers', tab: 'editor', section: 'Editor', kind: 'bool', label: 'Language Servers',
    help: LANGUAGE_SERVERS.help, default: true, folder: false },
];
const FIELD_BY_KEY = new Map<string, SettingField>(FIELDS.map((f): [string, SettingField] => [f.key, f]));
/** The settings only the computer may change: what they allow is about who sits at it. */
const COMPUTER_ONLY: readonly string[] = FIELDS.filter(({ where }) => where === 'computer').map(({ key }) => key);

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim());
const normalizeAccent = (value: unknown): string => (isHex(value) ? value.trim().toLowerCase() : ACCENT_DEFAULT);
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
// A full path wherever the app runs: from / or ~, a Windows drive (C:\ or C:/) or a share (\\server).
const FULL_PATH = /^(?:[/~]|[A-Za-z]:[\\/]|\\\\)/;

/**
 * The number of the first line of `typed` that the command guard could not
 * compile once saved (trimmed), or 0. It reads them as agent-forbid.js
 * parseRules does: an empty line or one that starts with # is no rule, and !
 * starts an exception. The number counts the lines as typed.
 */
function brokenExpressionLine(typed: string): number {
  const skipped = typed.slice(0, typed.length - typed.trimStart().length).split(/\r?\n/).length - 1;
  const lines = typed.trim().split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.startsWith('#')) continue;
    try { new RegExp(line.startsWith('!') ? line.slice(1) : line); } catch { return skipped + i + 1; }
  }
  return 0;
}

/** One field's value, checked: { value } or { error }. `null` is not handled here. */
function checkValue(field: SettingField, value: unknown, ctx: PatchContext): { value: unknown } | { error: string } {
  const fail = (error: string) => ({ error });
  const { key } = field; // read here: the switch leaves no kind of field for its default
  switch (field.kind) {
    case 'bool':
      return typeof value === 'boolean' ? { value } : fail(`${field.label} must be on or off`);
    case 'int':
      return Number.isInteger(value) && Number(value) >= Number(field.min) && Number(value) <= Number(field.max)
        ? { value } : fail(`${field.label} must be a whole number from ${field.min} to ${field.max}`);
    case 'text':
    case 'path': {
      if (typeof value !== 'string') return fail(`${field.label} must be text`);
      const text = value.trim();
      if (CONTROL.test(text)) return fail(`${field.label} contains unsafe characters`);
      if (!field.multiline && /[\r\n]/.test(text)) return fail(`${field.label} must be a single line`);
      if (text.length > Number(field.maxLength)) return fail(`${field.label} is too long (at most ${field.maxLength} characters)`);
      if (field.kind === 'path' && text !== '' && !FULL_PATH.test(text)) return fail(`${field.label} must be a full path, like ~/Code`);
      const broken = field.expressions ? brokenExpressionLine(value) : 0;
      if (broken) return fail(`${field.label}: line ${broken} is not a regular expression`);
      return { value: text };
    }
    case 'choice': {
      let values = field.choices.map(c => c.value);
      if (field.key === 'shellProfile') values = ['auto', ...(ctx.shellProfileIds || [])];
      return values.some(v => v === value) ? { value } : fail(`Invalid ${field.label}`);
    }
    case 'color':
      // null is the default accent.
      if (value === null) return { value };
      return isHex(value) ? { value: value.trim().toLowerCase() } : fail(`${field.label} must be a color like #8088ff`);
    case 'harnesses': {
      const known = ctx.harnessIds || [];
      if (!isList(value) || value.some(id => typeof id !== 'string' || !known.includes(id))) return fail('Unknown CLI agent');
      return { value: [...new Set(value)] };
    }
    case 'editorPrefs': {
      const prefs = isObject(value) ? value : {};
      const names = Object.keys(prefs);
      if (!names.length) return fail('Editor preferences must name at least one preference');
      for (const name of names) {
        if (!EDITOR_PREF_NAMES.some(n => n === name)) return fail(`Unknown editor preference: ${name}`);
        if (typeof prefs[name] !== 'boolean') return fail(`${name} must be on or off`);
      }
      return { value: Object.fromEntries(names.map(n => [n, prefs[n]])) };
    }
    default:
      return fail(`Unsupported setting: ${key}`);
  }
}

function validatePatch(patch: unknown, ctx: PatchContext, folder: boolean): PatchResult {
  if (!isObject(patch) || Object.keys(patch).length === 0) return { ok: false, error: 'Nothing to save' };
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(patch)) {
    const field = FIELD_BY_KEY.get(key);
    if (!field || (folder && !field.folder)) return { ok: false, error: `Unsupported setting: ${key}` };
    if (folder && patch[key] === null) { out[key] = null; continue; }
    const checked = checkValue(field, patch[key], ctx);
    if ('error' in checked) return { ok: false, error: checked.error };
    out[key] = checked.value;
  }
  return { ok: true, patch: out };
}

/** The global settings a save may write: { ok: true, patch } with the values trimmed and normalised, or { ok: false, error }. */
function validateGlobalPatch(patch: unknown, ctx: PatchContext | null = { harnessIds: [], shellProfileIds: [] }): PatchResult {
  return validatePatch(patch, ctx || {}, false);
}

/** The same for a folder's own settings: only the fields a folder overrides; null means "use the global one". */
function validateFolderPatch(patch: unknown): PatchResult {
  return validatePatch(patch, {}, true);
}

const FONT_CHOICES: Readonly<Record<string, readonly FieldChoice[]>> = { uiFont: UI_FONT_CHOICES, codeFont: CODE_FONT_CHOICES };

/** Every setting's value as the app runs it: saved, else the app's default, else the catalog's. */
function effectiveGlobalValues(stored: Record<string, unknown> | null | undefined, appDefaults: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const saved: Record<string, unknown> = isObject(stored) ? stored : {};
  const defaults: Record<string, unknown> = isObject(appDefaults) ? appDefaults : {};
  const out: Record<string, unknown> = {};
  for (const field of FIELDS) {
    const value = saved[field.key] ?? defaults[field.key] ?? field.default;
    out[field.key] = isList(value) ? [...value] : value;
  }
  const prefs = editorPrefDefaults();
  for (const name of EDITOR_PREF_NAMES) {
    for (const source of [saved.editorPrefs, defaults.editorPrefs]) {
      const set = isObject(source) ? source[name] : undefined;
      if (typeof set === 'boolean') { prefs[name] = set; break; }
    }
  }
  out.editorPrefs = prefs;
  out.accentColor = normalizeAccent(out.accentColor);
  if (!AppThemes.getAppTheme(out.appTheme)) out.appTheme = AppThemes.DEFAULT_THEME_ID;
  for (const [key, choices] of Object.entries(FONT_CHOICES)) {
    if (!choices.some(c => c.value === out[key])) out[key] = 'default';
  }
  out.terminalEngine = saved.terminalEngine === 'inside' ? 'inside' : 'hc';
  return out;
}

/** Whether a setting is on the page, with `values` the settings as they are ({ appTheme }). */
function isFieldShown(field: SettingField, values: { appTheme?: unknown } | null | undefined): boolean {
  if (!field.onlyTheme) return true;
  const id = values && values.appTheme;
  return (AppThemes.getAppTheme(id) ? id : AppThemes.DEFAULT_THEME_ID) === field.onlyTheme;
}

// The choices of the former Terminal Theme setting, as themes of the whole app.
const TERMINAL_THEME_SUCCESSORS: Record<string, string> = {
  ghostty: 'ghostty', tokyoNight: 'tokyo-night', catppuccinMocha: 'catppuccin-mocha',
  dracula: 'dracula', nord: 'nord', solarizedDark: 'solarized-dark',
};

/**
 * The saved global settings with a Terminal Theme chosen before the Theme
 * setting covered terminals made that setting's value; null when there is
 * nothing to move (no such choice, or a theme saved already).
 */
function migrateTheme(stored: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!isObject(stored) || stored.appTheme !== undefined) return null;
  const old = stored.terminalTheme;
  if (typeof old !== 'string' || !Object.hasOwn(TERMINAL_THEME_SUCCESSORS, old)) return null;
  return { ...stored, appTheme: TERMINAL_THEME_SUCCESSORS[old] };
}

const sameValue = (a: unknown, b: unknown): boolean => {
  if (isList(a) && isList(b)) return a.length === b.length && a.every(x => b.includes(x));
  return (a ?? null) === (b ?? null);
};

/**
 * The patch for one field the user edited, or null when nothing changed: the
 * value, trimmed, is the saved one. `key` is a field's key, or
 * 'editorPrefs.<name>' for one Editor preference.
 */
function changedPatch(key: string, value: unknown, saved: unknown): Record<string, unknown> | null {
  const prefName = key.startsWith('editorPrefs.') ? key.slice('editorPrefs.'.length) : null;
  if (!prefName && !FIELD_BY_KEY.has(key)) throw new Error(`Unsupported setting: ${key}`);
  const next = typeof value === 'string' ? value.trim() : value;
  if (sameValue(next, saved)) return null;
  return prefName ? { editorPrefs: { [prefName]: next } } : { [key]: next };
}

/**
 * How the window's editor preferences (kept in localStorage) and the saved
 * ones meet. Nothing saved yet: `migrate` is what the window has, to save
 * once. Saved: `apply` is what the window must change to follow them.
 */
function editorPrefsSync(
  storedGlobal: { editorPrefs?: Partial<EditorPrefs> } | null | undefined,
  current: Partial<EditorPrefs>,
): { migrate: EditorPrefs | null; apply: Partial<EditorPrefs> } {
  const have: Record<string, unknown> = isObject(current) ? current : {};
  const saved: Record<string, unknown> | null = isObject(storedGlobal) && isObject(storedGlobal.editorPrefs) ? storedGlobal.editorPrefs : null;
  if (!saved) {
    const migrate = editorPrefDefaults();
    for (const name of EDITOR_PREF_NAMES) {
      const has = have[name];
      if (typeof has === 'boolean') migrate[name] = has;
    }
    return { migrate, apply: {} };
  }
  const apply: Record<string, boolean> = {};
  for (const name of EDITOR_PREF_NAMES) {
    if (typeof saved[name] === 'boolean' && saved[name] !== have[name]) apply[name] = saved[name];
  }
  return { migrate: null, apply };
}

// --- The settings search, of the desktop's Settings page and the phone's ---

/** The lists a search gives, in the order they show, with their headings. */
const SEARCH_GROUPS: readonly { key: 'titles' | 'descriptions'; label: string }[] = [{ key: 'titles', label: 'Found in titles' }, { key: 'descriptions', label: 'Found in descriptions' }];

/** The words of a query, in lower case. */
const searchWords = (query: unknown): string[] => String(query || '').toLowerCase().split(/\s+/).filter(Boolean);

/**
 * The entries ({ title, description }) that answer `query`, each list in the
 * order given: `titles` have every word in their title; `descriptions` are
 * the others that have every word in their title or description.
 */
function searchSettings<T extends SearchableSetting>(entries: readonly T[], query: string): SearchFound<T> {
  const words = searchWords(query);
  const titles: T[] = [];
  const descriptions: T[] = [];
  if (!words.length) return { titles, descriptions };
  for (const entry of entries) {
    const title = entry.title.toLowerCase();
    if (words.every(w => title.includes(w))) { titles.push(entry); continue; }
    const description = entry.description.toLowerCase();
    if (words.every(w => title.includes(w) || description.includes(w))) descriptions.push(entry);
  }
  return { titles, descriptions };
}

/**
 * `text` in pieces, in order, `match` true on the ones that are a word of
 * `query`. Words that overlap give matching pieces one after the other.
 */
function searchParts(text: string, query: string): { text: string; match: boolean }[] {
  const lower = text.toLowerCase();
  const ranges: [number, number][] = [];
  for (const word of searchWords(query)) {
    for (let i = lower.indexOf(word); i >= 0; i = lower.indexOf(word, i + word.length)) ranges.push([i, i + word.length]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const parts: { text: string; match: boolean }[] = [];
  let done = 0;
  const add = (from: number, to: number, match: boolean) => { if (to > from) parts.push({ text: text.slice(from, to), match }); };
  for (const [from, to] of ranges) {
    if (to <= done) continue;
    const start = Math.max(from, done);
    add(done, start, false);
    add(start, to, true);
    done = to;
  }
  add(done, text.length, false);
  return parts;
}

/** Where a result is: "Tab › Section", the section left out when it is named as its tab. */
function searchWhere(tab: string, section: string): string {
  const same = section.toLowerCase() === tab.toLowerCase();
  return [tab, same ? '' : section].filter(Boolean).join(' › ');
}

/** The line above the results; '' without a query. */
function searchStatus(query: string, count: number): string {
  const text = String(query || '').trim();
  if (!text) return '';
  if (!count) return `No setting matches “${text}”.`;
  return count === 1 ? '1 setting found' : `${count} settings found`;
}

export type {
  TabKey, Tab, FieldKind, FieldChoice, SettingField, EditorPrefName, EditorPrefs, EditorPrefInfo,
  ThemeChoice, AccentPreset, KnowledgeConfigField, PatchContext, PatchResult, SearchableSetting, SearchFound,
};

export {
  DESKTOP_TABS, PHONE_TABS,
  FIELDS, COMPUTER_ONLY, EDITOR_PREFS,
  APP_THEME_CHOICES, UI_FONT_CHOICES, SESSION_READ_CHOICES, CODE_FONT_CHOICES,
  ACCENT_DEFAULT, ACCENT_PRESETS, KNOWLEDGE_CONFIG_FIELDS, KNOWLEDGE_SOURCE_LABELS,
  validateGlobalPatch, validateFolderPatch,
  effectiveGlobalValues,
  isFieldShown,
  migrateTheme,
  changedPatch,
  editorPrefsSync,
  SEARCH_GROUPS, searchSettings, searchParts, searchWhere, searchStatus,
};
