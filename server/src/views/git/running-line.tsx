// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is running on a repository, and how far it is.
import type { ReactNode } from 'react';
import { Message } from '../../ui/state';
import type { Running } from './runner';

export function RunningLine({ running }: Readonly<{ running: Running | null }>): ReactNode {
  if (!running) return null;
  // What git or hg last said names no task by itself.
  const doing = [`${running.label}…`, running.progress].filter(Boolean).join(' ');
  return <Message text={`${doing} (x cancels)`} tone="warning" />;
}
