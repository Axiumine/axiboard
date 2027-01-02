// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Shared definitions, validation and inheritance for session and schedule settings.
// Add supported fields here once; both configuration forms use this registry.
type Choice = { value: string | null; label: string; desc?: string };

type Field = {
  key: string;
  label?: string;
  type: 'permission' | 'select' | 'boolean' | 'text' | 'textarea';
  default: unknown;
  choices?: Choice[];
  more?: boolean;
  hidden?: boolean;
  /** Read only when a session starts: the resume form leaves it out. */
  newOnly?: boolean;
  wide?: boolean;
  placeholder?: string;
  description?: string;
  suggestions?: string[];
  catalog?: string;
  modelField?: string;
  /** Its choices are the computer's Claude accounts (get-claude-accounts): a form offers them, and leaves the field out with only one. */
  accounts?: boolean;
  /** CLIs with no way to take the field. */
  except?: string[];
};

const PERMISSION_MODES: Choice[] = [
  // No flag: the mode is the one Claude Code starts in, which depends on its version and on the user's own settings.
  { value: null, label: "Claude Code's own setting", desc: 'Axiboard adds nothing. Recent versions start in Auto' },
  { value: 'auto', label: 'Auto', desc: 'A second model blocks what looks risky. It can be wrong' },
  // Claude Code shows it as Manual; `default` is the name every version of it takes.
  { value: 'default', label: 'Manual', desc: 'Asks before most edits, commands and network use' },
  { value: 'acceptEdits', label: 'Accept Edits', desc: 'Auto-accept file edits, prompt for others' },
  { value: 'plan', label: 'Plan Mode', desc: 'Reads and plans. A command it runs can still change files' },
  { value: 'dontAsk', label: "Don't Ask", desc: 'Auto-deny tools not explicitly allowed' },
  { value: 'bypassPermissions', label: 'Bypass', desc: 'Runs everything without asking' },
];
const CODEX_SANDBOX_MODES: Choice[] = [
  { value: '', label: 'Default', desc: "Use codex's own config" },
  { value: 'read-only', label: 'Read Only', desc: 'No writes, no commands that change things' },
  { value: 'workspace-write', label: 'Workspace Write', desc: 'Write inside the project directory' },
  { value: 'danger-full-access', label: 'Full Access', desc: 'No sandbox at all' },
];
const CODEX_APPROVAL_POLICIES: Choice[] = [
  { value: '', label: 'Default', desc: "Use codex's own config" },
  { value: 'on-request', label: 'On Request', desc: 'Codex decides when to ask' },
  { value: 'never', label: 'Never', desc: 'Never ask; failures go back to the model' },
];
// Effort levels. Claude's are the ones `claude --help` lists. Codex's are
// the union over its model catalog; each model supports a subset, and the
// form narrows the choice to what the chosen model accepts.
const CLAUDE_EFFORTS: Choice[] = [
  { value: '', label: 'Default' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'xhigh', label: 'Extra High' },
  { value: 'max', label: 'Max' },
];
const CODEX_EFFORTS = [...CLAUDE_EFFORTS, { value: 'ultra', label: 'Ultra' }];
const FIELDS: Record<string, Field[]> = {
  claude: [
    { key: 'permissionMode', label: 'Permission Mode', type: 'permission', default: null, choices: PERMISSION_MODES },
    // The id of one of the computer's accounts (get-claude-accounts). newOnly: a conversation that goes on stays in its own.
    { key: 'claudeConfigDir', label: 'Claude account', type: 'text', default: '', newOnly: true, accounts: true, description: 'The folder Claude Code runs with (CLAUDE_CONFIG_DIR)' },
    { key: 'dangerouslySkipPermissions', type: 'boolean', default: false, hidden: true },
    { key: 'model', label: 'Model', type: 'text', default: '', more: true, placeholder: 'default', suggestions: ['fable', 'opus', 'sonnet'], description: "Blank uses Claude's default. An alias or a full model name" },
    { key: 'effort', label: 'Effort', type: 'select', default: '', more: true, choices: CLAUDE_EFFORTS, description: "Default uses Claude's own setting" },
    { key: 'allowedTools', label: 'Allowed Tools', type: 'text', default: '', more: true, wide: true, description: 'Tools allowed without a permission prompt (comma-separated)' },
    { key: 'customArgs', label: 'Custom Arguments', type: 'text', default: '', more: true, wide: true, placeholder: `e.g. --settings '{"outputStyle": "Learning"}'`, description: 'Appended to the CLI command, as shell' },
    { key: 'appendSystemPrompt', label: 'Additional System Prompt', type: 'textarea', default: '', more: true, wide: true, description: 'Instructions appended to Claude’s system prompt' },
    // newOnly: the harness ignores these on resume, so the resume form hides them.
    { key: 'worktree', label: 'Worktree', type: 'boolean', default: false, newOnly: true, description: 'Run each new session in an isolated git worktree' },
    { key: 'worktreeName', label: 'Worktree Name', type: 'text', default: '', newOnly: true, placeholder: 'name (optional)' },
    { key: 'chrome', label: 'Chrome', type: 'boolean', default: false, description: 'Enable Chrome browser automation' },
    { key: 'mcpEmulation', type: 'boolean', default: true, hidden: true },
  ],
  codex: [
    { key: 'codexSandbox', label: 'Sandbox', type: 'select', default: '', choices: CODEX_SANDBOX_MODES, description: 'What Codex is allowed to touch' },
    { key: 'codexApproval', label: 'Approval', type: 'select', default: '', choices: CODEX_APPROVAL_POLICIES, description: 'When Codex asks before running a command' },
    { key: 'codexModel', label: 'Model', type: 'text', default: '', more: true, placeholder: 'default', catalog: 'codex', description: "Blank uses Codex's default" },
    { key: 'codexEffort', label: 'Reasoning Effort', type: 'select', default: '', more: true, choices: CODEX_EFFORTS, modelField: 'codexModel', description: "Default uses Codex's own setting" },
    { key: 'dangerouslySkipPermissions', label: 'Bypass Approvals and Sandbox', type: 'boolean', default: false, description: 'Disables permission prompts and sandbox restrictions' },
  ],
  // OpenCode's root command takes no model or directory flags: Axiboard
  // sets the model and its effort (a variant of the model) through OpenCode's
  // service before the session opens, and the session does not start if they
  // cannot be set (opencode-tools.js).
  opencode: [
    { key: 'dangerouslySkipPermissions', label: 'Auto-approve Permissions', type: 'boolean', default: false, description: 'Approves every permission that is not explicitly denied (--auto)' },
    { key: 'opencodeModel', label: 'Model', type: 'text', default: '', more: true, placeholder: 'default', description: "Blank uses OpenCode's default. provider/model, as OpenCode lists it" },
    { key: 'opencodeEffort', label: 'Effort', type: 'text', default: '', more: true, placeholder: 'default', description: "One of the model's variants. Blank uses OpenCode's default" },
  ],
};
const COMMON_FIELDS: Field[] = [
  { key: 'preLaunchCmd', label: 'Pre-launch Command', type: 'text', default: '', more: true, wide: true, placeholder: 'e.g. aws-vault exec profile --', description: 'Prepended to the CLI command' },
  // except: CLIs with no way to take the field.
  { key: 'addDirs', label: 'Additional Directories', type: 'text', default: '', more: true, wide: true, placeholder: '/path/to/dir1, /path/to/dir2', description: 'Extra directories (comma-separated). Project attachments are included automatically.', except: ['opencode'] },
];
const own = (o: object | null | undefined, key: string): boolean => Object.hasOwn(o || {}, key);
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
function fieldsFor(runtime: string): Field[] {
  return [...(FIELDS[runtime] || []), ...COMMON_FIELDS.filter((f) => !(f.except || []).includes(runtime))];
}

/**
 * Keys of the optional fields (more: true) that wait behind "More options":
 * those without a value. A value from saved overrides or folder defaults
 * keeps its field in view, so nothing already set is ever tucked away.
 */
function fieldsBehindMore(runtime: string, values: Record<string, unknown> = {}): string[] {
  const hasValue = (field: Field, value: unknown): boolean => (field.type === 'boolean' ? value === true : value !== undefined && value !== null && value !== '');
  return fieldsFor(runtime)
    .filter((f) => f.more && !f.hidden && !hasValue(f, values[f.key]))
    .map((f) => f.key);
}

/** The text of a field as it is kept: trimmed, but for a long text; refused when no field may hold it. */
function textValue(field: Field, value: unknown): string {
  if (typeof value !== 'string') throw new Error(`${field.label} must be text`);
  // eslint-disable-next-line no-control-regex -- the control characters are what is looked for
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) throw new Error(`${field.label} contains unsafe characters`);
  if (field.type !== 'textarea' && /[\r\n]/.test(value)) throw new Error(`${field.label} must be a single line`);
  return field.type === 'textarea' ? value : value.trim();
}

/** The value of a field as it is kept; an error when the field does not take it. */
function keptValue(field: Field, key: string, value: unknown): unknown {
  if (field.type === 'boolean') {
    if (typeof value !== 'boolean') throw new Error(`${key} must be on or off`);
    return value;
  }
  if (!field.choices) return textValue(field, value);
  if (!field.choices.some((c) => c.value === value)) throw new Error(`Invalid ${field.label}`);
  return value;
}

function normalizeOverrides(runtime: string, input: unknown = {}): Record<string, unknown> {
  if (!isObject(input)) throw new Error('Session settings must be an object');
  const fields = new Map(fieldsFor(runtime).map((f) => [f.key, f]));
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    const field = fields.get(key);
    if (!field) throw new Error(`Unsupported ${runtime} setting: ${key}`);
    out[key] = keptValue(field, key, value);
  }
  return out;
}

function normalizeByCli(input: unknown = {}): Record<string, Record<string, unknown>> {
  if (!isObject(input)) throw new Error('Schedule settings must be an object');
  const out: Record<string, Record<string, unknown>> = {};
  for (const [runtime, values] of Object.entries(input)) {
    if (!/^[a-z][a-z0-9_-]*$/.test(runtime) || ['constructor', 'prototype', '__proto__'].includes(runtime)) throw new Error('Invalid CLI');
    out[runtime] = normalizeOverrides(runtime, values);
  }
  return out;
}

function resolveOptions(runtime: string, defaults: Record<string, unknown> | null | undefined = {}, overrides: unknown = {}): Record<string, unknown> {
  const clean = normalizeOverrides(runtime, overrides);
  const out: Record<string, unknown> = {};
  for (const field of fieldsFor(runtime)) {
    let value = own(clean, field.key) ? clean[field.key] : defaults?.[field.key];
    // Null means a CLI's own default for selects/text, and off for toggles.
    if (value === undefined) value = field.default;
    if (value === null && field.type !== 'permission') value = field.type === 'boolean' ? false : '';
    out[field.key] = value;
  }
  return normalizeOverrides(runtime, out);
}

export type { Choice, Field };

export { PERMISSION_MODES, CODEX_SANDBOX_MODES, CODEX_APPROVAL_POLICIES, CLAUDE_EFFORTS, CODEX_EFFORTS, FIELDS, COMMON_FIELDS, fieldsFor, fieldsBehindMore, normalizeOverrides, normalizeByCli, resolveOptions, own };
