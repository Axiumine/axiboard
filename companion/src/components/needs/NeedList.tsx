// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cards of what waits, in the order of the list everywhere.
import { router } from 'expo-router';
import { useMemo } from 'react';

import { ConfirmationCard, useAnswerConfirmation } from '@/components/confirmations/ConfirmationList';
import { useSettled } from '@/components/confirmations/use-settled';
import { Sheet } from '@/components/Sheet';
import { useConfirmations } from '@/confirmations/queries';
import type { Project } from '@/projects/model';
import { cliLabel, type Session } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import type { EveryNeed } from '@axiboard/shared/overview/everywhere';
import { NeedCard, TERMINAL, type NeedButton } from './NeedCard';
import { asksText, kindOf, permissionOf } from './need-words';
import { openSession, useNeedRun } from './useNeedRun';

type Props = {
  needs: readonly EveryNeed[];
  projects: readonly Project[];
  sessions: readonly Session[];
  refresh: () => Promise<unknown>;
  /** In a sidebar: smaller cards. */
  compact?: boolean;
  /** On a project's page: the cards need not name it. */
  inProject?: boolean;
};

/** The session a row of the sessions is about. */
const sessionIdOf = (need: EveryNeed): string | null => (need.row.open?.op === 'open-session' ? need.row.open.id : null);

export function NeedList({ needs, projects, sessions, refresh, compact = false, inProject = false }: Props) {
  const online = useConnection((s) => s.status.state === 'online');
  const computer = useConnection((s) => s.desktop?.name) ?? 'the computer';
  const confirmations = useConfirmations();
  // An answer given to what has just come under the finger may be meant for another.
  const layout = needs.map((need) => need.row.key).join();
  const settled = useSettled(layout);
  const own = useAnswerConfirmation(layout);
  const { run, answerPermission, choices, closeChoices } = useNeedRun(refresh);
  const byId = useMemo(() => new Map(sessions.map((session) => [session.sessionId, session])), [sessions]);

  const buttonsOf = (need: EveryNeed): NeedButton[] => {
    const kind = kindOf(need);
    const call = permissionOf(need);
    const id = sessionIdOf(need);
    if (call) {
      return [
        { label: 'Deny', disabled: !settled, onPress: () => void answerPermission(call.sessionId, call.callId, false) },
        { label: 'Allow', primary: true, disabled: !settled, onPress: () => void answerPermission(call.sessionId, call.callId, true) },
      ];
    }
    if (id && kind === 'question') return [{ label: 'Answer', primary: true, onPress: () => openSession(id, 'chat') }];
    if (id && kind === 'plan') return [{ label: 'Review plan', onPress: () => openSession(id, 'chat') }];
    if (id && kind === 'diff') return [{ label: 'Review change', onPress: () => router.push({ pathname: '/ide-diff', params: { diffId: need.row.key.split(':')[2] } }) }];
    if (id && kind !== 'other') return [{ label: TERMINAL, onPress: () => openSession(id, 'terminal') }];
    const project = projects.find((one) => one.id === need.projectId);
    return project ? (need.row.buttons ?? []).map((button) => ({ label: button.label, disabled: !settled, onPress: () => run(project, button.action, button) })) : [];
  };

  return (
    <>
      {needs.map((need) => {
        const kind = kindOf(need);
        const confirmation = kind === 'confirmation' ? confirmations.find((one) => `confirmation:${one.id}` === need.row.key) : undefined;
        if (confirmation && online) return <ConfirmationCard key={need.row.key} question={confirmation} busy={own.busy} held={own.held} onAnswer={(yes) => void own.answer(confirmation.id, yes)} />;
        const id = sessionIdOf(need);
        const session = id ? byId.get(id) : undefined;
        const call = permissionOf(need);
        const project = projects.find((one) => one.id === need.projectId);
        return (
          <NeedCard
            compact={compact}
            key={`${need.projectId}:${need.from}:${need.row.key}`}
            title={need.row.text}
            under={[inProject ? null : need.project, asksText(need, session ? cliLabel(session) : 'Claude', !online)].filter(Boolean).join(' · ')}
            code={call?.text}
            detail={call ? undefined : need.row.detail}
            buttons={buttonsOf(need)}
            locked={online ? undefined : `You can answer once ${computer} is connected.`}
            onOpen={id ? () => openSession(id, 'chat') : project && need.row.open ? () => run(project, need.row.open!) : undefined}
          />
        );
      })}
      <Sheet visible={!!choices} title={choices?.title} options={choices?.options} onClose={closeChoices} />
    </>
  );
}
