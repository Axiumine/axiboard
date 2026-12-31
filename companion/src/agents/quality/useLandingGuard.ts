// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useRef } from 'react';
import { Alert } from 'react-native';

import { askAgents } from '@/agents/api';
import { hasCapability, useConnection } from '@/store/connection';
import { COMMIT_UNREAD, mergeAnywayQuestion, REVIEW_MISSING } from '@axiboard/shared/agents-quality-words';
import type { AgentLandingRequest } from '@axiboard/shared/remote/dto-agents-review';

const yes = (question: string): Promise<boolean> =>
  new Promise((resolve) => {
    Alert.alert(
      'Review before landing',
      question,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Merge it anyway', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });

/** Where a rule of the project asks a review, whether the user lets this commit land. */
async function allowed(request: AgentLandingRequest): Promise<boolean> {
  const check = await askAgents('check-agent-landing', [request]);
  if (check.ok) return true;
  if (check.needsCommit) {
    Alert.alert('Review before landing', COMMIT_UNREAD);
    return false;
  }
  if (!(await yes(mergeAnywayQuestion(check.reason)))) {
    Alert.alert(REVIEW_MISSING);
    return false;
  }
  await askAgents('allow-agent-landing', [request]);
  return true;
}

/**
 * Asked before a pull or merge request is merged from here, as the desktop's landing-guard: false stops the merge. The
 * computer refuses a merge without a pass in any case.
 */
export function useLandingGuard(): (projectId: string, folderPath: string, commit: string) => Promise<boolean> {
  const can = useConnection((c) => hasCapability(c.status, 'check-agent-landing'));
  const asking = useRef(false);
  return async (projectId, folderPath, commit) => {
    if (!can) return true;
    // A second tap on Merge while the first is being checked merges nothing.
    if (asking.current) return false;
    asking.current = true;
    try {
      return await allowed({ projectId, folderPath, commit: commit || '' });
    } catch (err) {
      // An answer that could not be given is not a yes.
      Alert.alert(REVIEW_MISSING, err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      asking.current = false;
    }
  };
}
