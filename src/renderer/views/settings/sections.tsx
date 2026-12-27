// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings sections that draw themselves: Editor (editor-settings.js),
// Node Knowledge (project-knowledge-settings.js) and Prompt improver
// (prompt-improver-settings.js). Each draws again where the legacy section
// did (a new snapshot, drawn anew), with the same markup, api calls and order.
import * as React from 'react';
import { activeElementInPage } from '../sidebar/owner-document';
import { maybe } from '../../../common/maybe';
import * as SettingsModel from '../../../../shared/src/settings-model';
import * as ImproverModel from '../../../../shared/src/prompt-improver-model';
import { editorGlobal } from '../../editor/factories';
import { knInstallAgents } from '../knowledge/agents';
import { TemplateEditor } from './TemplateEditor';
import { knShowConfigValues } from './knowledge-config';
import type { ImproverInfoAnswer, ImproverSavedAnswer, ImproverSettingsAnswer, KnowledgeBinaryAnswer } from '../../../common/ipc/settings-answers';
import { present } from '../../../common/present';
import { isList, isRecord } from '../../../common/unknown-values';

/**
 * A native `change` listener, as the legacy sections bind (React's onChange is
 * `input` for a text field and `click` for a checkbox): a callback ref.
 */
const bound = new WeakSet<Element>();
function onNativeChange<E extends HTMLInputElement | HTMLSelectElement>(handler: (el: E) => void) {
  return (el: E | null) => {
    if (!el || bound.has(el)) return;
    bound.add(el);
    el.addEventListener('change', () => handler(el));
  };
}

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A small store: a snapshot React reads, replaced at each draw. */
class Store<S> {
  snap: S;
  seq = 0;
  private readonly listeners = new Set<() => void>();
  constructor(initial: S) { this.snap = initial; }
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  get = () => this.snap;
  set(next: S) { this.snap = next; this.seq++; for (const l of [...this.listeners]) l(); }
}

// --- Editor ---

type EditorPrefs = {
  names(): string[]; label(name: string): string; get(name: string): boolean;
  set(name: string, on: boolean): void; onChange(fn: () => void): () => void;
};

/** The section's preferences in its order, with their help: the shared catalog's, as on the phone. */
export const EDITOR_SETTINGS = SettingsModel.EDITOR_PREFS.map(({ name, help }) => ({ name, help }));

export type EditorPref = { name: string; label: string; on: boolean };

/** The section's content for the preferences the editor has: its title and a switch each; nothing without any. */
export function EditorFields({ prefs, onToggle }: { prefs: EditorPref[]; onToggle?: (name: string, on: boolean) => void }): React.ReactElement | null {
  const fields = EDITOR_SETTINGS.flatMap(setting => {
    const pref = prefs.find(p => p.name === setting.name);
    return pref ? [{ setting, pref }] : [];
  });
  if (!fields.length) return null;
  return (
    <>
      <div className="settings-section-title">Editor</div>
      {fields.map(({ setting, pref }) => (
        <div className="settings-field" key={setting.name}>
          <div className="settings-field-info">
            <span className="settings-label">{pref.label}</span>
            <div className="settings-description">{setting.help}</div>
          </div>
          <div className="settings-field-control">
            <label className="settings-toggle"><input type="checkbox" className="sv-editor-pref" data-pref={setting.name} defaultChecked={pref.on} ref={onNativeChange<HTMLInputElement>((el) => onToggle?.(setting.name, el.checked))} /><span className="settings-toggle-slider"></span></label>
          </div>
        </div>
      ))}
    </>
  );
}

/** The editor's preferences, applied at once to every open editor (the editor's cmEditorPrefs). */
export function EditorSection(): React.ReactElement {
  const prefs = editorGlobal('cmEditorPrefs') as EditorPrefs | null;
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!prefs) return undefined;
    return prefs.onChange(() => {
      ref.current?.querySelectorAll<HTMLInputElement>('.sv-editor-pref').forEach((input) => { input.checked = prefs.get(String(input.dataset.pref)); });
    });
  }, [prefs]);
  if (!prefs) return <div className="settings-section" id="sv-editor" ref={ref}></div>;
  const list = prefs.names().map(name => ({ name, label: prefs.label(name), on: prefs.get(name) }));
  const any = EDITOR_SETTINGS.some(s => list.some(p => p.name === s.name));
  return (
    <div className="settings-section" id="sv-editor" ref={ref} hidden={!any}>
      <EditorFields prefs={list} onToggle={(name, on) => prefs.set(name, on)} />
    </div>
  );
}

// --- Node Knowledge ---

type Binary = NonNullable<KnowledgeBinaryAnswer['binary']>;
const kapi = () => window.api;
/** CBM's settings as a save answers them. */
const isValues = (values: unknown): values is Record<string, string> => isRecord(values);

type KnowledgeSnap = { kind: 'empty' } | { kind: 'looking' } | { kind: 'drawn'; bin: Binary; values: Record<string, string> | null; keys: Record<string, unknown> };
type Follow = (onChange: (event?: { reason?: string }) => void) => void;

export class KnowledgeStore extends Store<KnowledgeSnap> {
  el: HTMLElement | null = null;
  private drawing = 0;
  values: Record<string, string> | null = null;
  private options: { follow?: Follow } = {};
  constructor() { super({ kind: 'empty' }); }

  say(text: string, bad?: boolean): void {
    const saved = this.el?.querySelector('[data-kn-saved]');
    if (!saved) return;
    saved.textContent = text;
    saved.classList.toggle('kn-error-text', !!bad);
  }

  /** Draws the section (knRenderGlobalSettings), then follows changes made elsewhere. */
  async render(given?: { follow?: Follow }): Promise<void> {
    // Drawn again (a new program): with the same follow, as the legacy section passes its options on.
    const options = given || this.options;
    this.options = options;
    const drawing = ++this.drawing;
    const current = () => this.drawing === drawing;
    this.set({ kind: 'looking' });
    const status = await kapi().getKnowledgeBinary();
    if (!current()) return;
    const bin = status?.binary || {};
    let values: Record<string, string> | null = null;
    let keys: Record<string, unknown> = {};
    if (bin.found?.ok) {
      const cfg = await kapi().getKnowledgeConfig();
      if (!current()) return;
      if (cfg && !cfg.error) { values = cfg.values; keys = cfg.keys; }
    }
    this.values = values;
    this.set({ kind: 'drawn', bin, values, keys });
    if (typeof options.follow !== 'function') return;
    options.follow(async ({ reason } = {}) => {
      if (!current()) return;
      if (reason === 'config') {
        if (!this.values) return;
        const cfg = await kapi().getKnowledgeConfig().catch(() => null);
        if (!current() || !cfg || cfg.error) return;
        this.values = cfg.values;
        this.showValues(activeElementInPage());
      } else if (reason === 'binary' || reason === 'latest') {
        const redraw = () => { if (current()) void this.render(options); };
        const typing = activeElementInPage();
        if (typing && Reflect.get(typing, 'type') === 'text' && this.el?.contains(typing)) typing.addEventListener('blur', redraw, { once: true });
        else redraw();
      }
    });
  }

  /** CBM's settings as read into the controls, all but a field being typed in. */
  showValues(focused: Element | null): void {
    if (this.el) knShowConfigValues(this.el, this.values || {}, focused);
  }

  async change(input: HTMLInputElement | HTMLSelectElement): Promise<void> {
    input.onblur = null; // What was typed is saved now: nothing older is put back when the field is left.
    const key = String(input.dataset.knKey);
    const value = input.type === 'checkbox' ? String((input as HTMLInputElement).checked) : input.value.trim();
    const r = maybe(await kapi().setKnowledgeConfig(key, value));
    if (r?.error) { this.say(r.error, true); if (input.type !== 'checkbox' && this.values) input.value = this.values[key] ?? ''; return; }
    this.values = isValues(r?.values) ? r.values : null;
    this.showKept(input, value);
    this.say(`Saved ${key.replace(/_/g, ' ')}.`);
  }

  /** CBM may keep another value than the typed one (a number too large for it): show it, unless more was typed. */
  private showKept(input: HTMLInputElement | HTMLSelectElement, sent: string): void {
    if (!this.values) return;
    const typing = activeElementInPage();
    this.showValues(typing === input && input.value.trim() === sent ? null : typing);
  }
}

export { knShowConfigValues } from './knowledge-config';

const knowledgeStores = new WeakMap<object, KnowledgeStore>();

/**
 * Draw the section into `el` (one store per element: a drawing overtaken by a
 * later one stops at its next wait). `follow(onChange)` hands `onChange` the
 * knowledge-changed events while the page is on screen.
 */
export function knRenderGlobalSettings(el: HTMLElement, options: { follow?: Follow } = {}): Promise<void> {
  let store = knowledgeStores.get(el);
  if (!store) { store = new KnowledgeStore(); knowledgeStores.set(el, store); }
  store.el = el;
  return store.render(options);
}

function KnField({ label, help, children }: { label: string; help: string; children: React.ReactNode }) {
  return <div className="settings-field"><div className="settings-field-info"><span className="settings-label">{label}</span><div className="settings-description" dangerouslySetInnerHTML={{ __html: help }}></div></div><div className="settings-field-control">{children}</div></div>;
}

export function KnControl({ fieldKey, value, keys, onChange }: { fieldKey: string; value: string | undefined; keys: Record<string, unknown>; onChange: (el: HTMLInputElement | HTMLSelectElement) => void }) {
  const ref = onNativeChange<HTMLInputElement & HTMLSelectElement>(onChange);
  const kind = keys[fieldKey];
  const id = `sv-kn-${fieldKey}`;
  if (kind === 'bool') return <label className="settings-toggle"><input type="checkbox" id={id} data-kn-key={fieldKey} defaultChecked={value === 'true'} ref={ref} /><span className="settings-toggle-slider"></span></label>;
  if (isList(kind)) {
    return <select className="settings-select" id={id} data-kn-key={fieldKey} defaultValue={kind.includes(value) ? value : undefined} ref={ref}>{kind.map(String).map(v => <option key={v} value={v}>{v}</option>)}</select>;
  }
  return <input type="text" className="settings-input settings-input-compact kn-config-input" id={id} data-kn-key={fieldKey} defaultValue={value ?? ''} placeholder={kind === 'limit' ? 'off' : undefined} spellCheck={false} ref={ref} />;
}

/** What the section says about the program found, or that there is none, as HTML. */
function knProgramHelp(bin: Binary): string {
  const found = bin.found;
  const sourceText = (SettingsModel.KNOWLEDGE_SOURCE_LABELS as Record<string, string>)[found?.source || ''] || '';
  return found
    ? `${esc(found.version)}, ${esc(sourceText)}${found.ok ? '' : ` · <span class="kn-error-text">too old: ${esc(bin.minimum)} or later</span>`}${bin.updateAvailable ? ` · ${esc(bin.latest)} is out` : ''}<br><span class="kn-mono">${esc(found.path)}</span>`
    : `Not found. The Node Knowledge tab can download ${esc(bin.pinned || '')} into <span class="kn-mono">${esc(bin.installDir || '')}</span>.`;
}

/** The program CBM runs as, with the buttons that choose it, go back to the default or download it. */
function KnBinaryField({ store, bin }: Readonly<{ store: KnowledgeStore; bin: Binary }>) {
  const found = bin.found;
  const rerender = () => { void store.render(); };
  return (
    <KnField label="codebase-memory-mcp" help={knProgramHelp(bin)}>
      <button className="settings-check-updates-btn" data-kn-act="pick" onClick={async () => { const r = maybe(await kapi().knowledgePickBinary()); if (!r?.canceled) rerender(); }}>Choose…</button>
      {found?.source === 'settings' ? <button className="settings-check-updates-btn" data-kn-act="default" onClick={async () => { await kapi().setKnowledgeGlobal({ binaryPath: '' }); rerender(); }}>Use the default</button> : null}
      {!found && bin.canDownload ? <button className="settings-check-updates-btn" data-kn-act="download" onClick={async (e) => {
        const button = e.currentTarget;
        button.disabled = true;
        store.say('Downloading…');
        const r = maybe(await kapi().knowledgeDownloadBinary());
        if (r?.error) { store.say(r.error, true); button.disabled = false; return; }
        rerender();
      }}>Download</button> : null}
    </KnField>
  );
}

type OwnSettingsProps = Readonly<{
  values: Record<string, string>;
  keys: Record<string, unknown>;
  change: (el: HTMLInputElement | HTMLSelectElement) => void;
}>;

/** codebase-memory-mcp's own settings, and its web view's. */
function KnOwnSettings({ values, keys, change }: OwnSettingsProps) {
  return (
    <>
      <div className="settings-description kn-settings-note">codebase-memory-mcp's own settings: every CBM process reads them, your agents' sessions too. Each one saves as it changes; the watcher and Lens ones apply when CBM's daemon next starts.</div>
      {SettingsModel.KNOWLEDGE_CONFIG_FIELDS.filter(f => f.key in keys).map(field => (
        <KnField key={field.key} label={field.label} help={esc(field.help)}><KnControl fieldKey={field.key} value={values[field.key]} keys={keys} onChange={change} /></KnField>
      ))}
      <KnField label="Lens" help={'codebase-memory-mcp\'s own web view of the graph, shown in the Node Knowledge tab. <span class="kn-error-text">No login</span>: any program on this computer can open it and, through it, read every index or start and delete one. It listens on 127.0.0.1 only; never publish its port through a tunnel.'}>
        <KnControl fieldKey="ui_enabled" value={values.ui_enabled} keys={keys} onChange={change} />
        <input type="text" className="settings-input settings-input-compact kn-config-input" data-kn-key="ui_port" defaultValue={values.ui_port || '9749'} aria-label="Port" title="Port" ref={onNativeChange<HTMLInputElement>(change)} />
      </KnField>
    </>
  );
}

export function KnowledgeSection({ store }: { store: KnowledgeStore }): React.ReactElement {
  const snap = React.useSyncExternalStore(store.subscribe, store.get);
  const ref = React.useCallback((el: HTMLDivElement | null) => { if (el) store.el = el; }, [store]);
  const change = (el: HTMLInputElement | HTMLSelectElement) => { void store.change(el); };
  let content: React.ReactNode = null;
  if (snap.kind === 'looking') {
    content = <><div className="settings-section-title">Node Knowledge</div><div className="settings-description">Looking for codebase-memory-mcp…</div></>;
  } else if (snap.kind === 'drawn') {
    const { bin, values, keys } = snap;
    const found = bin.found;
    content = (
      <React.Fragment key={store.seq}>
        <div className="settings-section-title">Node Knowledge</div>
        <KnBinaryField store={store} bin={bin} />
        {found?.ok ? (
          <KnField label="Your agents" help={'codebase-memory-mcp\'s installer registers it with every coding agent on this computer (Claude Code, Codex and many more), with its skill, hooks and graph agents. You see what it would change before it runs.'}>
            <button className="settings-check-updates-btn" data-kn-act="agents" onClick={() => {
              void knInstallAgents(() => store.say('codebase-memory-mcp is set up for your agents. Restart them to load it.'));
            }}>Set up…</button>
          </KnField>
        ) : null}
        {values ? <KnOwnSettings values={values} keys={keys} change={change} /> : null}
        <div className="settings-description kn-settings-saved" data-kn-saved=""></div>
      </React.Fragment>
    );
  }
  return <div className="settings-section" id="sv-knowledge" ref={ref}>{content}</div>;
}

// --- Prompt improver ---

type PiInfo = ImproverInfoAnswer;
/** The preload's prompt improver calls; an older preload reads none. */
type PiApi = {
  getPromptImproverSettings?: () => Promise<PiInfo>;
  setPromptImproverSettings(changes: object): Promise<ImproverSavedAnswer | null>;
  onPromptImproverSettingsChanged?: (listener: (settings: ImproverSettingsAnswer) => void) => (() => void) | undefined;
};
const papi = (): PiApi => window.api;

const PI_CLI_OPTIONS = [
  { value: 'session', label: 'The session\'s CLI' },
  { value: 'claude', label: 'Claude Code' },
  { value: 'codex', label: 'Codex' },
  { value: 'opencode', label: 'OpenCode' },
];

type ImproverSnap = { kind: 'none' } | { kind: 'hidden' } | { kind: 'drawn'; info: PiInfo; focusRow: number | null };

export class ImproverStore extends Store<ImproverSnap> {
  el: HTMLElement | null = null;
  info: PiInfo | null = null;
  private unfollow: (() => void) | undefined;
  editor: { info: PiInfo } | null = null;
  /** Called after each draw is on the page (the panel hides the tab of an empty section). */
  afterDraw: (() => void) | null = null;
  constructor() { super({ kind: 'none' }); }

  draw(focusRow: number | null = null): void { if (this.info) this.set({ kind: 'drawn', info: this.info, focusRow }); }

  showError(message: string): void {
    const box = this.el?.querySelector<HTMLElement>('.pi-settings-error');
    if (!box) return;
    box.textContent = message || '';
    box.hidden = !message;
  }

  async save(changes: object): Promise<boolean> {
    const res = await papi().setPromptImproverSettings(changes);
    if (!res || !res.ok) { this.showError((res && res.error) || 'Not saved.'); return false; }
    this.info = { ...present(this.info, 'settings read'), settings: res.settings };
    this.showError('');
    return true;
  }

  /** Stops following changes made elsewhere: the listener holds the section, which the next page replaces. */
  dispose(): void { this.unfollow?.(); this.unfollow = undefined; }

  /** renderPromptImproverSettings: read, draw, and follow changes made elsewhere. */
  async render(): Promise<void> {
    const read = papi().getPromptImproverSettings;
    if (!read) return;
    try {
      this.info = await read();
    } catch {
      this.set({ kind: 'hidden' });
      return;
    }
    this.draw();
    const follow = papi().onPromptImproverSettingsChanged;
    if (follow && !this.unfollow) {
      this.unfollow = follow((settings) => {
        if (!this.el || !this.el.isConnected) return;
        this.info = { ...present(this.info, 'settings read'), settings };
        const active = activeElementInPage();
        if (!this.el.contains(active)) { this.draw(); return; }
        const rows = [...this.el.querySelectorAll('.settings-field')];
        const at = rows.findIndex(row => row === active);
        if (at < 0) return;
        this.draw(at);
      });
    }
  }
}

function PiField({ label, help, wide, children }: { label: string; help: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={`settings-field${wide ? ' settings-field-wide' : ''}`}>
      <div className="settings-field-info">
        <span className="settings-label">{label}</span>
        <div className="settings-description" dangerouslySetInnerHTML={{ __html: help }}></div>
      </div>
      <div className="settings-field-control">{children}</div>
    </div>
  );
}

/** A model for each CLI. */
function PiModels({ models, save }: Readonly<{ models: ImproverSettingsAnswer['models']; save: (changes: object) => Promise<void> }>) {
  return (
    <PiField label="Models" wide help={'A model for each CLI, as the CLI names it (for example sonnet, gpt-5, opencode/big-pickle). Empty: the CLI\'s default.'}>
      <div className="pi-models">
        {['claude', 'codex', 'opencode'].map((cli) => (
          <label className="pi-model" key={cli}><span>{ImproverModel.cliLabel(cli)}</span>
            <input type="text" className="settings-input settings-input-compact" data-pi-model={cli} defaultValue={models[cli] ?? ''} placeholder="CLI's default" spellCheck={false} ref={onNativeChange<HTMLInputElement>((el) => { void save({ models: { [cli]: el.value.trim() } }); })} /></label>
        ))}
      </div>
    </PiField>
  );
}

function ImproverContent({ store, info }: { store: ImproverStore; info: PiInfo }) {
  const s = info.settings;
  const clis = info.clis || [];
  const redrawUnlessSaved = async (changes: object) => { if (!(await store.save(changes))) store.draw(); };
  const onPi = onNativeChange<HTMLInputElement & HTMLSelectElement>((input) => {
    const el: HTMLInputElement = input;
    const key = String(input.dataset.pi);
    let value: unknown = el.type === 'checkbox' ? el.checked : el.value;
    if (el.type === 'number') value = parseInt(el.value, 10);
    void redrawUnlessSaved({ [key]: value });
  });
  const toggle = (key: string, on: boolean) => <label className="settings-toggle"><input type="checkbox" data-pi={key} defaultChecked={on} ref={onPi} /><span className="settings-toggle-slider"></span></label>;
  const engines = PI_CLI_OPTIONS.filter((o) => o.value === 'session' || clis.includes(o.value) || o.value === s.engine);
  const custom = !!s.template;
  return (
    <>
      <div className="settings-section-title">Prompt improver</div>
      <PiField label="Prompt improver" help="A button next to Commands in a session (and on the phone, next to “/”) rewrites the prompt you are writing, with the commands, skills and MCP servers the session has. It runs the CLI you are signed in to, once and out of sight, on your subscription: no API key. The prompt is never sent for you.">{toggle('enabled', s.enabled)}</PiField>
      <PiField label="Ask first on the phone" help="The phone asks before improving. On the desktop the Improve window is the question.">{toggle('confirm', s.confirm)}</PiField>
      <PiField label="CLI that rewrites" help="Who rewrites the prompt. The commands and skills offered are always those of the session the prompt is for.">
        <select className="settings-select" data-pi="engine" defaultValue={engines.some(o => o.value === s.engine) ? s.engine : undefined} ref={onPi}>{engines.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      </PiField>
      <PiField label="Context" help="With the last turns, the rewrite knows what the conversation is about.">
        <select className="settings-select" data-pi="context" defaultValue={s.context === 'recent' || s.context === 'none' ? s.context : undefined} ref={onPi}>
          <option value="recent">The prompt and the last turns</option>
          <option value="none">The prompt only</option>
        </select>
      </PiField>
      <PiField label="Last turns" help="How many messages of the conversation go with the prompt (0 to 20).">
        <input type="number" className="settings-input settings-input-compact" data-pi="recentTurns" min="0" max="20" defaultValue={String(s.recentTurns)} ref={onPi} />
      </PiField>
      <PiModels models={s.models} save={redrawUnlessSaved} />
      <PiField label="Time limit" help="Seconds before a run is stopped (20 to 600).">
        <input type="number" className="settings-input settings-input-compact" data-pi="timeoutSec" min="20" max="600" defaultValue={String(s.timeoutSec)} ref={onPi} />
      </PiField>
      <PiField label="Improver prompt" help={`The instructions the CLI follows to rewrite a prompt. ${custom ? 'Yours.' : 'The default one.'} The context the app adds after it is not shown in the editor.`}>
        <div className="pi-template-actions">
          <button type="button" className="settings-check-updates-btn" data-pi-act="edit" onClick={() => { store.editor = { info }; store.set({ ...store.snap }); }}>Edit improver prompt…</button>
          {custom ? <button type="button" className="settings-check-updates-btn" data-pi-act="reset" onClick={async () => { if (await store.save({ template: null })) store.draw(); }}>Reset to default</button> : null}
        </div>
      </PiField>
      <div className="pi-settings-error" role="alert" hidden></div>
    </>
  );
}

/** The window to edit the improver prompt. */
function ImproverTemplate({ store, info }: { store: ImproverStore; info: PiInfo }) {
  const usual = info.defaultTemplate || ImproverModel.DEFAULT_TEMPLATE;
  const save = async (template: string | null) => {
    if (!(await store.save({ template }))) return 'Not saved.';
    store.draw();
    return null;
  };
  return (
    <TemplateEditor title="Improver prompt" text={info.settings.template || usual} usual={usual} max={ImproverModel.MAX_TEMPLATE} save={save} onClose={() => { store.editor = null; store.set({ ...store.snap }); }}>
      {(info.placeholders || ImproverModel.PLACEHOLDERS).map((p) => <div key={p.name}><code>{p.name}</code>{` ${p.description}`}</div>)}
      <div>After the prompt the app adds, out of sight: the session's CLI, its last turns and the commands, skills and MCP servers it has, with how to call them and the instruction to use one when it clearly fits the task.</div>
    </TemplateEditor>
  );
}

export function ImproverSection({ store }: { store: ImproverStore }): React.ReactElement {
  const snap = React.useSyncExternalStore(store.subscribe, store.get);
  const ref = React.useCallback((el: HTMLDivElement | null) => { if (el) store.el = el; }, [store]);
  React.useLayoutEffect(() => { store.afterDraw?.(); }, [snap, store]);
  React.useLayoutEffect(() => {
    if (snap.kind !== 'drawn' || snap.focusRow === null || !store.el) return;
    const row = store.el.querySelectorAll<HTMLElement>('.settings-field')[snap.focusRow];
    if (!row) return;
    row.tabIndex = -1;
    row.focus({ preventScroll: true });
  }, [snap, store]);
  const hidden = snap.kind !== 'drawn';
  return (
    <div className="settings-section" id="sv-prompt-improver" ref={ref} hidden={hidden}>
      {snap.kind === 'drawn' ? <React.Fragment key={store.seq}><ImproverContent store={store} info={snap.info} /></React.Fragment> : null}
      {store.editor ? <ImproverTemplate store={store} info={store.editor.info} /> : null}
    </div>
  );
}

export type SectionStores = { knowledge: KnowledgeStore; improver: ImproverStore };
