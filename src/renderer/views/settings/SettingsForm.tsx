// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings page's form (the markup settings-panel.js draws): the search
// box and the tabs, then the Application, CLIs, Editor, Node Knowledge and
// Prompt improver panes for the global settings, or the CLIs sections alone
// for a folder. Same ids, classes, attributes, text and order as the legacy
// page; settings-panel.js's behaviour (behaviour.ts) works on what it draws.
import { AgentsSections } from './AgentsSections';
import { AgentsSquadsSection } from './AgentsSquadsSection';
import { ClaudeSection } from './ClaudeSection';
import { DatabaseSection } from './DatabaseSection';
import { ExternalAppsSection } from './ExternalAppsSection';
import * as React from 'react';
import { SQUADS_WORDS } from '../../../../shared/src/agents-squads-text';
import * as SettingsModel from '../../../../shared/src/settings-model';
import * as AppThemes from '../../../../shared/src/app-themes';
import { EditorSection, ImproverSection, KnowledgeSection } from './sections';
import { openFirstSteps } from '../onboarding/open';
import { InstallationSection } from './InstallationSection';
import { InstallersSection } from './InstallersSection';
import { ScreenPhones } from './ScreenPhones';
import { ShortcutsSection } from './ShortcutsSection';
import { UpdateField } from './UpdateField';
import { VoiceSection } from './VoiceSection';
import { Field, FieldNote, FieldNotice, FormContext, Toggle, selectedValue, useCtx } from './fields';
import { FieldState } from './field-state';
import type { SectionStores } from './sections';
import { present } from '../../../common/present';
import { fieldsOf } from '../../../common/unknown-values';

export const FIRST_TAB = 'application';

/** What a field shows when neither the settings nor the app's defaults have a value. */
export const FALLBACKS: Record<string, unknown> = {
  permissionMode: '',
  worktree: false,
  worktreeName: '',
  chrome: false,
  addDirs: '',
  codexSandbox: '',
  codexApproval: '',
  codexModel: '',
  preLaunchCmd: '',
  visibleSessionCount: 10,
  sessionMaxAgeDays: 3,
  sidebarMessageCount: true,
  navBackDepth: 20,
  appTheme: 'axiboard',
  uiFont: 'default',
  codeFont: 'default',
  mcpEmulation: true,
  ideBasePort: 49746,
  shellProfile: 'auto',
  desktopNotifications: true,
  agentSessions: true,
  agentSessionsMaxChildren: 6,
  agentSessionsMaxDepth: 2,
  agentSessionsMaxRunning: 10,
  agentSessionsQuotaPercent: 0,
  agentSessionsRead: 'squad',
  agentSessionsGuard: false,
  agentSessionsForbid: '',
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
  const appValue = (name: string) => (set(d.appDefaults[name]) ? d.appDefaults[name] : FALLBACKS[name]);
  const inheritedValue = (name: string) => (set(d.globalSettings[name]) ? d.globalSettings[name] : appValue(name));
  const usesGlobal = (name: string) => d.isProject && !set(d.current[name]);
  const fieldValue = (name: string) => {
    if (usesGlobal(name)) return inheritedValue(name);
    return set(d.current[name]) ? d.current[name] : appValue(name);
  };
  return { inheritedValue, usesGlobal, fieldValue };
}

/** Whether the accent colour is on the page with the theme `id`: only the app's own look takes it. */
export const accentShown = (id: unknown) =>
  SettingsModel.isFieldShown(
    present(
      SettingsModel.FIELDS.find((f) => f.key === 'accentColor'),
      'accent setting',
    ),
    { appTheme: id },
  );

/** The theme, and the accent colour of the app's own look. */
function ThemeFields() {
  const { d } = useCtx();
  const appThemeValue = String(d.current.appTheme || FALLBACKS.appTheme);
  const themes = AppThemes.listAppThemes();
  const allThemeIds = [AppThemes.DEFAULT_THEME_ID, ...themes.map((t) => t.id)];
  const accent = d.accent;
  const accentValue = accent ? accent.normalize(d.current.accentColor) : '#8088ff';
  const group = (category: string, label: string) => (
    <optgroup label={label}>
      {themes
        .filter((t) => t.category === category)
        .map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
    </optgroup>
  );
  return (
    <>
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
            {accent.PRESETS.map((p) => (
              <button key={p.color} type="button" className={`sv-accent-swatch${accentValue === p.color ? ' on' : ''}`} data-accent={p.color} style={{ ['--swatch' as string]: p.color }} title={p.label} aria-label={p.label} aria-pressed={accentValue === p.color}></button>
            ))}
            <label className="sv-accent-custom" title="Any color">
              <input type="color" id="sv-accent-color" defaultValue={accentValue} aria-label="Custom accent color" />
              <span>Custom</span>
            </label>
          </div>
        </div>
      ) : null}
    </>
  );
}

function FontFields() {
  const { d } = useCtx();
  const font = (key: 'uiFont' | 'codeFont') => String(d.current[key] || FALLBACKS[key]);
  return (
    <>
      <Field slot="uiFont" label="Interface Font" description="The font of the app’s text, in every window, terminals apart. It changes as you choose it.">
        <select
          className="settings-select"
          id="sv-ui-font"
          defaultValue={selectedValue(
            SettingsModel.UI_FONT_CHOICES.map((c) => String(c.value)),
            font('uiFont'),
          )}
        >
          {SettingsModel.UI_FONT_CHOICES.map((c) => (
            <option key={String(c.value)} value={String(c.value)}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
      <Field slot="codeFont" label="Code Font" description="The fixed-width font of editors, diffs, code and logs, in every window, terminals apart. It changes as you choose it.">
        <select
          className="settings-select"
          id="sv-code-font"
          defaultValue={selectedValue(
            SettingsModel.CODE_FONT_CHOICES.map((c) => String(c.value)),
            font('codeFont'),
          )}
        >
          {SettingsModel.CODE_FONT_CHOICES.map((c) => (
            <option key={String(c.value)} value={String(c.value)}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}

/** The shell, how many sessions are listed, and how far the back button goes. */
function ListFields() {
  const { d, fieldValue } = useCtx();
  const shellProfileValue = fieldValue('shellProfile');
  return (
    <>
      <Field slot="shellProfile" label="Shell Profile" description="Shell used for terminal and Claude sessions. Changes take effect for new sessions only.">
        <select className="settings-select" id="sv-shell-profile" defaultValue={selectedValue(['auto', ...d.shellProfiles.map((p) => p.id)], shellProfileValue)}>
          <option value="auto">Auto (detect)</option>
          {d.shellProfiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <Field slot="visibleSessionCount" label="Max Visible Sessions" description="Show up to this many sessions per folder or project track before collapsing the rest">
        <input type="number" className="settings-input settings-input-compact" id="sv-visible-count" min="1" max="100" defaultValue={String(fieldValue('visibleSessionCount'))} />
      </Field>
      <Field slot="sessionMaxAgeDays" label="Session Max Age (days)" description={'Sessions older than this are hidden behind "+N older" even if under the count limit'}>
        <input type="number" className="settings-input settings-input-compact" id="sv-max-age" min="1" max="365" defaultValue={String(fieldValue('sessionMaxAgeDays'))} />
      </Field>
      <Field slot="sidebarMessageCount" label="Message Count in Sidebar" description="Show the number of messages of each session in the sidebar.">
        <Toggle id="sv-sidebar-message-count" on={!!fieldValue('sidebarMessageCount')} />
      </Field>
      <Field slot="navBackDepth" label="Mouse Back Button Steps" description="How many screens the mouse back button goes back through, with the pointer to the right of the sidebar. 0 turns it off">
        <input type="number" className="settings-input settings-input-compact" id="sv-nav-back-depth" min="0" max="200" defaultValue={String(fieldValue('navBackDepth'))} />
      </Field>
    </>
  );
}

/** Where sessions run and projects are made, the templates and the IDE emulation. */
function EngineFields() {
  const { d, fieldValue } = useCtx();
  const terminalEngineValue = d.current.terminalEngine === 'inside' ? 'inside' : 'hc';
  const projectsRootValue = typeof d.current.projectsRoot === 'string' ? d.current.projectsRoot : '';
  return (
    <>
      <Field
        slot="terminalEngine"
        label="Terminal Engine"
        description={
          <>
            Where sessions run. In herdr-core they keep running when Axiboard quits, and only Stop (or Quit and Stop All Sessions) ends them. Takes effect at the next start. <span id="sv-terminal-engine-status"></span>
          </>
        }
      >
        <select className="settings-select" id="sv-terminal-engine" defaultValue={terminalEngineValue}>
          <option value="hc">herdr-core (keep running)</option>
          <option value="inside">Inside Axiboard</option>
        </select>
      </Field>
      <Field slot="projectsRoot" label="Projects Folder" description="Where new projects are created. Existing projects stay where they are.">
        <input type="text" className="settings-input" id="sv-projects-root" placeholder="~/Axiboard" defaultValue={projectsRootValue} spellCheck={false} />
      </Field>
      <Field
        label="Project Templates"
        description={
          <>
            One folder per template, each with a <code>template.json</code> and the files a new project starts with. Add a folder to add a template. <span id="sv-templates-dir"></span>
          </>
        }
      >
        <button className="settings-check-updates-btn" id="sv-open-templates" type="button">
          Open Folder
        </button>
      </Field>
      <Field slot="mcpEmulation" label="IDE Emulation" description="Emulate an IDE so Claude can open files and diffs in a side panel. Disable to use your own IDE instead. Changes take effect for new sessions only.">
        <Toggle id="sv-mcp-emulation" on={!!fieldValue('mcpEmulation')} />
      </Field>
      <Field slot="ideBasePort" label="IDE Port" description="The first port of the IDE servers that Claude connects to: each session takes the first free one from here and keeps it while Axiboard restarts. Changes take effect for new sessions only.">
        <input type="number" className="settings-input settings-input-compact" id="sv-ide-base-port" min="1024" max="65535" defaultValue={String(fieldValue('ideBasePort'))} />
      </Field>
    </>
  );
}

/** The first steps in the app, for who closed them or wants them again. */
function FirstStepsField() {
  return (
    <Field label="Set up Axiboard" description="Agents, permissions, voice, notifications, phone and a first project, one step at a time.">
      <button
        type="button"
        className="settings-check-updates-btn"
        id="sv-first-steps-btn"
        onClick={() => {
          void openFirstSteps('all');
        }}
      >
        Open
      </button>
    </Field>
  );
}

function ApplicationSections({ repositoryUrl }: Readonly<{ repositoryUrl: string }>) {
  return (
    <>
      <div className="settings-section">
        <div className="settings-section-title">Application</div>
        <ThemeFields />
        <FontFields />
        <ListFields />
        <EngineFields />
        <FirstStepsField />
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
          <button className="settings-check-updates-btn" id="sv-licenses-btn" type="button">
            View Licenses
          </button>
        </Field>
      </div>

      <InstallationSection />

      <div className="settings-section">
        <div className="settings-section-title">Updates</div>
        <UpdateField />
        <Field label="Source code" description="Axiboard on GitHub: the code, the releases and the issues.">
          <button className="settings-check-updates-btn" id="sv-github-btn" title={repositoryUrl}>
            Open on GitHub
          </button>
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
const controlId = (key: string): string => 'sv-' + key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());

/** A tab of switches and numbers (Notifications, Features), as the shared catalog lists them. */
function CatalogSections({ tab }: Readonly<{ tab: 'notifications' | 'features' }>) {
  const {
    fieldValue,
    d: { appDefaults },
  } = useCtx();
  const notHere = fieldsOf(appDefaults.notHere);
  const fields = SettingsModel.FIELDS.filter((field) => field.tab === tab);
  return (
    <>
      {[...new Set(fields.map((field) => field.section))].map((section) => (
        <div key={section} className="settings-section">
          <div className="settings-section-title">{section}</div>
          {fields
            .filter((field) => field.section === section)
            .map(({ key, kind, label, help, min, max, default: usual }) => (
              <Field key={key} slot={key} label={label} description={help} whyOff={notHere[key]}>
                {kind === 'bool' ? <Toggle id={controlId(key)} on={!notHere[key] && !!(fieldValue(key) ?? usual)} disabled={!!notHere[key]} /> : <input type="number" className="settings-input settings-input-compact" id={controlId(key)} min={min} max={max} defaultValue={String(fieldValue(key) ?? usual)} />}
              </Field>
            ))}
        </div>
      ))}
    </>
  );
}

// The phone's Settings have the shared tabs; these are the desktop's own.
const TABS = [...SettingsModel.DESKTOP_TABS, { key: 'claude', label: 'Claude Code' }, { key: 'squads', label: SQUADS_WORDS.page }, { key: 'installers', label: 'Installers' }, { key: 'shortcuts', label: 'Shortcuts' }];

/** The index of the page, in groups: the keys of the tabs, in the order the arrows follow. */
const GROUPS: readonly (readonly [string, readonly string[]])[] = [
  ['App', ['application', 'notifications', 'editor', 'shortcuts']],
  ['Sessions', ['claude', 'agents', 'squads', 'improver', 'voice']],
  ['Tools', ['features', 'knowledge', 'installers']],
];

function Tab({ tab }: Readonly<{ tab: (typeof TABS)[number] }>) {
  const on = tab.key === FIRST_TAB;
  return (
    <button type="button" className={`settings-tab${on ? ' active' : ''}`} role="tab" id={`sv-tab-${tab.key}`} data-tab={tab.key} aria-controls={`sv-pane-${tab.key}`} aria-selected={on} tabIndex={on ? 0 : -1}>
      {tab.label}
    </button>
  );
}

function TabBar() {
  return (
    <div className="settings-tabs" role="tablist" aria-label="Settings" aria-orientation="vertical">
      {GROUPS.map(([name, keys]) => (
        <React.Fragment key={name}>
          <span className="settings-tabs-group" role="presentation">
            {name}
          </span>
          {keys.map((key) => (
            <Tab
              key={key}
              tab={present(
                TABS.find((tab) => tab.key === key),
                key,
              )}
            />
          ))}
        </React.Fragment>
      ))}
    </div>
  );
}

/** The panes of the global page, one per tab; only the first tab's shows at the open. */
function GlobalPanes({ data, repositoryUrl, stores, fields }: Readonly<{ data: FormData; repositoryUrl: string; stores: SectionStores; fields: FieldState }>) {
  return (
    <>
      <div className="settings-pane" data-tab="application" id="sv-pane-application" role="tabpanel" aria-labelledby="sv-tab-application">
        <ApplicationSections repositoryUrl={repositoryUrl} />
      </div>
      <div className="settings-pane" data-tab="claude" id="sv-pane-claude" role="tabpanel" aria-labelledby="sv-tab-claude" hidden>
        <ClaudeSection />
      </div>
      <div className="settings-pane" data-tab="notifications" id="sv-pane-notifications" role="tabpanel" aria-labelledby="sv-tab-notifications" hidden>
        <CatalogSections tab="notifications" />
      </div>
      <div className="settings-pane" data-tab="features" id="sv-pane-features" role="tabpanel" aria-labelledby="sv-tab-features" hidden>
        <CatalogSections tab="features" />
        <ScreenPhones />
      </div>
      <div className="settings-pane" data-tab="agents" id="sv-pane-agents" role="tabpanel" aria-labelledby="sv-tab-agents" hidden>
        <AgentsSections />
        <ExternalAppsSection />
      </div>
      <div className="settings-pane" data-tab="squads" id="sv-pane-squads" role="tabpanel" aria-labelledby="sv-tab-squads" hidden>
        <AgentsSquadsSection />
      </div>
      <div className="settings-pane" data-tab="voice" id="sv-pane-voice" role="tabpanel" aria-labelledby="sv-tab-voice" hidden>
        <VoiceSection settings={data.current} fields={fields} />
      </div>
      <div className="settings-pane" data-tab="editor" id="sv-pane-editor" role="tabpanel" aria-labelledby="sv-tab-editor" hidden>
        <EditorSection />
      </div>
      <div className="settings-pane" data-tab="knowledge" id="sv-pane-knowledge" role="tabpanel" aria-labelledby="sv-tab-knowledge" hidden>
        <KnowledgeSection store={stores.knowledge} />
      </div>
      <div className="settings-pane" data-tab="improver" id="sv-pane-improver" role="tabpanel" aria-labelledby="sv-tab-improver" hidden>
        <ImproverSection store={stores.improver} />
      </div>
      <div className="settings-pane" data-tab="installers" id="sv-pane-installers" role="tabpanel" aria-labelledby="sv-tab-installers" hidden>
        <InstallersSection />
      </div>
      <div className="settings-pane" data-tab="shortcuts" id="sv-pane-shortcuts" role="tabpanel" aria-labelledby="sv-tab-shortcuts" hidden>
        <ShortcutsSection />
      </div>
    </>
  );
}

/** The whole page, drawn once per open (the legacy view's innerHTML). */
export function SettingsForm({ data, repositoryUrl, stores, fields }: Readonly<{ data: FormData; repositoryUrl: string; stores: SectionStores; fields?: FieldState }>): React.ReactElement {
  // The panel hands in the state its behaviour sets; drawn alone, the form has a state of its own.
  const [own] = React.useState(() => new FieldState());
  const ctx = { ...valuesOf(data), d: data, fields: fields ?? own };
  const isProject = data.isProject;
  return (
    <FormContext.Provider value={ctx}>
      <div className="settings-form">
        <div className="settings-head">
          {isProject ? null : (
            <h1 className="settings-page-title">
              {
                present(
                  TABS.find((tab) => tab.key === FIRST_TAB),
                  FIRST_TAB,
                ).label
              }
            </h1>
          )}
          <input type="search" className="settings-input settings-search-input" id="sv-search" placeholder="Search settings" aria-label="Search settings" autoComplete="off" spellCheck={false} />
          {isProject ? null : <TabBar />}
        </div>
        <div className="settings-search-status" role="status"></div>
        <div className="settings-search-results" hidden></div>
        {isProject ? <AgentsSections /> : <GlobalPanes data={data} repositoryUrl={repositoryUrl} stores={stores} fields={ctx.fields} />}
        <div className="settings-btn-row">
          <button type="button" className="settings-close-btn" id="sv-close-btn">
            Close
          </button>
          {isProject ? (
            <button type="button" className="settings-remove-btn" id="sv-remove-btn">
              Hide Folder
            </button>
          ) : null}
        </div>
      </div>
    </FormContext.Provider>
  );
}
