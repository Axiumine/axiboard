// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Installers tab of the Commands palette: its state and what its buttons
// do. The list, the last runs and the settings come from the main process
// (installers/ipc.ts) the first time the tab is opened, and with every change
// from then on. The palette (controller.ts) keeps what both kinds of tab share:
// the search, the row selected and the question asked before a pick.
// InstallersTab.tsx draws it.
import { categoriesOf, nameOf, searchInstallers } from '../../../common/installers/model';
import type { Installer, InstallerFields } from '../../../common/installers/model';
import { narrowed } from '../../../common/narrow';
import { fieldsIn, isList, messageIn } from '../../../common/unknown-values';
import { cliName, engineFor, installPrompt } from '../../../common/installers/prompt';
import type { InstallerSettings } from '../../../common/installers/prompt';
import type { InstallerRun, InstallersState } from '../../../common/installers/state';
import * as CatalogModel from '../../../../shared/src/command-catalog-model';
import type { CommandCatalog, CommandDoc } from '../../../../shared/src/command-catalog-model';
import { readTuiPrompt, rowsFromXterm, typeKeys } from '../prompt-improver/tui-prompt-reader';
import type { CommandPaletteController, Confirm, Palette } from './controller';

export const INSTALLERS_TAB = 'installers';
const CATEGORIES_KEY = 'commandPalette.installerCategories';

/** The actions a question is kept for, to run once it is answered. */
const CONFIRMED: readonly unknown[] = ['run', 'insert', 'background', 'delete'];
const isConfirmAction = (action: unknown): action is Confirm['action'] => CONFIRMED.includes(action);

/** A terminal whose screen can be read (the page's xterm; not the stand-in of a window that has none). */
type Screen = NonNullable<Parameters<typeof rowsFromXterm>[0]>;
const isScreen = (terminal: object | undefined): terminal is Screen => typeof fieldsIn(terminal).rows === 'number';

/** The prompt of an install, as the catalog's rules (canRun, stateNotice) see what is typed at a CLI's prompt. */
export const AS_COMMAND: Pick<CommandDoc, 'kind'> = { kind: 'custom' };

const NO_PROMPT = 'The CLI does not show its prompt now. It may be asking you something in the terminal';

/** What the tab asks the palette it is in. */
type InPalette = Pick<CommandPaletteController, 'host' | 'palette' | 'target' | 'state' | 'send' | 'close' | 'render' | 'redraw' | 'focusTerminal'>;

/** The entry being written: a new one (no id), or one that changes. */
export interface InstallerDraft extends InstallerFields {
  id: string | null;
}

/** What an action works on: the entry, and the palette, the session and the settings as they were when it was asked. */
interface Moment {
  installer: Installer;
  p: Palette;
  catalog: CommandCatalog;
  settings: InstallerSettings;
  runs: InstallersState['runs'];
  sessionId: string;
}

/** What is asked before an action; with `expect`, in a dialog. */
type Question = Pick<Confirm, 'question' | 'expect'>;

/** The categories the list was narrowed to the last time; null is all of them. */
function rememberedCategories(): string[] | null {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(CATEGORIES_KEY) ?? 'null');
    return isList(kept) ? kept.map(String) : null;
  } catch { return null; }
}

export const isUnderWay = (run: InstallerRun | undefined): boolean => run?.status === 'waiting' || run?.status === 'running';

export class InstallersController {
  list: InstallersState | null = null;
  /** The form in place of the details, while one is open. */
  draft: InstallerDraft | null = null;
  /** Why the last thing asked could not be done. */
  error: string | null | undefined = null;
  private chosen: string[] | null = rememberedCategories();
  private unsubscribe: (() => void) | null = null;
  private readonly owner: InPalette;

  constructor(owner: InPalette) {
    this.owner = owner;
  }

  /** The tab was opened: the list as it is now, and its changes from here on. */
  async open(): Promise<void> {
    this.leave();
    this.unsubscribe ??= window.api.onInstallersChanged((list) => { this.show(list); });
    try { this.show(await window.api.getInstallers()); } catch (err) { this.fail(messageIn(err)); }
  }

  /** Another row or tab was chosen, or the palette closed: what was being written or said goes. */
  leave(): void {
    this.draft = null;
    this.error = null;
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /** A list that changed keeps the entry selected, wherever it is now. */
  private show(list: InstallersState): void {
    const id = this.selected()?.id;
    this.list = list;
    const p = this.owner.palette;
    if (p?.tab === INSTALLERS_TAB) p.selected = Math.max(0, this.shown().findIndex(entry => entry.id === id));
    this.owner.redraw();
  }

  private fail(error: string | undefined): void {
    this.error = error;
    this.owner.redraw();
  }

  // --- The list ---

  categories(): string[] {
    return categoriesOf(this.list?.installers ?? []);
  }

  /** The categories the list is narrowed to, of those there still are; null is all of them. */
  narrowedTo(): string[] | null {
    const there = this.categories().filter(category => this.chosen?.includes(category));
    return there.length > 0 ? there : null;
  }

  shown(): Installer[] {
    return searchInstallers(this.list?.installers ?? [], this.owner.palette?.query ?? '', this.narrowedTo());
  }

  selected(): Installer | undefined {
    return this.shown()[this.owner.palette?.selected ?? 0];
  }

  /** Adds a category to the ones shown, or takes it out; null shows them all. */
  toggleCategory(category: string | null): void {
    const now = this.narrowedTo() ?? [];
    if (category === null) this.narrowTo(null);
    else this.narrowTo(now.includes(category) ? now.filter(other => other !== category) : [...now, category]);
    this.select(null);
  }

  private narrowTo(categories: string[] | null): void {
    this.chosen = categories;
    try { localStorage.setItem(CATEGORIES_KEY, JSON.stringify(categories)); } catch { /* not remembered */ }
  }

  /** Selects an entry, or the first one, without taking the focus from where it is. */
  private select(id: string | null): void {
    const p = this.owner.palette;
    if (!p) return;
    p.selected = Math.max(0, this.shown().findIndex(entry => entry.id === id));
    p.confirm = null;
    this.owner.redraw();
  }

  // --- The form ---

  write(entry: Installer | null): void {
    const narrowed = this.narrowedTo() ?? [];
    this.error = null;
    this.draft = entry ? { ...entry } : { id: null, url: '', description: '', category: narrowed.length === 1 ? narrowed.join('') : '' };
    this.owner.redraw();
  }

  cancelDraft(): void {
    this.leave();
    this.owner.render(true);
  }

  /** Keeps what was written, and shows it whatever the search and the categories were. */
  async save(fields: InstallerFields): Promise<void> {
    const saved = await window.api.saveInstaller(this.draft?.id ?? null, fields);
    if (!saved.ok) { this.fail(saved.error); return; }
    this.leave();
    const p = this.owner.palette;
    if (!p) return;
    p.query = '';
    const narrowed = this.narrowedTo();
    if (narrowed && !narrowed.includes(fields.category)) this.narrowTo([...narrowed, fields.category]);
    this.select(saved.id);
  }

  // --- What is done with the entry selected ---

  async act(requested: string): Promise<void> {
    const at = this.moment();
    if (!at) return;
    const asked = at.p.confirm;
    this.error = null;
    at.p.confirm = null;
    if (requested === 'cancel' || requested === 'confirm') {
      this.owner.render(true);
      if (asked && requested === 'confirm') await this.run(asked.action, at);
      return;
    }
    const first = at.catalog.target === 'agent' ? 'insert' : 'copy';
    const action = requested === 'primary' ? first : requested;
    if (await this.intoChat(action, at)) return;
    const question = this.question(action, at);
    if (!question) { await this.run(action, at); return; }
    at.p.confirm = { id: at.installer.id, action: narrowed(action, isConfirmAction, 'an action that asks'), ...question };
    this.owner.render(true);
  }

  /** In Chat mode Insert writes the prompt in the chat's box: the terminal, and what is on it, is out of the way. */
  private async intoChat(action: string, { installer, p, catalog, settings, sessionId }: Moment): Promise<boolean> {
    if (action !== 'insert') return false;
    const prompt = installPrompt(installer, settings, catalog.cli);
    if (!await this.owner.host.chatInsert?.(sessionId, prompt, 'text')) return false;
    if (!p.pinned && !p.window) this.owner.close();
    else this.owner.redraw();
    return true;
  }

  private moment(): Moment | null {
    const p = this.owner.palette;
    const installer = this.selected();
    if (!p?.catalog || !this.list || !installer) return null;
    return { installer, p, catalog: p.catalog, settings: this.list.settings, runs: this.list.runs, sessionId: this.owner.target()?.sessionId ?? p.sessionId };
  }

  /** What to ask before an action, or null when it can be done at once. */
  private question(action: string, at: Moment): Question | null {
    const { installer: { url, origin }, settings } = at;
    if (action === 'insert') return this.insertQuestion(at);
    if (action === 'delete') return { question: `Delete ${nameOf(url).name} from the list?${origin === 'own' ? '' : ' Restore defaults in Settings → Installers brings it back.'}` };
    if (!settings.confirm) return null;
    if (action === 'run' && this.canRun(at)) return this.runQuestion(at);
    return action === 'background' ? this.backgroundQuestion(at) : null;
  }

  private insertQuestion({ catalog, sessionId }: Moment): Question | null {
    if (this.owner.state(sessionId) === 'attention') return { question: CatalogModel.stateNotice(AS_COMMAND, 'attention') };
    return this.hidesPrompt(catalog.cli) ? { question: `${NO_PROMPT}, and what you insert would answer it.` } : null;
  }

  private runQuestion({ installer, catalog }: Moment): Question {
    return {
      question: `The install prompt is typed in this session and sent. ${cliName(catalog.cli)} follows the steps of ${installer.url}.`,
      expect: 'You follow the install in the terminal of the session, where the agent can ask you something, and its answer there says how it went.',
    };
  }

  /**
   * Whether the terminal has something else where the CLI's prompt goes: a menu ("Update now", "Trust this folder?")
   * takes the keys of a prompt as its answer, and the session's state does not tell. Not known, so no, for a session
   * whose terminal is in another window.
   */
  private hidesPrompt(cli: string): boolean {
    const entry = this.owner.target()?.entry;
    const terminal = entry?.terminal;
    const rows = !entry?.shadow && isScreen(terminal) ? rowsFromXterm(terminal) : [];
    if (rows.length === 0) return false;
    const read = readTuiPrompt(rows, cli);
    return !read.confident && read.text === '';
  }

  private backgroundQuestion({ installer, catalog, settings, runs }: Moment): Question {
    const folder = this.owner.target()?.session.projectPath;
    const where = folder ? `in ${folder}` : "in this session's folder";
    const limit = `${settings.timeoutMin} minutes`;
    const waits = Object.values(runs).some(isUnderWay) ? ` Another install is under way: this one waits for it to end, and its ${limit} count from then.` : '';
    return {
      question: `${cliName(engineFor(settings, catalog.cli))} follows the steps of ${installer.url} ${where}, out of sight and with every permission given. It cannot ask you anything.`,
      expect: `Within ${limit} a notification tells you how it went. An install that takes longer is stopped, and the notification says so.${waits} You can change the limit in Settings → Installers.`,
    };
  }

  private canRun({ catalog, sessionId }: Moment): boolean {
    return CatalogModel.canRun(AS_COMMAND, { target: catalog.target, state: this.owner.state(sessionId) }).ok;
  }

  private async run(action: string, at: Moment): Promise<void> {
    const { installer } = at;
    if (action === 'insert') this.type(at, false);
    else if (action === 'run') this.typeAndSend(at);
    else if (action === 'copy') await window.api.writeClipboard(installPrompt(installer, at.settings, at.catalog.cli));
    else if (action === 'background') await this.runInBackground(at);
    else if (action === 'stop') await window.api.cancelInstaller(installer.id);
    else if (action === 'docs') void window.api.openExternal(installer.url);
    else if (action === 'delete') await window.api.deleteInstaller(installer.id);
    this.owner.redraw();
  }

  private async runInBackground({ installer, catalog, sessionId }: Moment): Promise<void> {
    const started = await window.api.runInstaller(installer.id, { sessionId, cli: catalog.cli });
    if (!started.ok) this.fail(started.error);
  }

  private typeAndSend(at: Moment): void {
    if (this.hidesPrompt(at.catalog.cli)) this.fail(`${NO_PROMPT}: answer it first.`);
    else if (this.canRun(at)) this.type(at, true);
  }

  /** The prompt in the session's own box, as if it was written there; with `run`, sent too. */
  private type({ installer, p, catalog, settings, sessionId }: Moment, run: boolean): void {
    const keys = typeKeys(installPrompt(installer, settings, catalog.cli));
    if (!p.pinned && !p.window) this.owner.close();
    this.owner.send(sessionId, keys, { run });
    this.owner.focusTerminal(sessionId);
  }
}
