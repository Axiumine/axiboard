// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application › Set up Axiboard: the first steps again, for who closed them or wants them again.
import { FIRST_STEPS } from '@axiboard/shared/first-steps';
import type { SettingRow } from '../settings/rows';

export const firstStepsRow = (): SettingRow => ({ id: 'first-steps.steps', tab: 'application', section: 'Application', title: FIRST_STEPS.title, help: 'Agents, permissions, notifications, phone and a first project, one step at a time.', value: '', kind: 'open', opens: 'first-steps.steps' });
