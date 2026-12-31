// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the windows ask about reviews, landing rules, two-agent tries and resume notes (agents-review-api.d.ts). Every
// argument is checked where it is used; a refusal is answered with `{ error }`.

import { messageOf } from '../../../common/unknown-values';
import type { IpcMainLike } from '../../ipc/handler-types';
import { duelOf, keepDuel, startDuel, type DuelDeps } from './duel';
import { allowLanding, checkLanding, readRules, type LandingDeps } from './landing';
import { resumeNoteOf, type ResumeDeps } from './resume';
import { askReview, previewReview, reviewsOf, type ReviewDeps } from './reviews';
import type { QualityStore } from './store';

export interface QualityIpcDeps {
  store: QualityStore;
  reviews: ReviewDeps;
  landing: LandingDeps;
  duels: DuelDeps;
  resume: ResumeDeps;
  projectExists: (projectId: string) => boolean;
  /** The folder of a project's repository, checked to be one of it. */
  folderOf: (projectId: string, folder: string) => string;
}

type Ipc = Pick<IpcMainLike, 'handle'>;

export const ROLE = /^(fixer|factory:(code|security|ux|ui))$/;

function answered(ipcMain: Ipc, channel: string, run: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, async (_event: unknown, ...args: unknown[]) => {
    try {
      return await run(...args);
    } catch (err) {
      return { error: messageOf(err) };
    }
  });
}

function projectOf(deps: QualityIpcDeps, projectId: unknown): string {
  if (typeof projectId !== 'string' || !deps.projectExists(projectId)) throw new Error('There is no such project.');
  return projectId;
}

function setRole(deps: QualityIpcDeps, projectId: unknown, role: unknown, profileId: unknown): { ok: true } {
  if (typeof role !== 'string' || !ROLE.test(role)) throw new Error('There is no such role.');
  if (profileId !== null && (typeof profileId !== 'string' || !deps.reviews.profile(profileId))) throw new Error('There is no such agent.');
  deps.store.setRole(projectOf(deps, projectId), role, profileId);
  return { ok: true };
}

function registerLanding(ipcMain: Ipc, deps: QualityIpcDeps): void {
  const { store, landing } = deps;
  answered(ipcMain, 'get-agent-landing-settings', (projectId) => ({ rules: store.rules(projectOf(deps, projectId)), roles: store.roles(projectOf(deps, projectId)) }));
  answered(ipcMain, 'set-agent-landing-rules', (projectId, rules) => {
    store.setRules(projectOf(deps, projectId), readRules(landing, rules));
    return { ok: true };
  });
  answered(ipcMain, 'set-agent-project-role', (projectId, role, profileId) => setRole(deps, projectId, role, profileId));
  answered(ipcMain, 'check-agent-landing', (request) => checkLanding(landing, deps.folderOf, request));
  answered(ipcMain, 'allow-agent-landing', (request) => {
    allowLanding(landing, request);
    return { ok: true };
  });
}

export function registerAgentQuality(ipcMain: Ipc, deps: QualityIpcDeps): void {
  const { reviews, duels, resume, store } = deps;
  answered(ipcMain, 'preview-agent-review', (request) => previewReview(reviews, request));
  answered(ipcMain, 'ask-agent-review', (request) => askReview(reviews, request));
  ipcMain.handle('get-agent-reviews', (_event: unknown, sessionId: unknown) => reviewsOf(reviews, sessionId).catch(() => []));
  registerLanding(ipcMain, deps);
  ipcMain.handle('get-agent-duel-repositories', (_event: unknown, projectId: unknown) => (typeof projectId === 'string' ? (duels.repositories(projectId) ?? []) : []));
  answered(ipcMain, 'start-agent-duel', (request) => startDuel(duels, request));
  answered(ipcMain, 'get-agent-duel', (sessionId) => duelOf(duels, sessionId));
  answered(ipcMain, 'keep-agent-duel', (duelId, slot) => {
    keepDuel(duels, duelId, slot);
    return { ok: true };
  });
  ipcMain.handle('get-agent-resume-note', (_event: unknown, sessionId: unknown) => resumeNoteOf(resume, sessionId).catch(() => null));
  answered(ipcMain, 'dismiss-agent-resume-note', (sessionId) => {
    if (typeof sessionId === 'string') store.dismissResumeNote(sessionId);
    return { ok: true };
  });
}
