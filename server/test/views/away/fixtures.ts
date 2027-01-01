// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A made-up night: its tasks and the sessions that wait, with times told from now.
import type { NightItemView, WaitView } from '@axiboard/shared/remote/dto-agents-unattended';

const HOUR = 60 * 60 * 1000;

export const night = (over: Partial<NightItemView> = {}): NightItemView => ({
  id: 'n1',
  projectId: 'p1',
  project: 'Fernwood Shop',
  text: 'Fix the cart',
  profileId: 'a1',
  agent: 'Reviewer',
  startAt: Date.now() + HOUR,
  until: Date.now() + 2 * HOUR,
  parallel: 2,
  status: 'queued',
  sessionId: null,
  branch: null,
  detail: '',
  ...over,
});

export const wait = (over: Partial<WaitView> = {}): WaitView => ({ id: 'w1', sessionId: 's2', session: 'Deploy the shop', text: 'for the checks to end', kind: 'ci', createdAt: Date.now(), expiresAt: Date.now() + HOUR, ...over });
