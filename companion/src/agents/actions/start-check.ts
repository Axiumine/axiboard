// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user is told before a session of an agent starts, with the desktop's words: what stops it, with the way to
// where it is set right, or what to know before going on.

import { router } from 'expo-router';
import { Alert } from 'react-native';

import { openAgentPage } from '@/agents/routes';
import { START_ANYWAY, START_FIXES, START_STOPPED_TITLE, START_WARNED_TITLE, startFixLabel, type StartFix } from '@axiboard/shared/agents-actions-text';
import type { RemoteAgentCheck } from '@axiboard/shared/remote/dto-agents';

function openFix(fix: StartFix, profileId: string): void {
  if ('tab' in fix) openAgentPage(profileId, fix.tab);
  else router.navigate({ pathname: '/settings', params: { tab: fix.settings } });
}

function tellStopped(problems: RemoteAgentCheck['problems'], profileId: string): void {
  const code = problems.find((problem) => Object.hasOwn(START_FIXES, problem.code))?.code;
  const fix = code ? START_FIXES[code] : undefined;
  const text = problems.map((problem) => problem.text).join('\n\n');
  Alert.alert(
    START_STOPPED_TITLE,
    text,
    fix
      ? [
          { text: 'Close', style: 'cancel' },
          { text: startFixLabel(fix), onPress: () => openFix(fix, profileId) },
        ]
      : [{ text: 'OK' }],
  );
}

function askAnyway(texts: readonly string[]): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      START_WARNED_TITLE,
      texts.join('\n\n'),
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: START_ANYWAY, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** Whether the session may start: not with a problem that stops it, and after a yes when there is something to know. */
export async function confirmStart(check: RemoteAgentCheck | { error: string }, profileId: string): Promise<boolean> {
  if ('error' in check) {
    Alert.alert(START_STOPPED_TITLE, check.error);
    return false;
  }
  if (!check.ok) {
    tellStopped(check.problems, profileId);
    return false;
  }
  const warnings = check.problems.map((problem) => problem.text);
  return warnings.length ? askAnyway([...warnings, ...check.notes]) : true;
}
