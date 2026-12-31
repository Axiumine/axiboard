// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the actions in Axiboard Remote. They are heard before the fields and the page; a terminal keeps the keys
// pressed inside it.

import { useEffect } from 'react';

import { runAgentAction } from '@/agents/actions/run';
import { isRecording } from '@/agents/actions/recording';
import { currentSelection } from '@/agents/actions/selection';
import { useAgentRead } from '@/agents/api';
import { keysOf } from '@axiboard/shared/agents-actions-keys';
import type { AgentAction } from '@axiboard/shared/agent-knowledge';
import { RunHost } from './RunHost';

/** The command palette's keys are the app's own: a command wins over an action. */
const PALETTE = new Set(['Cmd+Shift+KeyP', 'Ctrl+Shift+KeyP']);

function actionOf(event: KeyboardEvent, actions: readonly AgentAction[]): AgentAction | undefined {
  // Most presses are typing: F keys aside, a shortcut holds more than Shift.
  if (!(event.metaKey || event.ctrlKey || event.altKey || /^F\d/.test(event.key))) return undefined;
  const keys = keysOf(event);
  return keys && !PALETTE.has(keys) ? actions.find((action) => action.shortcut === keys) : undefined;
}

function useActionKeys(actions: readonly AgentAction[]): void {
  useEffect(() => {
    if (!actions.length) return;
    const hear = (event: KeyboardEvent) => {
      const action = actionOf(event, actions);
      // Not under a dialog or a sheet, and not while a shortcut is being recorded.
      if (!action || isRecording() || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) runAgentAction(action, currentSelection());
    };
    window.addEventListener('keydown', hear, true);
    return () => window.removeEventListener('keydown', hear, true);
  }, [actions]);
}

export function ActionShortcuts() {
  const { data } = useAgentRead('get-agent-actions', [null]);
  useActionKeys(Array.isArray(data) ? data : NONE);
  return <RunHost />;
}

const NONE: readonly AgentAction[] = [];
