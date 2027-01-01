// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings sections that draw themselves: Editor (editor-settings.js),
// Node Knowledge (project-knowledge-settings.js) and Prompt improver
// (ImproverSection.tsx). Each draws again where the legacy section did (a new
// snapshot, drawn anew), with the same markup, api calls and order.
import * as React from 'react';
import { activeElementInPage } from '../sidebar/owner-document';
import { maybe } from '../../../common/maybe';
import * as SettingsModel from '../../../../shared/src/settings-model';
import { editorGlobal } from '../../editor/factories';
import { knInstallAgents } from '../knowledge/agents';
import { onNativeChange, Store } from './section-store';
import type { ImproverStore } from './ImproverSection';
import { knShowConfigValues } from './knowledge-config';
import type { KnowledgeBinaryAnswer } from '../../../common/ipc/settings-answers';
import { isList, isRecord } from '../../../common/unknown-values';

const esc = (s: unknown) => {
  const sent: unknown = s ?? '';
  return String(sent).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
};

// --- Editor ---

type EditorPrefs = {
  names(): string[];
  label(name: string): string;
  get(name: string): boolean;
  set(name: string, on: boolean): void;
  onChange(fn: () => void): () => void;
};

/** The section's preferences in its order, with their help: the shared catalog's, as on the phone. */
export const EDITOR_SETTINGS = SettingsModel.EDITOR_PREFS.map(({ name, help }) => ({ name, help }));

export type EditorPref = { name: string; label: string; on: boolean };

/** The section's content for the preferences the editor has: its title and a switch each; nothing without any. */
export function EditorFields({ prefs, onToggle }: Readonly<{ prefs: EditorPref[]; onToggle?: (name: string, on: boolean) => void }>): React.ReactElement | null {
  const fields = EDITOR_SETTINGS.flatMap((setting) => {
    const pref = prefs.find((p) => p.name === setting.name);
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
            <label className="settings-toggle">
              <input type="checkbox" className="sv-editor-pref" data-pref={setting.name} defaultChecked={pref.on} ref={onNativeChange<HTMLInputElement>((el) => onToggle?.(setting.name, el.checked))} />
              <span className="settings-toggle-slider"></span>
            </label>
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
      ref.current?.querySelectorAll<HTMLInputElement>('.sv-editor-pref').forEach((input) => {
        input.checked = prefs.get(String(input.dataset.pref));
      });
    });
  }, [prefs]);
  if (!prefs) return <div className="settings-section" id="sv-editor" ref={ref}></div>;
  const list = prefs.names().map((name) => ({ name, label: prefs.label(name), on: prefs.get(name) }));
  const any = EDITOR_SETTINGS.some((s) => list.some((p) => p.name === s.name));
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
/** Hands `onChange` what changed elsewhere; what it returns is for whoever waits for the change to be followed. */
type Follow = (onChange: (event?: { reason?: string }) => unknown) => void;

export class KnowledgeStore extends Store<KnowledgeSnap> {
  el: HTMLElement | null = null;
  private drawing = 0;
  values: Record<string, string> | null = null;
  private options: { follow?: Follow } = {};
  constructor() {
    super({ kind: 'empty' });
  }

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
      if (cfg && !cfg.error) {
        values = cfg.values;
        keys = cfg.keys;
      }
    }
    this.values = values;
    this.set({ kind: 'drawn', bin, values, keys });
    this.followChanges(options, current);
  }

  /** Follows what changes elsewhere while this drawing is the one on the page. */
  private followChanges(options: { follow?: Follow }, current: () => boolean): void {
    if (typeof options.follow !== 'function') return;
    options.follow(async ({ reason } = {}) => {
      if (!current()) return;
      if (reason === 'config') await this.readConfigAgain(current);
      else if (reason === 'binary' || reason === 'latest') this.redrawWhenFree(current, options);
    });
  }

  /** The settings were changed elsewhere: read and shown again, where there are some on the page. */
  private async readConfigAgain(current: () => boolean): Promise<void> {
    if (!this.values) return;
    const cfg = await kapi()
      .getKnowledgeConfig()
      .catch(() => null);
    if (!current() || !cfg || cfg.error) return;
    this.values = cfg.values;
    this.showValues(activeElementInPage());
  }

  /** The program changed: the section is drawn again, once a text field being typed in is left. */
  private redrawWhenFree(current: () => boolean, options: { follow?: Follow }): void {
    const redraw = () => {
      if (current()) void this.render(options);
    };
    const typing = activeElementInPage();
    if (typing && Reflect.get(typing, 'type') === 'text' && this.el?.contains(typing)) typing.addEventListener('blur', redraw, { once: true });
    else redraw();
  }

  /** CBM's settings as read into the controls, all but a field being typed in. */
  showValues(focused: Element | null): void {
    if (this.el) knShowConfigValues(this.el, this.values || {}, focused);
  }

  async change(input: HTMLInputElement | HTMLSelectElement): Promise<void> {
    input.onblur = null; // What was typed is saved now: nothing older is put back when the field is left.
    const key = String(input.dataset.knKey);
    const value = input.type === 'checkbox' ? String(input.checked) : input.value.trim();
    const r = maybe(await kapi().setKnowledgeConfig(key, value));
    if (r?.error) {
      this.say(r.error, true);
      if (input.type !== 'checkbox' && this.values) input.value = this.values[key] ?? '';
      return;
    }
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
  if (!store) {
    store = new KnowledgeStore();
    knowledgeStores.set(el, store);
  }
  store.el = el;
  return store.render(options);
}

function KnField({ label, help, children }: Readonly<{ label: string; help: string; children: React.ReactNode }>) {
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">{label}</span>
        {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the help is written in this file, and what it names of the computer goes through esc() */}
        <div className="settings-description" dangerouslySetInnerHTML={{ __html: help }}></div>
      </div>
      <div className="settings-field-control">{children}</div>
    </div>
  );
}

export function KnControl({ fieldKey, value, keys, onChange }: Readonly<{ fieldKey: string; value: string | undefined; keys: Record<string, unknown>; onChange: (el: HTMLInputElement | HTMLSelectElement) => void }>) {
  const ref = onNativeChange<HTMLInputElement & HTMLSelectElement>(onChange);
  const kind = keys[fieldKey];
  const id = `sv-kn-${fieldKey}`;
  if (kind === 'bool')
    return (
      <label className="settings-toggle">
        <input type="checkbox" id={id} data-kn-key={fieldKey} defaultChecked={value === 'true'} ref={ref} />
        <span className="settings-toggle-slider"></span>
      </label>
    );
  if (isList(kind)) {
    return (
      <select className="settings-select" id={id} data-kn-key={fieldKey} defaultValue={kind.includes(value) ? value : undefined} ref={ref}>
        {kind.map(String).map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
    );
  }
  return <input type="text" className="settings-input settings-input-compact kn-config-input" id={id} data-kn-key={fieldKey} defaultValue={value ?? ''} placeholder={kind === 'limit' ? 'off' : undefined} spellCheck={false} ref={ref} />;
}

/** The program found, as HTML: its version and where it is from, that it is too old or that there is a newer one, its path. */
function knFoundHelp(found: NonNullable<Binary['found']>, bin: Binary): string {
  const sourceText = (SettingsModel.KNOWLEDGE_SOURCE_LABELS as Record<string, string>)[found.source || ''] || '';
  const tooOld = found.ok ? '' : ` · <span class="kn-error-text">too old: ${esc(bin.minimum)} or later</span>`;
  const newer = bin.updateAvailable ? ` · ${esc(bin.latest)} is out` : '';
  return `${esc(found.version)}, ${esc(sourceText)}${tooOld}${newer}<br><span class="kn-mono">${esc(found.path)}</span>`;
}

/** What the section says about the program found, or that there is none, as HTML. */
function knProgramHelp(bin: Binary): string {
  if (bin.found) return knFoundHelp(bin.found, bin);
  return `Not found. The Node Knowledge tab can download ${esc(bin.pinned || '')} into <span class="kn-mono">${esc(bin.installDir || '')}</span>.`;
}

/** Downloads CBM, saying why when it could not. */
function KnDownloadButton({ store, rerender }: Readonly<{ store: KnowledgeStore; rerender: () => void }>) {
  const download = async (button: HTMLButtonElement) => {
    button.disabled = true;
    store.say('Downloading…');
    const r = maybe(await kapi().knowledgeDownloadBinary());
    if (r?.error) {
      store.say(r.error, true);
      button.disabled = false;
      return;
    }
    rerender();
  };
  return (
    <button className="settings-check-updates-btn" data-kn-act="download" onClick={(e) => void download(e.currentTarget)}>
      Download
    </button>
  );
}

/** The program CBM runs as, with the buttons that choose it, go back to the default or download it. */
function KnBinaryField({ store, bin }: Readonly<{ store: KnowledgeStore; bin: Binary }>) {
  const found = bin.found;
  const rerender = () => {
    void store.render();
  };
  const pick = async () => {
    const r = maybe(await kapi().knowledgePickBinary());
    if (!r?.canceled) rerender();
  };
  const toDefault = async () => {
    await kapi().setKnowledgeGlobal({ binaryPath: '' });
    rerender();
  };
  return (
    <KnField label="codebase-memory-mcp" help={knProgramHelp(bin)}>
      <button className="settings-check-updates-btn" data-kn-act="pick" onClick={() => void pick()}>
        Choose…
      </button>
      {found?.source === 'settings' ? (
        <button className="settings-check-updates-btn" data-kn-act="default" onClick={() => void toDefault()}>
          Use the default
        </button>
      ) : null}
      {!found && bin.canDownload ? <KnDownloadButton store={store} rerender={rerender} /> : null}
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
      {SettingsModel.KNOWLEDGE_CONFIG_FIELDS.filter((f) => f.key in keys).map((field) => (
        <KnField key={field.key} label={field.label} help={esc(field.help)}>
          <KnControl fieldKey={field.key} value={values[field.key]} keys={keys} onChange={change} />
        </KnField>
      ))}
      <KnField
        label="Lens"
        help={'codebase-memory-mcp\'s own web view of the graph, shown in the Node Knowledge tab. <span class="kn-error-text">No login</span>: any program on this computer can open it and, through it, read every index or start and delete one. It listens on 127.0.0.1 only; never publish its port through a tunnel.'}
      >
        <KnControl fieldKey="ui_enabled" value={values.ui_enabled} keys={keys} onChange={change} />
        <input type="text" className="settings-input settings-input-compact kn-config-input" data-kn-key="ui_port" defaultValue={values.ui_port || '9749'} aria-label="Port" title="Port" ref={onNativeChange<HTMLInputElement>(change)} />
      </KnField>
    </>
  );
}

export function KnowledgeSection({ store }: Readonly<{ store: KnowledgeStore }>): React.ReactElement {
  const snap = React.useSyncExternalStore(store.subscribe, store.get);
  const ref = React.useCallback(
    (el: HTMLDivElement | null) => {
      if (el) store.el = el;
    },
    [store],
  );
  const change = (el: HTMLInputElement | HTMLSelectElement) => {
    void store.change(el);
  };
  let content: React.ReactNode = null;
  if (snap.kind === 'looking') {
    content = (
      <>
        <div className="settings-section-title">Node Knowledge</div>
        <div className="settings-description">Looking for codebase-memory-mcp…</div>
      </>
    );
  } else if (snap.kind === 'drawn') {
    const { bin, values, keys } = snap;
    const found = bin.found;
    content = (
      <React.Fragment key={store.seq}>
        <div className="settings-section-title">Node Knowledge</div>
        <KnBinaryField store={store} bin={bin} />
        {found?.ok ? (
          <KnField label="Your agents" help={"codebase-memory-mcp's installer registers it with every coding agent on this computer (Claude Code, Codex and many more), with its skill, hooks and graph agents. You see what it would change before it runs."}>
            <button
              className="settings-check-updates-btn"
              data-kn-act="agents"
              onClick={() => {
                void knInstallAgents(() => store.say('codebase-memory-mcp is set up for your agents. Restart them to load it.'));
              }}
            >
              Set up…
            </button>
          </KnField>
        ) : null}
        {values ? <KnOwnSettings values={values} keys={keys} change={change} /> : null}
        <div className="settings-description kn-settings-saved" data-kn-saved=""></div>
      </React.Fragment>
    );
  }
  return (
    <div className="settings-section" id="sv-knowledge" ref={ref}>
      {content}
    </div>
  );
}

export { ImproverSection, ImproverStore } from './ImproverSection';

export type SectionStores = { knowledge: KnowledgeStore; improver: ImproverStore };
