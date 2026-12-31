// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs what a row of the list asks for, in the project it is of.
import { router, useIsFocused } from 'expo-router';
import { useRef, useState, useEffect } from 'react';
import { Alert } from 'react-native';

import type { SheetOption } from '@/components/Sheet';
import { runAction } from '@/overview/actions';
import type { Project } from '@/projects/model';
import { PROJECT_TABS } from '@/projects/tabs';
import { request } from '@/store/connection';
import type { Action, RowButton } from '@axiboard/shared/overview/types';
import { PROJECT_NEEDS } from '@axiboard/shared/overview/everywhere';

/** A session, on the view that answers it. */
export const openSession = (id: string, view: 'chat' | 'terminal'): void => router.push({ pathname: '/session/[id]', params: { id, tab: view } });

export function useNeedRun(refresh: () => Promise<unknown>) {
  const [choices, setChoices] = useState<{ title: string; options: SheetOption[] } | null>(null);
  const focused = useIsFocused();
  const inView = useRef(focused);
  useEffect(() => {
    inView.current = focused;
  }, [focused]);

  /** Claude's permission, from here: what is asked is all on the card. */
  const answerPermission = async (sessionId: string, callId: string, yes: boolean) => {
    try {
      const answer = await request('answer-permission', [sessionId, callId, yes]);
      if ('error' in answer) Alert.alert('Could not answer', answer.error);
    } catch (error) {
      Alert.alert('Could not answer', (error as Error).message);
    }
    await refresh();
  };

  const run = (project: Project, action: Action, button?: Pick<RowButton, 'label' | 'confirm'>) => {
    const page = {
      project,
      tabs: PROJECT_TABS.map((tab) => tab.key),
      selectTab: (tab: string) => router.push({ pathname: '/project/[id]', params: { id: project.id, tab } }),
      openSession: (id: string) => openSession(id, 'terminal'),
      hasSessions: true,
      isInView: () => inView.current,
      start: () => router.push({ pathname: '/project/[id]', params: { id: project.id, tab: 'plan' } }),
      choose: (title: string, options: SheetOption[]) => setChoices({ title, options }),
    };
    void runAction(page, action, { label: button?.label, confirm: button?.confirm, sources: PROJECT_NEEDS }).then(refresh);
  };

  return { run, answerPermission, choices, closeChoices: () => setChoices(null) };
}
