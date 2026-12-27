// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Commands palette (controller.ts) does with the selected entry:
// insert, copy, run (asking first when the rules say so), confirm or cancel
// that question, open the docs; and the window of its own.
import * as CatalogModel from '../../../../shared/src/command-catalog-model';
import type { CatalogSessionState, CommandCatalog, CommandDoc } from '../../../../shared/src/command-catalog-model';
import { cleanDisplayName } from '../../ui/utils';
import { flashButtonText } from '../viewer/viewer-toolbar';
import { catalogApi } from './palette-catalog';
import { openSkillFile } from './skill-usage';
import type { CommandPaletteController, Confirm, Palette, Session } from './controller';

/** The selected entry of an open palette with its catalog. */
type Picked = { p: Palette; target: CommandCatalog['target']; entry: CommandDoc };
/** What is about to be typed, and what the session and the user said when it was picked. */
type Typing = Picked & { action: string; state: CatalogSessionState; confirmed: boolean };

/** The text of a command on the clipboard. The commands window (commands.html) has no file viewer, so no flash there. */
async function copyInsertion(text: string, el: HTMLElement | null, inWindow: boolean): Promise<void> {
  await catalogApi().writeClipboard(text.trimEnd());
  const btn = el?.querySelector<HTMLElement>('[data-act="copy"]');
  if (btn && !inWindow) flashButtonText(btn, 'Copied');
}

/** The actions that type nothing: the question's cancel, the skill's file, the docs. Null for the others. */
function asideAction(controller: CommandPaletteController, { p, entry }: Picked, action: string): Promise<unknown> | null {
  if (action === 'cancel') {
    p.confirm = null;
    controller.render(true);
    return Promise.resolve();
  }
  if (action === 'open-file') return openSkillFile(p.usage?.[entry.id]?.file);
  if (action !== 'docs') return null;
  if (entry.docUrl) catalogApi().openExternal(entry.docUrl);
  return Promise.resolve();
}

/** The action asked for, as the entry and its question make it; null when there is nothing to do. */
function settledAction({ p, entry }: Picked, requested: string, mode: string | null): string | null {
  const action = requested === 'primary' ? mode : requested;
  if (action !== 'confirm') return action;
  if (!p.confirm || p.confirm.id !== entry.id) return null;
  const asked = p.confirm.action;
  p.confirm = { ...p.confirm, done: true };
  return asked;
}

function ask(controller: CommandPaletteController, p: Palette, confirm: Confirm): true {
  p.confirm = confirm;
  controller.render(true);
  return true;
}

/** True when the text must not go yet: it cannot run, or a question is asked first. */
function heldBack(controller: CommandPaletteController, typing: Typing, inChat: boolean): boolean {
  const { p, entry, action, state, confirmed } = typing;
  if (action === 'run') {
    if (!CatalogModel.canRun(entry, { target: typing.target, state }).ok) return true;
    const question = CatalogModel.needsConfirm(entry);
    return !!question && !confirmed && ask(controller, p, { id: entry.id, action: 'run', question });
  }
  if (inChat || action !== 'insert' || state !== 'attention' || confirmed) return false;
  return ask(controller, p, { id: entry.id, action: 'insert', question: CatalogModel.stateNotice(entry, state) });
}

async function typeCommand(controller: CommandPaletteController, typing: Typing, text: string): Promise<void> {
  const { p, action } = typing;
  const target = controller.target();
  const sessionId = target ? target.sessionId : p.sessionId;
  // In Chat mode Insert goes to the box on screen, so no question about the terminal.
  let inChat = action === 'insert' && (controller.host.chatInsert?.(sessionId, text, 'command') ?? false);
  if (typeof inChat !== 'boolean') inChat = await inChat;
  if (heldBack(controller, typing, inChat)) return;
  if (p.pinned || p.window) {
    p.confirm = null;
    controller.render();
  } else controller.close();
  if (inChat) return;
  controller.send(sessionId, text, { run: action === 'run' });
  controller.focusTerminal(sessionId);
}

async function actOnEntry(controller: CommandPaletteController, picked: Picked, requested: string): Promise<void> {
  const aside = asideAction(controller, picked, requested);
  if (aside !== null) {
    await aside;
    return;
  }
  const { p, entry, target } = picked;
  const state = controller.state(p.sessionId);
  const insertion = CatalogModel.insertionFor(entry, { target });
  const action = settledAction(picked, requested, insertion ? insertion.mode : null);
  if (!action) return;
  const confirmed = !!(p.confirm && p.confirm.done && p.confirm.id === entry.id);
  if (action === 'copy') {
    if (insertion) await copyInsertion(insertion.text, controller.el, controller.host.inWindow);
    return;
  }
  if (insertion?.mode !== 'insert') return;
  await typeCommand(controller, { p, entry, target, action, state, confirmed }, insertion.text);
}

/** Insert, copy, run (asking first when the rules say so), confirm or cancel that question, open the docs. */
export async function actOnPalette(controller: CommandPaletteController, requested: string): Promise<void> {
  const p = controller.palette;
  if (!p?.catalog) return;
  if (controller.onInstallers()) {
    await controller.installers.act(requested);
    return;
  }
  const entry = controller.entries().at(p.selected);
  if (entry) await actOnEntry(controller, { p, target: p.catalog.target, entry }, requested);
}

/** The palette's session: the one in front, or the one known by its id. */
function paletteSession(controller: CommandPaletteController, p: Palette): Session {
  const target = controller.target();
  if (target && target.sessionId === p.sessionId) return target.session;
  return controller.host.sessionMap().get(p.sessionId) || {};
}

/** What the commands window is opened with. */
function windowRequest(p: Palette, session: Session) {
  return {
    sessionId: p.sessionId,
    runtime: session.runtime || null,
    type: session.type || null,
    title: cleanDisplayName(session.name || session.aiTitle || session.summary || ''),
    cli: p.catalog && p.catalog.target === 'terminal' ? p.catalog.cli : null,
    ...(session.projectPath && { folder: session.projectPath }),
  };
}

/** The palette's session in a window of its own (main.js openCommandsWindow); the one in the page closes. */
export function openPaletteWindow(controller: CommandPaletteController): void {
  const p = controller.palette;
  if (!p) return;
  catalogApi().openCommandsWindow(windowRequest(p, paletteSession(controller, p)));
  controller.close();
}
