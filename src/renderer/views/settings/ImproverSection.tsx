// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Prompt improver section of the Settings (prompt-improver-settings.js):
// it draws again where the legacy section did, with the same markup, api calls
// and order.
import * as React from 'react';
import { activeElementInPage } from '../sidebar/owner-document';
import * as ImproverModel from '../../../../shared/src/prompt-improver-model';
import { onNativeChange, Store } from './section-store';
import { TemplateEditor } from './TemplateEditor';
import type { ImproverInfoAnswer, ImproverSavedAnswer, ImproverSettingsAnswer } from '../../../common/ipc/settings-answers';
import { present } from '../../../common/present';

type PiInfo = ImproverInfoAnswer;
/** The preload's prompt improver calls; an older preload reads none. */
type PiApi = {
  getPromptImproverSettings?: () => Promise<PiInfo>;
  setPromptImproverSettings(changes: object): Promise<ImproverSavedAnswer | null>;
  onPromptImproverSettingsChanged?: (listener: (settings: ImproverSettingsAnswer) => void) => (() => void) | undefined;
};
const papi = (): PiApi => window.api;

const PI_CLI_OPTIONS = [
  { value: 'session', label: "The session's CLI" },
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
  constructor() {
    super({ kind: 'none' });
  }

  draw(focusRow: number | null = null): void {
    if (this.info) this.set({ kind: 'drawn', info: this.info, focusRow });
  }

  showError(message: string): void {
    const box = this.el?.querySelector<HTMLElement>('.pi-settings-error');
    if (!box) return;
    box.textContent = message || '';
    box.hidden = !message;
  }

  async save(changes: object): Promise<boolean> {
    const res = await papi().setPromptImproverSettings(changes);
    if (!res || !res.ok) {
      this.showError((res && res.error) || 'Not saved.');
      return false;
    }
    this.info = { ...present(this.info, 'settings read'), settings: res.settings };
    this.showError('');
    return true;
  }

  /** Stops following changes made elsewhere: the listener holds the section, which the next page replaces. */
  dispose(): void {
    this.unfollow?.();
    this.unfollow = undefined;
  }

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
        if (!this.el.contains(active)) {
          this.draw();
          return;
        }
        const rows = [...this.el.querySelectorAll('.settings-field')];
        const at = rows.findIndex((row) => row === active);
        if (at < 0) return;
        this.draw(at);
      });
    }
  }
}

function PiField({ label, help, wide, children }: Readonly<{ label: string; help: string; wide?: boolean; children: React.ReactNode }>) {
  return (
    <div className={`settings-field${wide ? ' settings-field-wide' : ''}`}>
      <div className="settings-field-info">
        <span className="settings-label">{label}</span>
        {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- help is a literal text of this file at every caller */}
        <div className="settings-description" dangerouslySetInnerHTML={{ __html: help }}></div>
      </div>
      <div className="settings-field-control">{children}</div>
    </div>
  );
}

/** A model for each CLI. */
function PiModels({ models, save }: Readonly<{ models: ImproverSettingsAnswer['models']; save: (changes: object) => Promise<void> }>) {
  return (
    <PiField label="Models" wide help={"A model for each CLI, as the CLI names it (for example sonnet, gpt-5, opencode/big-pickle). Empty: the CLI's default."}>
      <div className="pi-models">
        {['claude', 'codex', 'opencode'].map((cli) => (
          <label className="pi-model" key={cli}>
            <span>{ImproverModel.cliLabel(cli)}</span>
            <input
              type="text"
              className="settings-input settings-input-compact"
              data-pi-model={cli}
              defaultValue={models[cli] ?? ''}
              placeholder="CLI's default"
              spellCheck={false}
              ref={onNativeChange<HTMLInputElement>((el) => {
                void save({ models: { [cli]: el.value.trim() } });
              })}
            />
          </label>
        ))}
      </div>
    </PiField>
  );
}

/** A native listener's ref, for a text field, a checkbox or a list. */
type PiRef = (el: (HTMLInputElement & HTMLSelectElement) | null) => void;

/** Who rewrites the prompt, and what goes with it. */
function PiChoices({ settings: s, engines, onPi }: Readonly<{ settings: ImproverSettingsAnswer; engines: typeof PI_CLI_OPTIONS; onPi: PiRef }>) {
  return (
    <>
      <PiField label="CLI that rewrites" help="Who rewrites the prompt. The commands and skills offered are always those of the session the prompt is for.">
        <select className="settings-select" data-pi="engine" defaultValue={engines.some((o) => o.value === s.engine) ? s.engine : undefined} ref={onPi}>
          {engines.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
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
    </>
  );
}

/** The buttons that open the improver prompt's window and go back to the default one. */
function PiTemplateActions({ store, info, custom }: Readonly<{ store: ImproverStore; info: PiInfo; custom: boolean }>) {
  const reset = async () => {
    if (await store.save({ template: null })) store.draw();
  };
  return (
    <div className="pi-template-actions">
      <button
        type="button"
        className="settings-check-updates-btn"
        data-pi-act="edit"
        onClick={() => {
          store.editor = { info };
          store.set({ ...store.snap });
        }}
      >
        Edit improver prompt…
      </button>
      {custom ? (
        <button
          type="button"
          className="settings-check-updates-btn"
          data-pi-act="reset"
          onClick={() => {
            void reset();
          }}
        >
          Reset to default
        </button>
      ) : null}
    </div>
  );
}

function ImproverContent({ store, info }: Readonly<{ store: ImproverStore; info: PiInfo }>) {
  const s = info.settings;
  const clis = info.clis || [];
  const redrawUnlessSaved = async (changes: object) => {
    if (!(await store.save(changes))) store.draw();
  };
  const onPi = onNativeChange<HTMLInputElement & HTMLSelectElement>((input) => {
    const el: HTMLInputElement = input;
    const key = String(input.dataset.pi);
    let value: unknown = el.type === 'checkbox' ? el.checked : el.value;
    if (el.type === 'number') value = parseInt(el.value, 10);
    void redrawUnlessSaved({ [key]: value });
  });
  const toggle = (key: string, on: boolean) => (
    <label className="settings-toggle">
      <input type="checkbox" data-pi={key} defaultChecked={on} ref={onPi} />
      <span className="settings-toggle-slider"></span>
    </label>
  );
  // Read before the rest: the CLIs offered are the ones installed, and the chosen one.
  const engines = PI_CLI_OPTIONS.filter((o) => o.value === 'session' || clis.includes(o.value) || o.value === s.engine);
  const custom = !!s.template;
  return (
    <>
      <div className="settings-section-title">Prompt improver</div>
      <PiField
        label="Prompt improver"
        help="A button next to Commands in a session (and on the phone, next to “/”) rewrites the prompt you are writing, with the commands, skills and MCP servers the session has. It runs the CLI you are signed in to, once and out of sight, on your subscription: no API key. The prompt is never sent for you."
      >
        {toggle('enabled', s.enabled)}
      </PiField>
      <PiField label="Ask first on the phone" help="The phone asks before improving. On the desktop the Improve window is the question.">
        {toggle('confirm', s.confirm)}
      </PiField>
      <PiChoices settings={s} engines={engines} onPi={onPi} />
      <PiModels models={s.models} save={redrawUnlessSaved} />
      <PiField label="Time limit" help="Seconds before a run is stopped (20 to 600).">
        <input type="number" className="settings-input settings-input-compact" data-pi="timeoutSec" min="20" max="600" defaultValue={String(s.timeoutSec)} ref={onPi} />
      </PiField>
      <PiField label="Improver prompt" help={`The instructions the CLI follows to rewrite a prompt. ${custom ? 'Yours.' : 'The default one.'} The context the app adds after it is not shown in the editor.`}>
        <PiTemplateActions store={store} info={info} custom={custom} />
      </PiField>
      <div className="pi-settings-error" role="alert" hidden></div>
    </>
  );
}

/** The window to edit the improver prompt. */
function ImproverTemplate({ store, info }: Readonly<{ store: ImproverStore; info: PiInfo }>) {
  const usual = info.defaultTemplate || ImproverModel.DEFAULT_TEMPLATE;
  const save = async (template: string | null) => {
    if (!(await store.save({ template }))) return 'Not saved.';
    store.draw();
    return null;
  };
  return (
    <TemplateEditor
      title="Improver prompt"
      text={info.settings.template || usual}
      usual={usual}
      max={ImproverModel.MAX_TEMPLATE}
      save={save}
      onClose={() => {
        store.editor = null;
        store.set({ ...store.snap });
      }}
    >
      {(info.placeholders || ImproverModel.PLACEHOLDERS).map((p) => (
        <div key={p.name}>
          <code>{p.name}</code>
          {` ${p.description}`}
        </div>
      ))}
      <div>After the prompt the app adds, out of sight: the session's CLI, its last turns and the commands, skills and MCP servers it has, with how to call them and the instruction to use one when it clearly fits the task.</div>
    </TemplateEditor>
  );
}

export function ImproverSection({ store }: Readonly<{ store: ImproverStore }>): React.ReactElement {
  const snap = React.useSyncExternalStore(store.subscribe, store.get);
  const ref = React.useCallback(
    (el: HTMLDivElement | null) => {
      if (el) store.el = el;
    },
    [store],
  );
  React.useLayoutEffect(() => {
    store.afterDraw?.();
  }, [snap, store]);
  React.useLayoutEffect(() => {
    if (snap.kind !== 'drawn' || snap.focusRow === null || !store.el) return;
    const row = [...store.el.querySelectorAll<HTMLElement>('.settings-field')].at(snap.focusRow);
    if (!row) return;
    row.tabIndex = -1;
    row.focus({ preventScroll: true });
  }, [snap, store]);
  const hidden = snap.kind !== 'drawn';
  return (
    <div className="settings-section" id="sv-prompt-improver" ref={ref} hidden={hidden}>
      {snap.kind === 'drawn' ? (
        <React.Fragment key={store.seq}>
          <ImproverContent store={store} info={snap.info} />
        </React.Fragment>
      ) : null}
      {store.editor ? <ImproverTemplate store={store} info={store.editor.info} /> : null}
    </div>
  );
}
