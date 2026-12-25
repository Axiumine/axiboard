// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings page's form (the markup settings-panel.js draws): the search
// box and the tabs, then the Application, Agents, Editor, Node Knowledge and
// Prompt improver panes for the global settings, or the Agents sections alone
// for a folder. Same ids, classes, attributes, text and order as the legacy
// page; settings-panel.js's behaviour (behaviour.ts) works on what it draws.
import { ClaudeSection } from './ClaudeSection';
import { DatabaseSection } from './DatabaseSection';
import { ExternalAppsSection } from './ExternalAppsSection';
import * as React from 'react';
import * as SessionConfig from '../../../../shared/src/session-config';
import * as SettingsModel from '../../../../shared/src/settings-model';
import * as AppThemes from '../../../../shared/src/app-themes';
import { EditorSection, ImproverSection, KnowledgeSection } from './sections';
import { InstallationSection } from './InstallationSection';
import { InstallersSection } from './InstallersSection';
import { ShortcutsSection } from './ShortcutsSection';
import { UpdateField } from './UpdateField';
import { VoiceSection } from './VoiceSection';
import { WhoWorksSection } from './WhoWorksSection';
import { FieldNote as SavedNote } from './FieldNote';
import { FieldState } from './field-state';
import type { SectionStores } from './sections';
import { present } from '../../../common/present';
import { fieldsOf } from '../../../common/unknown-values';

export const FIRST_TAB = 'application';

/** What a field shows when neither the settings nor the app's defaults have a value. */
export const FALLBACKS: Record<string, unknown> = {
  permissionMode: '', worktree: false, worktreeName: '', chrome: false, addDirs: '',
  codexSandbox: '', codexApproval: '', codexModel: '', preLaunchCmd: '',
  visibleSessionCount: 10, sessionMaxAgeDays: 3, navBackDepth: 20, appTheme: 'axiboard', uiFont: 'default', codeFont: 'default', mcpEmulation: true, ideBasePort: 49746, shellProfile: 'auto',
  desktopNotifications: true,
  agentSessions: true, agentSessionsMaxChildren: 6, agentSessionsMaxDepth: 2, agentSessionsMaxRunning: 10, agentSessionsQuotaPercent: 0,
  agentSessionsRead: 'squad', agentSessionsGuard: false, agentSessionsForbid: '',
};

export type Settings = Record<string, unknown>;
export type Harness = { id: string; label: string; enabled: boolean };
export type ShellProfile = { id: string; name: string };

type Accent = { DEFAULT: string; PRESETS: { color: string; label: string }[]; normalize(c: unknown): string };

/** What the page is drawn from, as openSettingsViewer gathers it. */
export type FormData = {
  isProject: boolean;
  current: Settings;
  globalSettings: Settings;
  appDefaults: Settings;
  harnesses: Harness[];
  shellProfiles: ShellProfile[];
  accent: Accent | null;
};

const set = (v: unknown) => v !== undefined && v !== null;

export function valuesOf(d: FormData) {
  const inheritedValue = (name: string) => (set(d.globalSettings[name]) ? d.globalSettings[name] : set(d.appDefaults[name]) ? d.appDefaults[name] : FALLBACKS[name]);
  const usesGlobal = (name: string) => d.isProject && !set(d.current[name]);
  const fieldValue = (name: string) => {
    if (usesGlobal(name)) return inheritedValue(name);
    if (set(d.current[name])) return d.current[name];
    return set(d.appDefaults[name]) ? d.appDefaults[name] : FALLBACKS[name];
  };
  return { inheritedValue, usesGlobal, fieldValue };
}

/** Whether the accent colour is on the page with the theme `id`: only the app's own look takes it. */
export const accentShown = (id: unknown) => SettingsModel.isFieldShown(present(SettingsModel.FIELDS.find(f => f.key === 'accentColor'), 'accent setting'), { appTheme: id });

type Ctx = ReturnType<typeof valuesOf> & { d: FormData; fields: FieldState };
const C = React.createContext<Ctx | null>(null);
const useCtx = () => present(React.useContext(C), 'settings of the form');

/** A select whose option `value` carries `selected` as the legacy markup did (only when it matches). */
const selectedValue = (values: string[], value: unknown) => values.find(v => v === value);

function UseGlobal({ field }: { field: string }) {
  const { d, usesGlobal } = useCtx();
  if (!d.isProject) return null;
  return <label className="settings-use-global"><input type="checkbox" data-field={field} className="use-global-cb" defaultChecked={usesGlobal(field)} />{' Use global default'}</label>;
}

function FieldNote({ slot }: Readonly<{ slot: string }>) {
  return <SavedNote fields={useCtx().fields} slot={slot} />;
}

/** The notice under a field's description. */
function FieldNotice({ slot }: { slot: string }) {
  const { fields } = useCtx();
  const text = React.useSyncExternalStore(fields.subscribe, () => fields.noticeOf(slot));
  return text === undefined ? null : <div className="settings-notice">{text}</div>;
}

/** A field with the "Use global default" box of a folder's page. `slot` names where its note and notice go (the setting's key); `whyOff`: it is not for this computer yet. */
function Field({ name, slot, label, wide, description, whyOff, children }: { name?: string; slot?: string; label: string; wide?: boolean; description: React.ReactNode; whyOff?: unknown; children: React.ReactNode }) {
  const where = slot ?? name ?? label;
  return (
    <div className={`settings-field${wide ? ' settings-field-wide' : ''}`}>
      <div className="settings-field-info">
        {name !== undefined
          ? <div className="settings-field-header"><span className="settings-label">{label}</span><FieldNote slot={where} /><UseGlobal field={name} /></div>
          : <><span className="settings-label">{label}</span><FieldNote slot={where} /></>}
        <div className="settings-description">{description}</div>
        {typeof whyOff === 'string' && <div className="settings-notice">{whyOff}</div>}
        <FieldNotice slot={where} />
      </div>
      <div className="settings-field-control">{children}</div>
    </div>
  );
}

/** A CLI's row: when it is the last one on, its toggle is locked and its description says so (the description it had stays in data-original-text, as the legacy page kept it). */
function HarnessRow({ harness }: { harness: Harness }) {
  const { fields } = useCtx();
  const locked = React.useSyncExternalStore(fields.subscribe, () => fields.isLocked(harness.id));
  const original = `Scan for <code>${harness.id}</code> sessions, show them, and offer it when starting one`;
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">{harness.label}</span>
        <FieldNote slot={`harness:${harness.id}`} />
        {locked
          ? <div className="settings-description" data-original-text={original}>Kept on — at least one CLI must stay enabled</div>
          : <div className="settings-description">Scan for <code>{harness.id}</code> sessions, show them, and offer it when starting one</div>}
        <FieldNotice slot={`harness:${harness.id}`} />
      </div>
      <div className="settings-field-control">
        <Toggle className="sv-harness-toggle" on={harness.enabled} disabled={locked} data={{ 'data-harness': harness.id }} />
      </div>
    </div>
  );
}

function Toggle({ id, on, disabled, className, data }: { id?: string; on: boolean; disabled?: boolean; className?: string; data?: Record<string, string> }) {
  return <label className="settings-toggle"><input type="checkbox" id={id} className={className} defaultChecked={on} disabled={disabled} {...data} /><span className="settings-toggle-slider"></span></label>;
}

/** Sessions that start sessions: whether they may, how far, and what they may read of each other. A folder sets only the first. */
function AgentSessionsSection() {
  const { d, fieldValue, usesGlobal } = useCtx();
  return (
    <div className="settings-section">
      <div className="settings-section-title">Sessions started by sessions</div>
      <Field name="agentSessions" label="Let sessions start other sessions" description="Sessions get Axiboard's tools to start sessions in your projects, read them and message them.">
        <Toggle id="sv-agent-sessions" on={!!fieldValue('agentSessions')} disabled={usesGlobal('agentSessions')} />
      </Field>
      {d.isProject ? null : (
        <>
          <Field slot="agentSessionsMaxChildren" label="Most sessions one session can start" description="Counts every session it has started, including those that have ended.">
            <input type="number" className="settings-input settings-input-compact" id="sv-agent-sessions-max-children" min="1" max="1000" defaultValue={String(fieldValue('agentSessionsMaxChildren'))} />
          </Field>
          <Field slot="agentSessionsMaxDepth" label="Most levels of sessions started by sessions" description="With 1, a session started by another session cannot start more.">
            <input type="number" className="settings-input settings-input-compact" id="sv-agent-sessions-max-depth" min="1" max="1000" defaultValue={String(fieldValue('agentSessionsMaxDepth'))} />
          </Field>
          <Field slot="agentSessionsMaxRunning" label="Most sessions started by sessions running at once" description="Across all projects. Sessions you start yourself do not count.">
            <input type="number" className="settings-input settings-input-compact" id="sv-agent-sessions-max-running" min="1" max="1000" defaultValue={String(fieldValue('agentSessionsMaxRunning'))} />
          </Field>
          <Field slot="agentSessionsQuotaPercent" label="Usage at which sessions start no more sessions (%)" description="Percent of the 5-hour or weekly limit of the account the new session would use. 0 turns this off. Sessions you start yourself are never held.">
            <input type="number" className="settings-input settings-input-compact" id="sv-agent-sessions-quota" min="0" max="100" defaultValue={String(fieldValue('agentSessionsQuotaPercent'))} />
          </Field>
          <Field slot="agentSessionsRead" label="What sessions can read of other sessions" description="What was said in them, and what their agents tell you. A session always sees the names and the state of those of its project.">
            <select className="settings-select" id="sv-agent-sessions-read" defaultValue={selectedValue(SettingsModel.SESSION_READ_CHOICES.map(c => String(c.value)), fieldValue('agentSessionsRead'))}>
              {SettingsModel.SESSION_READ_CHOICES.map(c => <option key={String(c.value)} value={String(c.value)}>{c.label}</option>)}
            </select>
          </Field>
          <Field slot="agentSessionsGuard" label="Hold dangerous commands in Claude sessions started by sessions" description="Checks the shell commands (Bash and PowerShell) of Claude sessions only. Codex and OpenCode sessions started by sessions are not checked.">
            <Toggle id="sv-agent-sessions-guard" on={!!fieldValue('agentSessionsGuard')} />
          </Field>
          <Field slot="agentSessionsForbid" label="Commands to hold (one regular expression per line; empty for the built-in list)" wide description="Start an exception with !, a comment with #.">
            <textarea className="settings-input sv-rules" id="sv-agent-sessions-forbid" rows={6} maxLength={8000} spellCheck={false} defaultValue={String(fieldValue('agentSessionsForbid') ?? '')}></textarea>
          </Field>
        </>
      )}
    </div>
  );
}

/** Which CLIs there are, and which of them does what: the second for the global settings only. */
function CliSections() {
  const { d, fields } = useCtx();
  return (
    <>
      {d.harnesses.length ? (
        <div className="settings-section">
          <div className="settings-section-title">CLI Agents</div>
          {d.harnesses.map(h => <HarnessRow key={h.id} harness={h} />)}
        </div>
      ) : null}
      {d.isProject ? null : <WhoWorksSection settings={d.current} harnesses={d.harnesses} fields={fields} />}
    </>
  );
}

function AgentsSections() {
  const { fieldValue, usesGlobal } = useCtx();
  const off = (name: string) => usesGlobal(name);
  const str = (name: string) => String(fieldValue(name) ?? '');
  const modes: readonly { value: string | null; label: string }[] = SessionConfig.PERMISSION_MODES;
  const sandbox = SessionConfig.CODEX_SANDBOX_MODES.map(m => ({ value: String(m.value), label: m.label }));
  const approval = SessionConfig.CODEX_APPROVAL_POLICIES.map(m => ({ value: String(m.value), label: m.label }));
  return (
    <>
      <CliSections />

      <div className="settings-section">
        <div className="settings-section-title">Claude CLI Options</div>
        <Field name="permissionMode" label="Permission Mode" description={<>Permission mode passed to the <code>claude</code> command</>}>
          <select className="settings-select" id="sv-perm-mode" disabled={off('permissionMode')} defaultValue={selectedValue(modes.filter(m => m.value !== null).map(m => String(m.value)), fieldValue('permissionMode'))}>
            {modes.map(m => (m.value === null
              ? <option key="" value="">Default (none)</option>
              : <option key={m.value} value={m.value}>{m.label}</option>))}
          </select>
        </Field>
        <Field name="worktree" label="Worktree" description="Enable worktree for new sessions">
          <Toggle id="sv-worktree" on={!!fieldValue('worktree')} disabled={off('worktree')} />
        </Field>
        <Field name="worktreeName" label="Worktree Name" description="Custom name for worktree branches">
          <input type="text" className="settings-input" id="sv-worktree-name" placeholder="auto" defaultValue={str('worktreeName')} disabled={off('worktreeName')} style={{ width: '140px' }} />
        </Field>
        <Field name="chrome" label="Chrome" description="Enable Chrome browser automation">
          <Toggle id="sv-chrome" on={!!fieldValue('chrome')} disabled={off('chrome')} />
        </Field>
        <Field name="addDirs" label="Additional Directories" wide description="Extra directories to include in Claude sessions">
          <input type="text" className="settings-input" id="sv-add-dirs" placeholder="/path/to/dir1, /path/to/dir2" defaultValue={str('addDirs')} disabled={off('addDirs')} />
        </Field>
      </div>

      <div className="settings-section">
        <div className="settings-section-title">Codex CLI Options</div>
        <Field name="codexSandbox" label="Sandbox" description={<>What <code>codex</code> is allowed to touch. Leave on Default to use codex's own config.</>}>
          <select className="settings-select" id="sv-codex-sandbox" disabled={off('codexSandbox')} defaultValue={selectedValue(sandbox.map(m => m.value), fieldValue('codexSandbox'))}>
            {sandbox.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </Field>
        <Field name="codexApproval" label="Approval" description="When codex stops to ask before running a command">
          <select className="settings-select" id="sv-codex-approval" disabled={off('codexApproval')} defaultValue={selectedValue(approval.map(m => m.value), fieldValue('codexApproval'))}>
            {approval.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </Field>
        <Field name="codexModel" label="Model" description={<>Passed as <code>--model</code>; blank uses codex's default</>}>
          <input type="text" className="settings-input" id="sv-codex-model" placeholder="default" defaultValue={str('codexModel')} disabled={off('codexModel')} style={{ width: '140px' }} />
        </Field>
      </div>

      <div className="settings-section">
        <div className="settings-section-title">Session Launch</div>
        <Field name="preLaunchCmd" label="Pre-launch Command" wide description={'Prepended to the claude command (e.g. "aws-vault exec profile --")'}>
          <input type="text" className="settings-input" id="sv-pre-launch" placeholder="e.g. aws-vault exec profile --" defaultValue={str('preLaunchCmd')} disabled={off('preLaunchCmd')} />
        </Field>
      </div>

      <AgentSessionsSection />
    </>
  );
}

function ApplicationSections({ repositoryUrl }: { repositoryUrl: string }) {
  const { d, fieldValue } = useCtx();
  const appThemeValue = String(d.current.appTheme || FALLBACKS.appTheme);
  const themes = AppThemes.listAppThemes();
  const allThemeIds = [AppThemes.DEFAULT_THEME_ID, ...themes.map(t => t.id)];
  const accent = d.accent;
  const accentValue = accent ? accent.normalize(d.current.accentColor) : '#8088ff';
  const font = (key: 'uiFont' | 'codeFont') => String(d.current[key] || FALLBACKS[key]);
  const shellProfileValue = fieldValue('shellProfile');
  const terminalEngineValue = d.current.terminalEngine === 'inside' ? 'inside' : 'hc';
  const projectsRootValue = typeof d.current.projectsRoot === 'string' ? d.current.projectsRoot : '';
  const group = (category: string, label: string) => (
    <optgroup label={label}>{themes.filter(t => t.category === category).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
  );
  return (
    <>
      <div className="settings-section">
        <div className="settings-section-title">Application</div>
        <Field slot="appTheme" label="Theme" description="Color theme of the whole app, terminals included, in every window: the app’s own look, or a theme. It changes as you choose it.">
          <select className="settings-select" id="sv-app-theme" defaultValue={selectedValue(allThemeIds, appThemeValue)}>
            <option value={AppThemes.DEFAULT_THEME_ID}>{AppThemes.DEFAULT_THEME_NAME}</option>
            {group('builtin', 'Built-in')}
            {group('community', 'Community')}
          </select>
        </Field>
        {accent ? (
          <div className="settings-field settings-field-wide" id="sv-accent-field" hidden={!accentShown(appThemeValue)}>
            <div className="settings-field-info">
              <span className="settings-label">Accent Color</span>
              <FieldNote slot="accentColor" />
              <div className="settings-description">The color of buttons, selections, active tabs and highlights across the app, in every window. It changes as you pick it. Only the Axiboard theme takes it: the others have their own.</div>
              <FieldNotice slot="accentColor" />
            </div>
            <div className="settings-field-control sv-accent" role="group" aria-label="Accent color">
              {accent.PRESETS.map(p => (
                <button key={p.color} type="button" className={`sv-accent-swatch${accentValue === p.color ? ' on' : ''}`} data-accent={p.color} style={{ ['--swatch' as string]: p.color }} title={p.label} aria-label={p.label} aria-pressed={accentValue === p.color}></button>
              ))}
              <label className="sv-accent-custom" title="Any color"><input type="color" id="sv-accent-color" defaultValue={accentValue} aria-label="Custom accent color" /><span>Custom</span></label>
            </div>
          </div>
        ) : null}
        <Field slot="uiFont" label="Interface Font" description="The font of the app’s text, in every window, terminals apart. It changes as you choose it.">
          <select className="settings-select" id="sv-ui-font" defaultValue={selectedValue(SettingsModel.UI_FONT_CHOICES.map(c => String(c.value)), font('uiFont'))}>
            {SettingsModel.UI_FONT_CHOICES.map(c => <option key={String(c.value)} value={String(c.value)}>{c.label}</option>)}
          </select>
        </Field>
        <Field slot="codeFont" label="Code Font" description="The fixed-width font of editors, diffs, code and logs, in every window, terminals apart. It changes as you choose it.">
          <select className="settings-select" id="sv-code-font" defaultValue={selectedValue(SettingsModel.CODE_FONT_CHOICES.map(c => String(c.value)), font('codeFont'))}>
            {SettingsModel.CODE_FONT_CHOICES.map(c => <option key={String(c.value)} value={String(c.value)}>{c.label}</option>)}
          </select>
        </Field>
        <Field slot="shellProfile" label="Shell Profile" description="Shell used for terminal and Claude sessions. Changes take effect for new sessions only.">
          <select className="settings-select" id="sv-shell-profile" defaultValue={selectedValue(['auto', ...d.shellProfiles.map(p => p.id)], shellProfileValue)}>
            <option value="auto">Auto (detect)</option>
            {d.shellProfiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field slot="visibleSessionCount" label="Max Visible Sessions" description="Show up to this many sessions per folder or project track before collapsing the rest">
          <input type="number" className="settings-input settings-input-compact" id="sv-visible-count" min="1" max="100" defaultValue={String(fieldValue('visibleSessionCount'))} />
        </Field>
        <Field slot="sessionMaxAgeDays" label="Session Max Age (days)" description={'Sessions older than this are hidden behind "+N older" even if under the count limit'}>
          <input type="number" className="settings-input settings-input-compact" id="sv-max-age" min="1" max="365" defaultValue={String(fieldValue('sessionMaxAgeDays'))} />
        </Field>
        <Field slot="navBackDepth" label="Mouse Back Button Steps" description="How many screens the mouse back button goes back through, with the pointer to the right of the sidebar. 0 turns it off">
          <input type="number" className="settings-input settings-input-compact" id="sv-nav-back-depth" min="0" max="200" defaultValue={String(fieldValue('navBackDepth'))} />
        </Field>
        <Field slot="terminalEngine" label="Terminal Engine" description={<>Where sessions run. In herdr-core they keep running when Axiboard quits, and only Stop (or Quit and Stop All Sessions) ends them. Takes effect at the next start. <span id="sv-terminal-engine-status"></span></>}>
          <select className="settings-select" id="sv-terminal-engine" defaultValue={terminalEngineValue}>
            <option value="hc">herdr-core (keep running)</option>
            <option value="inside">Inside Axiboard</option>
          </select>
        </Field>
        <Field slot="projectsRoot" label="Projects Folder" description="Where new projects are created. Existing projects stay where they are.">
          <input type="text" className="settings-input" id="sv-projects-root" placeholder="~/Axiboard" defaultValue={projectsRootValue} spellCheck={false} />
        </Field>
        <Field label="Project Templates" description={<>One folder per template, each with a <code>template.json</code> and the files a new project starts with. Add a folder to add a template. <span id="sv-templates-dir"></span></>}>
          <button className="settings-check-updates-btn" id="sv-open-templates" type="button">Open Folder</button>
        </Field>
        <Field slot="mcpEmulation" label="IDE Emulation" description="Emulate an IDE so Claude can open files and diffs in a side panel. Disable to use your own IDE instead. Changes take effect for new sessions only.">
          <Toggle id="sv-mcp-emulation" on={!!fieldValue('mcpEmulation')} />
        </Field>
        <Field slot="ideBasePort" label="IDE Port" description="The first port of the IDE servers that Claude connects to: each session takes the first free one from here and keeps it while Axiboard restarts. Changes take effect for new sessions only.">
          <input type="number" className="settings-input settings-input-compact" id="sv-ide-base-port" min="1024" max="65535" defaultValue={String(fieldValue('ideBasePort'))} />
        </Field>
      </div>
      <AboutSections repositoryUrl={repositoryUrl} />
    </>
  );
}

/** What is about Axiboard itself: its licences and versions, its database, how to support it. */
function AboutSections({ repositoryUrl }: Readonly<{ repositoryUrl: string }>) {
  return (
    <>
      <div className="settings-section">
        <div className="settings-section-title">About &amp; licenses</div>
        <Field label="Licenses" description="The licence of Axiboard and of the software it ships.">
          <button className="settings-check-updates-btn" id="sv-licenses-btn" type="button">View Licenses</button>
        </Field>
      </div>

      <InstallationSection />

      <div className="settings-section">
        <div className="settings-section-title">Updates</div>
        <UpdateField />
        <Field label="Source code" description="Axiboard on GitHub: the code, the releases and the issues.">
          <button className="settings-check-updates-btn" id="sv-github-btn" title={repositoryUrl}>Open on GitHub</button>
        </Field>
      </div>

      <DatabaseSection />

      <div className="settings-section">
        <div className="settings-section-title">Support</div>
        <div className="settings-donate" id="sv-donate"></div>
      </div>
    </>
  );
}

/** The control of a setting drawn from the catalog: sv-notify-agents for notifyAgents. */
const controlId = (key: string): string => 'sv-' + key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());

/** A tab of switches and numbers (Notifications, Features), as the shared catalog lists them. */
function CatalogSections({ tab }: Readonly<{ tab: 'notifications' | 'features' }>) {
  const { fieldValue, d: { appDefaults } } = useCtx();
  const notHere = fieldsOf(appDefaults.notHere);
  const fields = SettingsModel.FIELDS.filter(field => field.tab === tab);
  return (
    <>
      {[...new Set(fields.map(field => field.section))].map(section => (
        <div key={section} className="settings-section">
          <div className="settings-section-title">{section}</div>
          {fields.filter(field => field.section === section).map(({ key, kind, label, help, min, max, default: usual }) => (
            <Field key={key} slot={key} label={label} description={help} whyOff={notHere[key]}>
              {kind === 'bool'
                ? <Toggle id={controlId(key)} on={!notHere[key] && !!(fieldValue(key) ?? usual)} disabled={!!notHere[key]} />
                : <input type="number" className="settings-input settings-input-compact" id={controlId(key)} min={min} max={max} defaultValue={String(fieldValue(key) ?? usual)} />}
            </Field>
          ))}
        </div>
      ))}
    </>
  );
}

// The phone's Settings have the shared tabs; these three more are the desktop's alone.
const TABS = [...SettingsModel.DESKTOP_TABS.slice(0, 1), { key: 'claude', label: 'Claude Code' }, ...SettingsModel.DESKTOP_TABS.slice(1), { key: 'installers', label: 'Installers' }, { key: 'shortcuts', label: 'Shortcuts' }];

function TabBar() {
  return (
    <div className="settings-tabs" role="tablist" aria-label="Settings">
      {TABS.map(t => {
        const on = t.key === FIRST_TAB;
        return <button key={t.key} type="button" className={`settings-tab${on ? ' active' : ''}`} role="tab" id={`sv-tab-${t.key}`} data-tab={t.key} aria-controls={`sv-pane-${t.key}`} aria-selected={on} tabIndex={on ? 0 : -1}>{t.label}</button>;
      })}
    </div>
  );
}

/** The whole page, drawn once per open (the legacy view's innerHTML). */
export function SettingsForm({ data, repositoryUrl, stores, fields }: { data: FormData; repositoryUrl: string; stores: SectionStores; fields?: FieldState }): React.ReactElement {
  // The panel hands in the state its behaviour sets; drawn alone, the form has a state of its own.
  const [own] = React.useState(() => new FieldState());
  const ctx = { ...valuesOf(data), d: data, fields: fields ?? own };
  const isProject = data.isProject;
  return (
    <C.Provider value={ctx}>
      <div className="settings-form">
        <div className="settings-head">
          <input type="search" className="settings-input settings-search-input" id="sv-search" placeholder="Search settings" aria-label="Search settings" autoComplete="off" spellCheck={false} />
          {isProject ? null : <TabBar />}
        </div>
        <div className="settings-search-status" role="status"></div>
        <div className="settings-search-results" hidden></div>
        {isProject ? <AgentsSections /> : (
          <>
            <div className="settings-pane" data-tab="application" id="sv-pane-application" role="tabpanel" aria-labelledby="sv-tab-application"><ApplicationSections repositoryUrl={repositoryUrl} /></div>
            <div className="settings-pane" data-tab="claude" id="sv-pane-claude" role="tabpanel" aria-labelledby="sv-tab-claude" hidden><ClaudeSection /></div>
            <div className="settings-pane" data-tab="notifications" id="sv-pane-notifications" role="tabpanel" aria-labelledby="sv-tab-notifications" hidden><CatalogSections tab="notifications" /></div>
            <div className="settings-pane" data-tab="features" id="sv-pane-features" role="tabpanel" aria-labelledby="sv-tab-features" hidden><CatalogSections tab="features" /></div>
            <div className="settings-pane" data-tab="agents" id="sv-pane-agents" role="tabpanel" aria-labelledby="sv-tab-agents" hidden><AgentsSections /><ExternalAppsSection /></div>
            <div className="settings-pane" data-tab="voice" id="sv-pane-voice" role="tabpanel" aria-labelledby="sv-tab-voice" hidden><VoiceSection settings={data.current} fields={ctx.fields} /></div>
            <div className="settings-pane" data-tab="editor" id="sv-pane-editor" role="tabpanel" aria-labelledby="sv-tab-editor" hidden>
              <EditorSection />
            </div>
            <div className="settings-pane" data-tab="knowledge" id="sv-pane-knowledge" role="tabpanel" aria-labelledby="sv-tab-knowledge" hidden>
              <KnowledgeSection store={stores.knowledge} />
            </div>
            <div className="settings-pane" data-tab="improver" id="sv-pane-improver" role="tabpanel" aria-labelledby="sv-tab-improver" hidden>
              <ImproverSection store={stores.improver} />
            </div>
            <div className="settings-pane" data-tab="installers" id="sv-pane-installers" role="tabpanel" aria-labelledby="sv-tab-installers" hidden><InstallersSection /></div>
            <div className="settings-pane" data-tab="shortcuts" id="sv-pane-shortcuts" role="tabpanel" aria-labelledby="sv-tab-shortcuts" hidden><ShortcutsSection /></div>
          </>
        )}
        <div className="settings-btn-row">
          <button type="button" className="settings-close-btn" id="sv-close-btn">Close</button>
          {isProject ? <button type="button" className="settings-remove-btn" id="sv-remove-btn">Hide Folder</button> : null}
        </div>
      </div>
    </C.Provider>
  );
}
