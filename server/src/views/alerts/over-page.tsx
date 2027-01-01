// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What comes by itself over any page: a question of Axiboard's, the note of a session back from Later, and what is
// offered when the session in front is at its limit. It floats at the top right and takes no room and no key.
import type { ReactNode } from 'react';
import type { FrontProps } from '../../ui/contract';
import { sessionsOf } from '../../ui/sidebar-model';
import { QuestionCard } from './question-card';
import { ResumeCard } from './resume-card';
import { useLimit } from './use-limit';

export function OverPage({ target, data }: FrontProps): ReactNode {
  const sessionId = target.sessionId ?? '';
  useLimit(sessionsOf(data).find((session) => session.sessionId === sessionId));
  return (
    // Under the tabs and a session's header, which it leaves in sight.
    <box position="absolute" top={2} right={0} zIndex={80} flexDirection="column" alignItems="flex-end">
      <QuestionCard />
      <ResumeCard key={sessionId} sessionId={sessionId} />
    </box>
  );
}
