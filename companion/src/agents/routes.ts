// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages of the agents: how each is opened, and how its parameters are read. An address carries ids alone; a text
// goes through agents/handoff.

import { router, type Href } from 'expo-router';

import { ON_COMPUTER } from '@/shell/words';

import { putHandoff, type Handoffs } from './handoff';
import type { AgentTabKey } from './tabs';

/** A parameter that is an id; undefined for anything else. */
export const idParam = (value: unknown): string | undefined => (typeof value === 'string' && /^[A-Za-z0-9._:-]{1,200}$/.test(value) ? value : undefined);

export type LearnMode = 'session' | 'skill' | 'describe' | 'project' | 'tidy' | 'lessons';
const LEARN_MODES: readonly LearnMode[] = ['session', 'skill', 'describe', 'project', 'tidy', 'lessons'];
export const learnModeParam = (value: unknown): LearnMode | undefined => LEARN_MODES.find((mode) => mode === value);

/** The parameters that are there, without the others. */
const given = (params: Record<string, string | null | undefined>): Record<string, string> => Object.fromEntries(Object.entries(params).filter((entry): entry is [string, string] => !!entry[1]));

export const openAgentPage = (id: string, tab?: AgentTabKey): void => router.push({ pathname: '/agents/[id]', params: { id, ...given({ tab }) } });

/** The list of the agents: on a phone the Agents of its bar. */
export const agentsHref = (ON_COMPUTER ? '/agents' : '/roster') as Href;

export const openNewAgent = (): void => router.push('/agents/new');

export function openAsk({ text, ...params }: { profileId?: string | null; sessionId?: string | null; projectId?: string | null; actionId?: string; text?: Handoffs['ask'] } = {}): void {
  if (text) putHandoff('ask', text);
  router.push({ pathname: '/agents/ask', params: given(params) });
}

export function openLearn({ text, ...params }: { mode: LearnMode; sessionId?: string; profileId?: string | null; projectId?: string; phaseId?: string; text?: Handoffs['learn'] }): void {
  if (text) putHandoff('learn', text);
  router.push({ pathname: '/agents/learn', params: given(params) });
}

export const openExport = (id: string): void => router.push({ pathname: '/agents/export', params: { id } });

export function openDuel(projectId: string, text: Handoffs['duel']): void {
  putHandoff('duel', text);
  router.push({ pathname: '/agents/duel', params: { projectId } });
}

export const openDuelCompare = (sessionId: string): void => router.push({ pathname: '/agents/duel-compare', params: { sessionId } });

export const openReview = (sessionId: string): void => router.push({ pathname: '/agents/review', params: { sessionId } });

export const openBranch = (sessionId: string): void => router.push({ pathname: '/agents/branch', params: { sessionId } });

export function openWhoChanged(filePath: string): void {
  putHandoff('whoChanged', { filePath });
  router.push('/agents/who-changed');
}

export function openHandOver({ itemText, ...params }: { projectId?: string; profileId?: string; itemText?: string } = {}): void {
  if (itemText) putHandoff('handOver', { itemText });
  router.push({ pathname: '/agents/hand-over', params: given(params) });
}

export const openUnattended = (): void => router.push('/agents/unattended');
