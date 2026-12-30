// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph settings drawer's markup (legacy git-graph-settings.js): the
// header and tabs, the Repository Settings sections and the Global Preferences
// panel, as React components drawn by settings.ts (SettingsDrawer.tsx), which
// then wires the controls. The class names and ids are the legacy ones.
import { useLayoutEffect, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import { useGgDraw } from '../root';
import { present } from '../../../../common/present';
import { AdvancedError } from './DrawerNotes';
import type * as Settings from './settings';
import type { GlobalActions, RepositoryActions } from './settings';
import type { GlobalPrefsView, RepositoryConfigView } from '../types';

/** What the drawer's handlers call of settings.ts, which draws it and so gives them. Without them nothing is wired. */
export type SettingsCalls = Pick<typeof Settings, 'gitGraphGlobalActions' | 'gitGraphRepositoryActions' | 'gitGraphSelectedRepo' | 'gitGraphSettingsClose' | 'gitGraphSettingsTab'>;

export interface SelectOption {
  value: string;
  label: string;
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * A control's element. Drawn again (the drawer keeps its elements), it is put
 * back to what the draw says, as a new element would have been; and the user's
 * commit (the `change` event, not each keystroke) goes to `onChange`, the
 * handler of the last draw.
 */
function useControl<T extends Control>(sync: (el: T) => void, onChange?: (el: T) => void): RefObject<T | null> {
  const ref = useRef<T>(null);
  const latest = useRef(onChange);
  useLayoutEffect(() => {
    latest.current = onChange;
    sync(present(ref.current, 'control'));
  });
  useLayoutEffect(() => {
    // The control is drawn by the component that holds this ref: it is there once the layout effects run.
    const el = present(ref.current, 'control');
    const listener = () => {
      if (latest.current) latest.current(el);
    };
    el.addEventListener('change', listener);
    return () => {
      el.removeEventListener('change', listener);
    };
  }, []);
  return ref;
}

const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);
const putValue = (value: string) => (el: HTMLInputElement | HTMLTextAreaElement) => {
  if (el.value !== value) el.value = value;
};

/** A control's label, help text and the control itself. */
export function Field({ id, label, hint, children }: { id: string; label: string; hint?: string | undefined; children: ReactNode }) {
  return (
    <div className="gg-settings-field">
      <label className="gg-settings-field-label" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint ? <div className="gg-field-hint">{hint}</div> : null}
    </div>
  );
}

export function SelectControl({ id, options, selected, onChange }: { id: string; options: readonly SelectOption[]; selected: string; onChange?: ((value: string) => void) | undefined }) {
  // A value no option has shows the first option, as a new select does.
  const shown = options.some((o) => o.value === selected) || !options.length ? selected : present(options[0], 'first option').value;
  const ref = useControl<HTMLSelectElement>(
    (el) => {
      if (el.value !== shown) el.value = shown;
    },
    onChange && ((el) => onChange(el.value)),
  );
  return (
    <select ref={ref} id={id} className="gg-field-input" defaultValue={selected}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function TextControl({ id, value, placeholder, onChange }: { id: string; value?: string | number | null | undefined; placeholder?: string | undefined; onChange?: ((value: string) => void) | undefined }) {
  const text = value == null ? '' : String(value);
  const ref = useControl<HTMLInputElement>(putValue(text), onChange && ((el) => onChange(el.value)));
  return <input ref={ref} type="text" id={id} className="gg-field-input" defaultValue={text} placeholder={placeholder || ''} autoComplete="off" spellCheck={false} />;
}

export function NumberControl({ id, value, min, onChange }: { id: string; value?: unknown; min?: number | undefined; onChange?: ((value: string) => void) | undefined }) {
  const shown = isFiniteNumber(value) ? value : '';
  const ref = useControl<HTMLInputElement>(putValue(String(shown)), onChange && ((el) => onChange(el.value)));
  return <input ref={ref} type="number" id={id} className="gg-field-input gg-field-input-number" defaultValue={shown} min={min || 0} />;
}

/** The checkbox of a row: put back to `checked` at each draw, and `onChange` when the user toggles it. */
function useCheckbox(checked: boolean, onChange?: (checked: boolean) => void): RefObject<HTMLInputElement | null> {
  return useControl<HTMLInputElement>(
    (el) => {
      if (el.checked !== checked) el.checked = checked;
    },
    onChange && ((el) => onChange(el.checked)),
  );
}

export function CheckboxRow({ id, label, checked, onChange }: { id: string; label: string; checked?: boolean | undefined; onChange?: ((checked: boolean) => void) | undefined }) {
  const ref = useCheckbox(!!checked, onChange);
  return (
    <label className="gg-checkbox gg-settings-checkbox-row">
      <input ref={ref} type="checkbox" id={id} defaultChecked={!!checked} /> {label}
    </label>
  );
}

/**
 * The legacy template put the text between the tags as it was, so the HTML parser
 * dropped a first line break; React adds one back for a text that starts with
 * one: the text given is the one the parser would have kept.
 */
export function TextareaControl({ id, value, placeholder, onChange, textareaRef }: { id: string; value?: string | null | undefined; placeholder?: string | undefined; onChange?: ((value: string) => void) | undefined; textareaRef?: RefObject<HTMLTextAreaElement | null> }) {
  const text = String(value == null ? '' : value);
  const shown = text.startsWith('\n') ? text.slice(1) : text;
  const own = useControl<HTMLTextAreaElement>(putValue(shown), onChange && ((el) => onChange(el.value)));
  return (
    <textarea
      ref={(el) => {
        own.current = el;
        if (textareaRef) textareaRef.current = el;
      }}
      id={id}
      className="gg-field-input"
      placeholder={placeholder || ''}
      defaultValue={shown}
    />
  );
}

const Section = ({ title, children }: { title: string; children?: ReactNode }) => (
  <section className="gg-settings-section">
    <div className="gg-settings-title">{title}</div>
    {children}
  </section>
);

export function SettingsHeader({ title, tab, calls }: { title: string; tab: string; calls?: SettingsCalls }) {
  const ctx = useGgDraw();
  const open = (name: string) => {
    if (ctx) calls?.gitGraphSettingsTab(ctx.project, ctx.state, ctx.body, name);
  };
  return (
    <>
      <div className="gg-settings-header">
        {title}
        <button
          type="button"
          id="gg-settings-close"
          onClick={() => {
            if (ctx) calls?.gitGraphSettingsClose(ctx.project, ctx.state, ctx.body);
          }}
        >
          ×
        </button>
      </div>
      <div className="gg-settings-tabs">
        <button type="button" className={`gg-settings-tab${tab === 'repository' ? ' active' : ''}`} data-tab="repository" onClick={() => open('repository')}>
          This Repository
        </button>
        <button type="button" className={`gg-settings-tab${tab === 'global' ? ' active' : ''}`} data-tab="global" onClick={() => open('global')}>
          Global Preferences
        </button>
      </div>
    </>
  );
}

export const GG_DATE_FORMAT_OPTIONS: SelectOption[] = [
  { value: 'date-time', label: 'Date & Time' },
  { value: 'date-only', label: 'Date Only' },
  { value: 'iso', label: 'ISO Date & Time' },
  { value: 'iso-date-only', label: 'ISO Date Only' },
  { value: 'relative', label: 'Relative' },
];
export const GG_DATE_TYPE_OPTIONS: SelectOption[] = [
  { value: 'author', label: 'Author Date' },
  { value: 'commit', label: 'Commit Date' },
];
export const GG_GRAPH_STYLE_OPTIONS: SelectOption[] = [
  { value: 'rounded', label: 'Rounded' },
  { value: 'angular', label: 'Angular' },
];
export const GG_UNCOMMITTED_STYLE_OPTIONS: SelectOption[] = [
  { value: 'openAtUncommitted', label: 'Open Circle at the Uncommitted Changes' },
  { value: 'openAtCheckedOutCommit', label: 'Open Circle at the Checked Out Commit' },
];
export const GG_ORDER_OPTIONS: SelectOption[] = [
  { value: 'date', label: 'Date' },
  { value: 'author-date', label: 'Author Date' },
  { value: 'topo', label: 'Topological' },
];
export const GG_FILE_VIEW_OPTIONS: SelectOption[] = [
  { value: 'tree', label: 'File Tree' },
  { value: 'list', label: 'File List' },
];
export const GG_DETAILS_LOCATION_OPTIONS: SelectOption[] = [
  { value: 'inline', label: 'Inline' },
  { value: 'docked', label: 'Docked to Bottom' },
];
export const GG_DROPDOWN_ORDER_OPTIONS: SelectOption[] = [
  { value: 'attachmentOrder', label: 'Order Attached' },
  { value: 'name', label: 'Name' },
  { value: 'fullPath', label: 'Full Path' },
];
export const GG_REF_ALIGNMENT_OPTIONS: SelectOption[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'branch-leading', label: 'Branches Leading' },
  { value: 'graph-aligned', label: 'Aligned to Graph' },
];
export const GG_FETCH_AVATARS_OPTIONS: SelectOption[] = [
  { value: '', label: 'Inherit Global Preference' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
];

export interface RepositorySettingsProps {
  config: RepositoryConfigView;
  remotes: { name: string; url?: string }[];
  /** The repository's folder name, the placeholder of the display name. */
  placeholder: string;
  /** The page's icons (gitGraphIcon), as HTML. */
  icon: (name: string, size: number) => string;
}

/** The Repository Settings' remote row: its checkbox is put back to the config's at each draw. */
function RemoteRow({ remote, visible, icon, act }: { remote: { name: string; url?: string }; visible: boolean; icon: (name: string, size: number) => string; act: RepositoryActions | null }) {
  const ref = useCheckbox(visible, act ? (checked) => act.remoteVisible(remote.name, checked) : undefined);
  return (
    <div className="gg-remote-row" data-remote={remote.name}>
      <label className="gg-checkbox">
        <input ref={ref} type="checkbox" className="gg-remote-visible" data-remote={remote.name} defaultChecked={visible} />
      </label>
      <span className="mono gg-remote-name">{remote.name}</span>
      <span className="gg-remote-url">{remote.url || ''}</span>
      <span className="gg-remote-actions">
        <button type="button" className="gg-icon-btn gg-remote-fetch" data-remote={remote.name} title="Fetch this remote" onClick={act ? () => act.fetchRemote(remote.name) : undefined} dangerouslySetInnerHTML={{ __html: icon('fetch', 12) }} />
        <button type="button" className="gg-icon-btn gg-remote-edit" data-remote={remote.name} title="Edit remote" onClick={act ? () => act.editRemote(remote.name) : undefined} dangerouslySetInnerHTML={{ __html: icon('gear', 12) }} />
        <button type="button" className="gg-icon-btn gg-remote-delete" data-remote={remote.name} title="Delete remote" onClick={act ? () => act.deleteRemote(remote.name) : undefined}>
          ×
        </button>
      </span>
    </div>
  );
}

/** A checkbox row of a panel: its handler is there only when the panel's actions are. */
function checkboxRows(act: object | null) {
  return (id: string, label: string, checked: boolean, onChange?: (checked: boolean) => void) => <CheckboxRow id={id} label={label} checked={checked} onChange={act ? onChange : undefined} />;
}

/** The rows of the Repository Settings' checkboxes: `row` with its own handler, `plain` for a toggle that is only persisted. */
function repositoryRows(act: RepositoryActions | null) {
  const row = checkboxRows(act);
  const plain = (id: string, label: string, checked: boolean, key: string) => row(id, label, checked, (on) => act && act.displayToggle(key, on));
  return { row, plain };
}

type ConfigSectionProps = Readonly<{ config: RepositoryConfigView; act: RepositoryActions | null }>;

function DisplaySection({ config, act }: ConfigSectionProps) {
  const { row, plain } = repositoryRows(act);
  /** A toggle that also drives the next commit-graph query: the config's key and the tab's. */
  const reload = (id: string, label: string, checked: boolean, [key, stateKey]: readonly [string, string]) => row(id, label, checked, (on) => act && act.reloadToggle(key, stateKey, on));
  return (
    <Section title="Display">
      {reload('gg-setting-show-remote', 'Show Remote Branches', config.showRemoteBranches !== false, ['showRemoteBranches', 'showRemoteBranches'])}
      {plain('gg-setting-show-remote-heads', 'Show Remote HEAD refs', config.showRemoteHeads !== false, 'showRemoteHeads')}
      {reload('gg-setting-show-stashes', 'Show Stashes', config.showStashes !== false, ['showStashes', 'showStashesPref'])}
      {reload('gg-setting-show-tags', 'Show Tags', config.showTags !== false, ['showTags', 'showTags'])}
      {plain('gg-setting-show-tag-only', 'Show commits only reachable via tags', config.showCommitsOnlyReferencedByTags !== false, 'showCommitsOnlyReferencedByTags')}
      {reload('gg-setting-show-uncommitted', 'Show Uncommitted Changes', config.showUncommittedChanges !== false, ['showUncommittedChanges', 'showUncommittedChangesPref'])}
      {plain('gg-setting-show-untracked', 'Show Untracked Files', config.showUntrackedFiles !== false, 'showUntrackedFiles')}
      {reload('gg-setting-reflogs', 'Include commits only mentioned by reflogs', !!config.includeCommitsMentionedByReflogs, ['includeCommitsMentionedByReflogs', 'includeReflogCommits'])}
      {reload('gg-setting-first-parent', 'Only follow first parent', !!config.onlyFollowFirstParent, ['onlyFollowFirstParent', 'firstParentOnly'])}
      {row('gg-setting-mute-non-ancestor', 'Mute commits not ancestors of HEAD', !!config.muteNonAncestors, (on) => act && act.muteNonAncestors(on))}
      {row('gg-setting-mute-merge', 'Mute merge commits', config.muteMergeCommits !== false, (on) => act && act.muteMergeCommits(on))}
      <Field id="gg-setting-order" label="Commit order">
        <SelectControl id="gg-setting-order" options={GG_ORDER_OPTIONS} selected={config.commitsOrder || 'date'} onChange={act ? (value) => act.order(value) : undefined} />
      </Field>
      {plain('gg-setting-mailmap', 'Use .mailmap', !!config.useMailmap, 'useMailmap')}
      {plain('gg-setting-sign-commits', 'Sign new commits', !!config.signCommits, 'signCommits')}
      {plain('gg-setting-sign-tags', 'Sign new tags', !!config.signTags, 'signTags')}
      {plain('gg-setting-signature-status', 'Show signature status in Commit Details', !!config.showSignatureStatus, 'showSignatureStatus')}
    </Section>
  );
}

function FetchSection({ config, act }: ConfigSectionProps) {
  const { plain } = repositoryRows(act);
  return (
    <Section title="Remotes: Fetch & Avatars">
      {plain('gg-setting-fetch-prune', 'Prune when fetching from Remote(s)', !!config.fetchAndPrune, 'fetchAndPrune')}
      {plain('gg-setting-fetch-prune-tags', 'Also prune tags', !!config.fetchAndPruneTags, 'fetchAndPruneTags')}
      <Field id="gg-setting-fetch-avatars" label="Fetch avatars for this repository">
        <SelectControl id="gg-setting-fetch-avatars" options={GG_FETCH_AVATARS_OPTIONS} selected={config.fetchAvatars === true ? 'on' : config.fetchAvatars === false ? 'off' : ''} onChange={act ? (value) => act.fetchAvatars(value) : undefined} />
      </Field>
      <button type="button" className="ws-btn gg-settings-btn" id="gg-clear-avatar-cache-btn" onClick={act ? () => act.clearAvatars() : undefined}>
        Clear Avatar Cache
      </button>
    </Section>
  );
}

/** What is configured in a dialog of its own: how issues are linked and pull requests made. */
function ConfiguredSections({ config, act }: Readonly<ConfigSectionProps>) {
  const issueLinking = config.issueLinking;
  const prProvider = config.pullRequestProvider;
  return (
    <>
      <Section title="Issue Linking">
        <div className="gg-settings-summary">
          {issueLinking ? (
            <>
              <span className="mono">{issueLinking.regex}</span>
              {' → '}
              {issueLinking.url}
            </>
          ) : (
            'Not configured.'
          )}
        </div>
        <button type="button" className="ws-btn gg-settings-btn" id="gg-issue-linking-btn" onClick={act ? () => act.issueLinking() : undefined}>
          Configure Issue Linking…
        </button>
      </Section>
      <Section title="Pull Request Creation">
        <div className="gg-settings-summary">{prProvider ? `Provider: ${prProvider.name || prProvider.kind}` : 'Not configured.'}</div>
        <button type="button" className="ws-btn gg-settings-btn" id="gg-pr-config-btn" onClick={act ? () => act.pullRequestConfig() : undefined}>
          Configure Pull Request Creation…
        </button>
      </Section>
    </>
  );
}

export function RepositorySettings({ config, remotes, placeholder, icon, calls }: RepositorySettingsProps & { calls?: SettingsCalls }) {
  const perRemoteVisibility = config.perRemoteVisibility || {};
  // What the handlers act on: the tab's project and state as of this draw (nothing in a static rendering).
  const ctx = useGgDraw();
  const repo = ctx ? calls?.gitGraphSelectedRepo(ctx.state) : undefined;
  const act: RepositoryActions | null = ctx && calls && repo ? calls.gitGraphRepositoryActions(ctx.project, ctx.state, ctx.body, repo) : null;
  const { plain } = repositoryRows(act);
  return (
    <>
      <Section title="Repository Name">
        <Field id="gg-setting-display-name" label="Custom display name">
          <TextControl id="gg-setting-display-name" value={config.customDisplayName || ''} placeholder={placeholder} onChange={act ? (value) => act.displayName(value) : undefined} />
        </Field>
      </Section>
      <Section title="Remotes">
        <div className="gg-remotes-list">{remotes.length ? remotes.map((r) => <RemoteRow key={r.name} remote={r} visible={perRemoteVisibility[r.name] !== false} icon={icon} act={act} />) : <div className="gg-empty-row">No remotes configured.</div>}</div>
        <button type="button" className="ws-btn gg-settings-btn" id="gg-remote-add" onClick={act ? () => act.addRemote() : undefined}>
          Add Remote…
        </button>
      </Section>
      <Section title="User Details">
        <button type="button" className="ws-btn gg-settings-btn" id="gg-user-details-btn" onClick={act ? () => act.userDetails() : undefined}>
          {'Configure Git User Name & Email…'}
        </button>
      </Section>
      <ConfiguredSections config={config} act={act} />
      <DisplaySection config={config} act={act} />
      <Section title="On Repository Open">
        {plain('gg-setting-onload-scroll', 'Scroll to HEAD', !!config.onLoadScrollToHead, 'onLoadScrollToHead')}
        {plain('gg-setting-onload-checked-out', 'Show only the checked-out branch', !!config.onLoadShowCheckedOutBranch, 'onLoadShowCheckedOutBranch')}
        <Field id="gg-setting-onload-specific" label="Show specific branches (comma-separated)">
          <TextControl id="gg-setting-onload-specific" value={(config.onLoadShowSpecificBranches || []).join(', ')} onChange={act ? (value) => act.onLoadSpecific(value) : undefined} />
        </Field>
      </Section>
      <FetchSection config={config} act={act} />
      <section className="gg-settings-section">
        <button type="button" className="ws-btn gg-settings-btn" id="gg-export-config-btn" onClick={act ? () => act.exportConfig() : undefined}>
          Export Repository Configuration
        </button>
      </section>
    </>
  );
}

/** A choice of the Global Preferences, persisted under `key` (nothing in a static rendering). */
const patchChoice = (act: GlobalActions | null, key: string) => (act ? (value: string) => act.patch({ [key]: value }) : undefined);

/** The dates, the graph and the columns of the Global Preferences. */
function GraphSections({ prefs, act }: Readonly<{ prefs: GlobalPrefsView; act: GlobalActions | null }>) {
  const colours = (prefs.graphColours || []).join('\n');
  const columns = prefs.columnVisibility;
  const row = checkboxRows(act);
  const choice = (key: string) => patchChoice(act, key);
  return (
    <>
      <Section title="Dates">
        <Field id="gg-pref-date-format" label="Date format">
          <SelectControl id="gg-pref-date-format" options={GG_DATE_FORMAT_OPTIONS} selected={prefs.dateFormat || 'date-time'} onChange={choice('dateFormat')} />
        </Field>
        <Field id="gg-pref-date-type" label="Date type">
          <SelectControl id="gg-pref-date-type" options={GG_DATE_TYPE_OPTIONS} selected={prefs.dateType || 'author'} onChange={choice('dateType')} />
        </Field>
      </Section>
      <Section title="Graph">
        <Field id="gg-pref-graph-style" label="Style">
          <SelectControl id="gg-pref-graph-style" options={GG_GRAPH_STYLE_OPTIONS} selected={prefs.graphStyle || 'rounded'} onChange={choice('graphStyle')} />
        </Field>
        <Field id="gg-pref-uncommitted-style" label="Uncommitted changes marker">
          <SelectControl id="gg-pref-uncommitted-style" options={GG_UNCOMMITTED_STYLE_OPTIONS} selected={prefs.graphUncommittedChangesStyle || 'openAtUncommitted'} onChange={choice('graphUncommittedChangesStyle')} />
        </Field>
        <Field id="gg-pref-colours" label="Lane colours (one hex colour per line)">
          <TextareaControl id="gg-pref-colours" value={colours} onChange={act ? (value) => act.colours(value) : undefined} />
        </Field>
      </Section>
      <Section title="Columns">
        {row('gg-pref-col-date', 'Date', columns ? !!columns.date : true, (on) => act && act.column('date', on))}
        {row('gg-pref-col-author', 'Author', columns ? !!columns.author : true, (on) => act && act.column('author', on))}
        {row('gg-pref-col-commit', 'Commit', columns ? !!columns.commit : true, (on) => act && act.column('commit', on))}
      </Section>
    </>
  );
}

/** The settings written as JSON, saved by their button; why they cannot be read shows under them. */
function AdvancedSection({ advancedJson, host, act }: Readonly<{ advancedJson: string; host: Element | undefined; act: GlobalActions | null }>) {
  const advanced = useRef<HTMLTextAreaElement>(null);
  return (
    <Section title="Advanced">
      <div className="gg-field-hint">Dialog defaults, per-action context-menu visibility, custom branch globs, custom Pull Request providers, and custom emoji shortcodes, as one JSON object.</div>
      <TextareaControl id="gg-pref-advanced" value={advancedJson} textareaRef={advanced} />
      <AdvancedError host={host} />
      <button type="button" className="ws-btn gg-settings-btn" id="gg-pref-advanced-save" onClick={act && host ? () => act.saveAdvanced(host, present(advanced.current, 'textarea').value) : undefined}>
        Save Advanced Settings
      </button>
    </Section>
  );
}

/** host: the drawer's element, where the parse error of the Advanced textarea is kept (none in a static rendering). */
export function GlobalPreferences({ prefs, advancedJson, host, calls }: { prefs: GlobalPrefsView; advancedJson: string; host?: Element | undefined; calls?: SettingsCalls }) {
  const ctx = useGgDraw();
  const act: GlobalActions | null = ctx && calls ? calls.gitGraphGlobalActions(ctx.project, ctx.state, ctx.body) : null;
  const row = checkboxRows(act);
  const flag = (id: string, label: string, checked: boolean, key: string) => row(id, label, checked, (on) => act && act.patch({ [key]: on }));
  return (
    <>
      <GraphSections prefs={prefs} act={act} />
      <Section title="Reference Labels">
        <Field id="gg-pref-ref-alignment" label="Alignment">
          <SelectControl id="gg-pref-ref-alignment" options={GG_REF_ALIGNMENT_OPTIONS} selected={prefs.referenceLabelAlignment || 'normal'} onChange={patchChoice(act, 'referenceLabelAlignment')} />
        </Field>
        {flag('gg-pref-combine-labels', 'Combine local and remote branch labels', prefs.combineLocalAndRemoteBranchLabels !== false, 'combineLocalAndRemoteBranchLabels')}
      </Section>
      <Section title="Content">{flag('gg-pref-markdown', 'Render Markdown in commit messages', prefs.markdownRendering !== false, 'markdownRendering')}</Section>
      <Section title="Commit Details View">
        <Field id="gg-pref-details-location" label="Location">
          <SelectControl id="gg-pref-details-location" options={GG_DETAILS_LOCATION_OPTIONS} selected={(prefs.commitDetailsView && prefs.commitDetailsView.location) || 'inline'} onChange={act ? (value) => act.commitDetails('location', value) : undefined} />
        </Field>
        {row('gg-pref-auto-center', 'Auto-center when opened', !prefs.commitDetailsView || prefs.commitDetailsView.autoCenter !== false, (on) => act && act.commitDetails('autoCenter', on))}
        <Field id="gg-pref-file-view" label="File list layout">
          <SelectControl id="gg-pref-file-view" options={GG_FILE_VIEW_OPTIONS} selected={prefs.fileViewType || 'tree'} onChange={patchChoice(act, 'fileViewType')} />
        </Field>
        {flag('gg-pref-compact-folders', 'Compact single-child folders', prefs.compactFolders !== false, 'compactFolders')}
      </Section>
      <Section title="Loading">
        <Field id="gg-pref-initial-load" label="Initial commits loaded">
          <NumberControl id="gg-pref-initial-load" value={prefs.initialLoad || 300} min={1} onChange={act ? (value) => act.count('initialLoad', value, 300) : undefined} />
        </Field>
        <Field id="gg-pref-load-more" label={'"Load More" batch size'}>
          <NumberControl id="gg-pref-load-more" value={prefs.loadMore || 100} min={1} onChange={act ? (value) => act.count('loadMore', value, 100) : undefined} />
        </Field>
        {flag('gg-pref-load-more-auto', 'Load more automatically on scroll', prefs.loadMoreAutomatically !== false, 'loadMoreAutomatically')}
      </Section>
      <Section title="Avatars">
        {flag('gg-pref-fetch-avatars', 'Fetch avatars by default', !!prefs.fetchAvatars, 'fetchAvatars')}
        <button type="button" className="ws-btn gg-settings-btn" id="gg-clear-avatar-cache-btn-global" onClick={act ? () => act.clearAvatars() : undefined}>
          Clear Avatar Cache
        </button>
      </Section>
      <Section title="Repository Dropdown">
        <Field id="gg-pref-dropdown-order" label="Order">
          <SelectControl id="gg-pref-dropdown-order" options={GG_DROPDOWN_ORDER_OPTIONS} selected={prefs.repositoryDropdownOrder || 'attachmentOrder'} onChange={patchChoice(act, 'repositoryDropdownOrder')} />
        </Field>
      </Section>
      <AdvancedSection advancedJson={advancedJson} host={host} act={act} />
    </>
  );
}
