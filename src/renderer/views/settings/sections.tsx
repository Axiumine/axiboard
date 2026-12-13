// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings sections that draw themselves: Editor (editor-settings.js),
// Node Knowledge (project-knowledge-settings.js) and Prompt improver
// (prompt-improver-settings.js). Each draws again where the legacy section
// did (a new snapshot, drawn anew), with the same markup, api calls and order.
import * as React from 'react';
import { OverlayPortal } from '../../ui/overlay-target';
import { activeElementInPage, listenOnBothWindows } from '../sidebar/owner-document';
import * as SettingsModel from '../../../../shared/src/settings-model';
import * as ImproverModel from '../../../../shared/src/prompt-improver-model';
import { editor, editorAvailable, editorGlobal } from '../../editor/factories';
import { knInstallAgents } from '../knowledge/agents';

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
  const fields = EDITOR_SETTINGS.map(setting => ({ setting, pref: prefs.find(p => p.name === setting.name) })).filter(f => f.pref);
  if (!fields.length) return null;
  return (
    <>
      <div className="settings-section-title">Editor</div>
      {fields.map(({ setting, pref }) => (
        <div className="settings-field" key={setting.name}>
          <div className="settings-field-info">
            <span className="settings-label">{pref!.label}</span>
            <div className="settings-description">{setting.help}</div>
          </div>
          <div className="settings-field-control">
            <label className="settings-toggle"><input type="checkbox" className="sv-editor-pref" data-pref={setting.name} defaultChecked={pref!.on} ref={onNativeChange<HTMLInputElement>((el) => onToggle?.(setting.name, el.checked))} /><span className="settings-toggle-slider"></span></label>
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
    const off = prefs.onChange(() => {
      ref.current?.querySelectorAll<HTMLInputElement>('.sv-editor-pref').forEach((input) => { input.checked = prefs.get(input.dataset.pref!); });
    });
    return off;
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

type Binary = { found?: { version?: string; source?: string; ok?: boolean; path?: string } | null; minimum?: string; latest?: string; updateAvailable?: boolean; pinned?: string; installDir?: string; canDownload?: boolean };
type KnowledgeApi = {
  getKnowledgeBinary(): Promise<{ binary?: Binary } | null>;
  getKnowledgeConfig(): Promise<{ values: Record<string, string>; keys: Record<string, unknown>; error?: string } | null>;
  setKnowledgeConfig(key: string, value: string): Promise<{ values?: Record<string, string>; error?: string } | null>;
  knowledgePickBinary(): Promise<{ canceled?: boolean } | null>;
  setKnowledgeGlobal(changes: object): Promise<unknown>;
  knowledgeDownloadBinary(): Promise<{ error?: string } | null>;
};
const kapi = (): KnowledgeApi => (window as unknown as { api: KnowledgeApi }).api;

type KnowledgeSnap = { kind: 'empty' } | { kind: 'looking' } | { kind: 'drawn'; bin: Binary; values: Record<string, string> | null; keys: Record<string, unknown> };
type Follow = (onChange: (event: { reason?: string }) => void) => void;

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
        const typing = activeElementInPage() as HTMLInputElement | null;
        if (typing && typing.type === 'text' && this.el?.contains(typing)) typing.addEventListener('blur', redraw, { once: true });
        else redraw();
      }
    });
  }

  /** CBM's settings as read into the controls, all but a field being typed in. */
  showValues(focused: Element | null): void {
    if (this.el) knShowConfigValues(this.el, this.values || {}, focused);
  }

  async change(input: HTMLInputElement | HTMLSelectElement): Promise<void> {
    const key = input.dataset.knKey!;
    const value = input.type === 'checkbox' ? String((input as HTMLInputElement).checked) : input.value.trim();
    const r = await kapi().setKnowledgeConfig(key, value);
    if (r?.error) { this.say(r.error, true); if (input.type !== 'checkbox' && this.values) input.value = this.values[key] ?? ''; return; }
    this.values = r?.values || null;
    this.say(`Saved ${key.replace(/_/g, ' ')}.`);
  }
}

/**
 * Put CBM's settings as read (`values`) into the section's controls, all but a
 * field being typed in (`focused`), which keeps what is typed. A switch or a
 * choice follows even with the focus: it is not being typed in.
 */
export function knShowConfigValues(el: Pick<Element, 'querySelectorAll'>, values: Record<string, string>, focused: Element | null): void {
  el.querySelectorAll<HTMLInputElement>('[data-kn-key]').forEach(input => {
    if (input === focused && input.type === 'text') return;
    const key = input.dataset.knKey!;
    if (input.type === 'checkbox') input.checked = values[key] === 'true';
    else if (key === 'ui_port') input.value = values[key] || '9749';
    else input.value = values[key] ?? '';
  });
}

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
  if (Array.isArray(kind)) {
    return <select className="settings-select" id={id} data-kn-key={fieldKey} defaultValue={kind.includes(value) ? value : undefined} ref={ref}>{(kind as string[]).map(v => <option key={v} value={v}>{v}</option>)}</select>;
  }
  return <input type="text" className="settings-input settings-input-compact kn-config-input" id={id} data-kn-key={fieldKey} defaultValue={value ?? ''} placeholder={kind === 'limit' ? 'off' : undefined} spellCheck={false} ref={ref} />;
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
    const sourceText = (SettingsModel.KNOWLEDGE_SOURCE_LABELS as Record<string, string>)[found?.source || ''] || '';
    const program = found
      ? `${esc(found.version)}, ${esc(sourceText)}${found.ok ? '' : ` · <span class="kn-error-text">too old: ${esc(bin.minimum)} or later</span>`}${bin.updateAvailable ? ` · ${esc(bin.latest)} is out` : ''}<br><span class="kn-mono">${esc(found.path)}</span>`
      : `Not found. The Node Knowledge tab can download ${esc(bin.pinned || '')} into <span class="kn-mono">${esc(bin.installDir || '')}</span>.`;
    const rerender = () => { void store.render(); };
    content = (
      <React.Fragment key={store.seq}>
        <div className="settings-section-title">Node Knowledge</div>
        <KnField label="codebase-memory-mcp" help={program}>
          <button className="settings-check-updates-btn" data-kn-act="pick" onClick={async () => { const r = await kapi().knowledgePickBinary(); if (!r?.canceled) rerender(); }}>Choose…</button>
          {found?.source === 'settings' ? <button className="settings-check-updates-btn" data-kn-act="default" onClick={async () => { await kapi().setKnowledgeGlobal({ binaryPath: '' }); rerender(); }}>Use the default</button> : null}
          {!found && bin.canDownload ? <button className="settings-check-updates-btn" data-kn-act="download" onClick={async (e) => {
            const button = e.currentTarget;
            button.disabled = true;
            store.say('Downloading…');
            const r = await kapi().knowledgeDownloadBinary();
            if (r?.error) { store.say(r.error, true); button.disabled = false; return; }
            rerender();
          }}>Download</button> : null}
        </KnField>
        {found?.ok ? (
          <KnField label="Your agents" help={'codebase-memory-mcp\'s installer registers it with every coding agent on this computer (Claude Code, Codex and many more), with its skill, hooks and graph agents. You see what it would change before it runs.'}>
            <button className="settings-check-updates-btn" data-kn-act="agents" onClick={() => {
              void knInstallAgents(() => store.say('codebase-memory-mcp is set up for your agents. Restart them to load it.'));
            }}>Set up…</button>
          </KnField>
        ) : null}
        {values ? (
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
        ) : null}
        <div className="settings-description kn-settings-saved" data-kn-saved=""></div>
      </React.Fragment>
    );
  }
  return <div className="settings-section" id="sv-knowledge" ref={ref}>{content}</div>;
}

// --- Prompt improver ---

type PiSettings = ImproverModel.PromptImproverSettings & { models: Record<string, string> };
type PiInfo = { settings: PiSettings; defaultTemplate?: string; clis?: string[]; placeholders?: { name: string; description: string }[] };
type PiApi = {
  getPromptImproverSettings?: () => Promise<PiInfo>;
  setPromptImproverSettings(changes: object): Promise<{ ok?: boolean; error?: string; settings?: PiSettings } | null>;
  onPromptImproverSettingsChanged?: (listener: (settings: PiSettings) => void) => (() => void) | undefined;
};
const papi = (): PiApi => (window as unknown as { api: PiApi }).api;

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
    this.info = { ...this.info!, settings: res.settings! };
    this.showError('');
    return true;
  }

  /** Stops following changes made elsewhere: the listener holds the section, which the next page replaces. */
  dispose(): void { this.unfollow?.(); this.unfollow = undefined; }

  /** renderPromptImproverSettings: read, draw, and follow changes made elsewhere. */
  async render(): Promise<void> {
    if (!papi().getPromptImproverSettings) return;
    try {
      this.info = await papi().getPromptImproverSettings!();
    } catch {
      this.set({ kind: 'hidden' });
      return;
    }
    this.draw();
    if (papi().onPromptImproverSettingsChanged && !this.unfollow) {
      this.unfollow = papi().onPromptImproverSettingsChanged!((settings) => {
        if (!this.el || !this.el.isConnected) return;
        this.info = { ...this.info!, settings };
        const active = activeElementInPage();
        if (!this.el.contains(active)) { this.draw(); return; }
        const rows = [...this.el.querySelectorAll('.settings-field')];
        const at = rows.indexOf(active as Element);
        if (at < 0) return;
        this.draw(at);
      }) ?? (() => undefined);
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

function ImproverContent({ store, info }: { store: ImproverStore; info: PiInfo }) {
  const s = info.settings;
  const clis = info.clis || [];
  const redrawUnlessSaved = async (changes: object) => { if (!(await store.save(changes))) store.draw(); };
  const onPi = onNativeChange<HTMLInputElement & HTMLSelectElement>((input) => {
    const el = input as HTMLInputElement;
    const key = input.dataset.pi!;
    let value: unknown = el.type === 'checkbox' ? el.checked : el.value;
    if (el.type === 'number') value = parseInt(value as string, 10);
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
      <PiField label="Models" wide help={'A model for each CLI, as the CLI names it (for example sonnet, gpt-5, opencode/big-pickle). Empty: the CLI\'s default.'}>
        <div className="pi-models">
          {['claude', 'codex', 'opencode'].map((cli) => (
            <label className="pi-model" key={cli}><span>{ImproverModel.cliLabel(cli)}</span>
              <input type="text" className="settings-input settings-input-compact" data-pi-model={cli} defaultValue={s.models[cli] ?? ''} placeholder="CLI's default" spellCheck={false} ref={onNativeChange<HTMLInputElement>((el) => { void redrawUnlessSaved({ models: { [cli]: el.value.trim() } }); })} /></label>
          ))}
        </div>
      </PiField>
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

/** The window to edit the improver prompt: the app's Markdown editor (wrapped, never re-created), or a textarea. */
function TemplateEditor({ store, info }: { store: ImproverStore; info: PiInfo }) {
  const host = React.useRef<HTMLDivElement>(null);
  const errorRef = React.useRef<HTMLDivElement>(null);
  const start = info.settings.template || info.defaultTemplate || ImproverModel.DEFAULT_TEMPLATE;
  const handle = React.useRef<{ text(): string; setText(t: string): void } | null>(null);
  const areaRef = React.useRef<HTMLTextAreaElement>(null);
  // Where the Markdown editor is not loaded, the prompt is edited in a textarea.
  const plain = !editorAvailable();
  const close = React.useCallback(() => { store.editor = null; store.set({ ...store.snap }); }, [store]);
  const save = React.useCallback(async () => {
    const t = handle.current!.text();
    const box = errorRef.current!;
    if (!t.trim()) { box.textContent = 'The improver prompt is empty: Reset to default to start again.'; box.hidden = false; return; }
    if (t.length > ImproverModel.MAX_TEMPLATE) { box.textContent = `Longer than ${ImproverModel.MAX_TEMPLATE} characters.`; box.hidden = false; return; }
    const ok = await store.save({ template: t === (info.defaultTemplate || ImproverModel.DEFAULT_TEMPLATE) ? null : t });
    if (ok) { store.draw(); close(); } else { box.textContent = 'Not saved.'; box.hidden = false; }
  }, [store, info, close]);
  React.useEffect(() => {
    const el = host.current!;
    if (editorAvailable()) {
      const view = editor.createCodeEditor(el as HTMLElement, { doc: start, language: 'markdown', wrap: true });
      handle.current = { text: () => editor.getText(view), setText: (t) => editor.setText(view, t) };
      (view as { focus?: () => void }).focus?.();
    } else {
      const area = areaRef.current!;
      area.value = start;
      handle.current = { text: () => area.value, setText: (t) => { area.value = t; } };
      area.focus();
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } };
    const onSave = (e: Event) => { e.stopPropagation(); void save(); };
    const stopKeys = listenOnBothWindows('document', 'keydown', onKey as (event: Event) => void, { capture: true });
    el.addEventListener('cm-save', onSave);
    return () => { stopKeys(); el.removeEventListener('cm-save', onSave); };
  }, [start, close, save]);
  return (
    <OverlayPortal kind="dialog">
      <div className="add-project-overlay gg-dialog-overlay" data-react-owned="">
        <div className="add-project-dialog gg-dialog pi-dialog pi-template-dialog" role="dialog" aria-modal="true" aria-label="Improver prompt">
          <h3>Improver prompt</h3>
          <div className="gg-dialog-body">
            <div className="pi-template-host" ref={host}>{plain ? <textarea className="gg-field-input pi-text" ref={areaRef}></textarea> : null}</div>
            <div className="pi-placeholders">
              {(info.placeholders || ImproverModel.PLACEHOLDERS).map((p) => <div key={p.name}><code>{p.name}</code>{` ${p.description}`}</div>)}
              <div>After the prompt the app adds, out of sight: the session's CLI, its last turns and the commands, skills and MCP servers it has, with how to call them and the instruction to use one when it clearly fits the task.</div>
            </div>
          </div>
          <div className="gg-dialog-error" role="alert" hidden ref={errorRef}></div>
          <div className="add-project-actions">
            <button type="button" className="add-project-cancel-btn" data-act="default" onClick={() => handle.current?.setText(info.defaultTemplate || ImproverModel.DEFAULT_TEMPLATE)}>Reset to default</button>
            <span className="pi-spacer"></span>
            <button type="button" className="add-project-cancel-btn" data-act="cancel" onClick={close}>Cancel</button>
            <button type="button" className="add-project-add-btn" data-act="save" onClick={() => { void save(); }}>Save</button>
          </div>
        </div>
      </div>
    </OverlayPortal>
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
      {store.editor ? <TemplateEditor store={store} info={store.editor.info} /> : null}
    </div>
  );
}

export type SectionStores = { knowledge: KnowledgeStore; improver: ImproverStore };
