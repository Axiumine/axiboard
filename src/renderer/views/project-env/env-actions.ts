// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Preload tab does: open a folder's file in the editor, make it, keep it out of Git, and what follows a draw.
import type { RefObject } from 'react';
import * as EnvFilesModel from '../../../../shared/src/env-files-model';
import { messageIn, present } from '../../../common/unknown-values';
import { editorNote, ensureEnvEditor, loadEnvFiles, showEnvError, told } from './env-editor';
import type { EnvPage } from './env-editor';
import { envMemory, envTabState, paintList, pickedEntry, wantedEntry } from './env-store';
import type { EnvEditor, Entry, Project, TabState } from './env-store';

export type Actions = { open(dir: string): Promise<void>; create(button: HTMLButtonElement, dir: string): Promise<void>; exclude(button: HTMLButtonElement, dir: string): Promise<void> };

/** One drawn tab: its project, its page, its sidebar's rows and the elements the actions write to. */
interface EnvContext {
  project: Project;
  body: HTMLElement;
  page: EnvPage;
  entries(state: TabState): Entry[];
  editorRef: RefObject<HTMLDivElement | null>;
  orderRef: RefObject<HTMLDivElement | null>;
}

function paintEnvOrder(line: HTMLDivElement | null, entry: Entry | undefined): void {
  if (!line) return;
  line.textContent = entry ? EnvFilesModel.loadOrderText(entry.kind) : '';
  line.hidden = !entry;
}

type FileRead = Awaited<ReturnType<typeof window.api.readProjectFile>> | { ok: false; error: string | undefined };

async function readEnvFile(dirPath: string): Promise<FileRead> {
  try {
    return await window.api.readProjectFile(dirPath, EnvFilesModel.ENV_FILE_NAME);
  } catch (err) {
    return { ok: false, error: messageIn(err) };
  }
}

/** Whether the user has gone elsewhere since the file was asked for. */
const overtaken = (ctx: EnvContext, host: HTMLDivElement, dirPath: string): boolean => !host.isConnected || ctx.page.selectedProject()?.id !== ctx.project.id || envTabState(ctx.project).selected !== dirPath;

/** Reads the folder's file into the editor, unless the user has gone elsewhere meanwhile. */
async function readIntoEditor(ctx: EnvContext, host: HTMLDivElement, ed: EnvEditor, entry: Entry): Promise<void> {
  const { project } = ctx;
  const dirPath = entry.path;
  const result = await readEnvFile(dirPath);
  if (overtaken(ctx, host, dirPath)) return;
  if (!result?.ok) {
    host.replaceChildren(editorNote(result?.error || 'Could not open the file.'));
    return;
  }
  ed.projectId = project.id;
  ed.dir = dirPath;
  host.replaceChildren(ed.host);
  const folder = entry.kind === 'project' ? project.name : `${project.name} · ${entry.label}`;
  const text = typeof result.content === 'string' ? result.content : '';
  ed.panel.open(`${folder} · ${EnvFilesModel.ENV_FILE_NAME}`, result.filePath || entry.filePath, text, result);
}

/** Whether the editor already holds that folder's file. */
const holds = (ed: EnvEditor, ctx: EnvContext, entry: Entry): boolean => ed.projectId === ctx.project.id && ed.dir === entry.path && ed.panel.filePath === entry.filePath;

async function openEnvFile(ctx: EnvContext, dirPath: string): Promise<void> {
  const st = envTabState(ctx.project);
  const entry = ctx.entries(st).find((item) => item.path === dirPath);
  if (!entry?.exists) return;
  const host = ctx.editorRef.current;
  if (!host) return;
  const ed = ensureEnvEditor(ctx.page);
  const same = holds(ed, ctx, entry);
  if (!same && ed.panel.filePath && !(await ed.panel.confirmLeave())) return;
  st.selected = dirPath;
  envMemory.repaint?.();
  paintEnvOrder(ctx.orderRef.current, entry);
  if (same) {
    host.replaceChildren(ed.host);
    return;
  }
  await readIntoEditor(ctx, host, ed, entry);
}

async function createEnvFile(ctx: EnvContext, button: HTMLButtonElement, dir: string): Promise<void> {
  const { project } = ctx;
  button.disabled = true;
  const result = await told(project.id, window.api.createProjectEnvFile(project.id, dir));
  if (!result?.ok) showEnvError(ctx.page, project.id, result?.error || 'Could not create the file.');
  await loadEnvFiles(project);
  if (!ctx.body.isConnected) return;
  paintList();
  if (result?.ok) await openEnvFile(ctx, dir);
}

async function excludeEnvFile(ctx: EnvContext, button: HTMLButtonElement, dir: string): Promise<void> {
  const { project } = ctx;
  button.disabled = true;
  const result = await told(project.id, window.api.excludeProjectEnvFile(project.id, dir));
  if (!result?.ok) showEnvError(ctx.page, project.id, result?.error || 'Could not change .git/info/exclude.');
  await loadEnvFiles(project);
  if (ctx.body.isConnected) paintList();
}

export function envActions(ctx: EnvContext): Actions {
  return {
    open: (dir) => openEnvFile(ctx, dir),
    create: (button, dir) => createEnvFile(ctx, button, dir),
    exclude: (button, dir) => excludeEnvFile(ctx, button, dir),
  };
}

/**
 * What renderEnvTab did after drawing: the divider, the open file put back, then the files read, the list drawn again
 * and the file of the folder picked opened.
 */
export function afterEnvDraw(ctx: EnvContext, files: HTMLDivElement | null, actions: Actions): void {
  const { project, body } = ctx;
  body.classList.add('ws-body--files');
  const editor = present(ctx.editorRef.current, 'editor');
  editor.replaceChildren(editorNote(`Pick a folder to edit its ${EnvFilesModel.ENV_FILE_NAME}.`));
  ctx.page.bindFilesDivider(project, present(files, 'files'));
  const ed = envMemory.editor;
  const reopened = ed?.projectId === project.id && ed.panel.filePath;
  if (reopened) editor.replaceChildren(ed.host);
  void (async () => {
    await loadEnvFiles(project);
    if (!body.isConnected) return;
    paintList();
    const st = envTabState(project);
    const entries = ctx.entries(st);
    const current = pickedEntry(st, entries);
    paintEnvOrder(ctx.orderRef.current, current);
    const to = wantedEntry(project, entries) ?? current;
    if (!to || (reopened && ed.dir === to.path)) return;
    await actions.open(to.path);
  })();
}
