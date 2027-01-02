// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the line over a session says beside Ask an agent, as the desktop's header: the answer of a session born from Ask
// back to where it was asked from, what its branch has to look at, the last verdict on its work, and the comparison of a
// two-agent try. Each is pressed to do it or to open its screen.
import { branchTitle, findingsCount } from '@axiboard/shared/agents-quality-checks';
import { VERDICT_TEXT } from '@axiboard/shared/agents-quality-words';
import type { Session } from '@axiboard/shared/remote/dto';
import type { Part } from '../../ui/fit-parts';
import { useEvery } from '../../ui/every';
import { useLoaded, useShell } from '../../ui/hooks';
import { plainText, useCopy } from '../../ui/kit';
import { useStore } from '../../ui/store';
import { copyAnswer, insertAnswer, shortTitle } from './answer-back';
import { reviewsAsked, useBranchReport, useTurnEnd } from './branch-data';
import { isTry, originOf } from './session-agent-menu';

/** How often the branch is looked at again while a verdict is shown, to say when it is outdated. */
const LOOK_MS = 20_000;

export interface HeaderMark extends Part {
  readonly press: () => void;
}

/** A mark that opens a screen of the session. */
interface Said extends Part {
  readonly view: string;
}

/** "Insert in …", or "Copy answer" where the answer can only be copied. */
function useAnswerMark(sessionId: string, agentId: string): HeaderMark[] {
  const { link, dialogs, navigation } = useShell();
  const copy = useCopy();
  const origin = useLoaded(`answer:${sessionId}:${agentId}`, (engine) => originOf(engine, { sessionId, agentId }), ['agent-profiles-changed']).data;
  if (!origin) return [];
  const moving = { link, dialogs, navigation };
  const mark = { id: 'answer', keep: 74, tone: 'accent' } as const;
  if (origin.canInsert) return [{ ...mark, text: `Insert in “${shortTitle(plainText(origin.title))}”`, short: 'insert', press: () => void insertAnswer(moving, sessionId, origin) }];
  return [{ ...mark, text: 'Copy answer', short: 'copy', press: () => void copyAnswer(moving, sessionId, copy) }];
}

function useBranchMark(sessionId: string): Said[] {
  const report = useBranchReport(sessionId).data;
  if (!report) return [];
  const count = findingsCount(report);
  if (!count && !report.testFiles.length && !report.removedTests.length) return [];
  return [{ id: 'branch', text: count ? `! ${branchTitle(count)}` : branchTitle(count), short: count ? `! ${count}` : 'tests', keep: 70, tone: count ? 'warning' : 'muted', view: 'agents.branch' }];
}

const TONES = { pass: 'ok', issues: 'warning', 'cannot-check': 'muted', override: 'muted' } as const;

function useVerdictMark(sessionId: string): Said[] {
  // A review answered here is read at once, also the first one of the session.
  const asked = useStore(reviewsAsked);
  const reviews = useLoaded(`verdict:${sessionId}:${asked}`, async (link) => (sessionId && link.has('get-agent-reviews') ? await link.request('get-agent-reviews', sessionId) : []));
  const [last] = reviews.data ?? [];
  useTurnEnd(sessionId, reviews.reload);
  // A session with no verdict costs one read, and no more.
  useEvery(LOOK_MS, () => {
    if (last) reviews.reload();
  });
  if (!last) return [];
  const text = `Review: ${VERDICT_TEXT[last.verdict]}${last.stale ? ' (outdated)' : ''}`;
  return [{ id: 'verdict', text, short: `review ${VERDICT_TEXT[last.verdict]}`, keep: 72, tone: TONES[last.verdict], view: 'agents.review' }];
}

/** Only a session that is one of a two-agent try has it. */
function useTriesMark(sessionId: string, agentId: string): Said[] {
  const tried = useLoaded(`tries:${sessionId}:${agentId}`, async (link) => !!sessionId && (await isTry(link, { sessionId, agentId })));
  return tried.data ? [{ id: 'tries', text: 'Compare the two tries', short: '2 tries', keep: 30, tone: 'accent', view: 'agents.duel' }] : [];
}

export function useHeaderMarks(session: Session | undefined): HeaderMark[] {
  const { navigation } = useShell();
  const sessionId = session && session.type !== 'terminal' ? session.sessionId : '';
  const agentId = session?.agentId ?? '';
  const answer = useAnswerMark(sessionId, agentId);
  const branch = useBranchMark(sessionId);
  const verdict = useVerdictMark(sessionId);
  const tries = useTriesMark(sessionId, agentId);
  const screens = [...branch, ...verdict, ...tries].map(({ view, ...part }) => ({ ...part, press: () => navigation.open(view, { sessionId }) }));
  return [...answer, ...screens];
}
