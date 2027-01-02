// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Answers } from '../types';
import { COMPUTER } from './computer';
import { FILES } from './files';
import { GIT } from './git';
import { NOTIFICATIONS } from './notifications';
import { PLANS } from './plans';
import { PROJECTS } from './projects';
import { SESSION_MAP } from './session-map';
import { SESSIONS } from './sessions';
import { TERMINAL } from './terminal';

/** Every method the demo answers. */
export const ANSWERS: Answers = { ...SESSIONS, ...TERMINAL, ...PLANS, ...PROJECTS, ...FILES, ...GIT, ...NOTIFICATIONS, ...COMPUTER, ...SESSION_MAP };
