// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Ask a review": the reviewer, the CLI it runs on, what will be sent to whom, and the verdicts so far. Nothing is sent
// before the yes. A commit that a rule of the project holds can be let land from here.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { firstReviewer, NO_REVIEWER, passOverQuestion, reviewSentText, trialTitleOf, VERDICT_TEXT } from '@axiboard/shared/agents-quality-words';
import type { AgentReview, AgentReviewFinding, AgentReviewPreview, AgentReviewRequest } from '@axiboard/shared/remote/dto-agents-review';
import { useState, type ReactNode } from 'react';
import { present } from '../../../../src/common/present';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { accepted, attempt } from '../../ui/attempt';
import { useKeys, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { Message, plainText, Scroll, State, useTheme } from '../../ui/kit';
import { editableText } from '../../ui/plain-text';
import { sessionOf } from '../../ui/target';
import { useBusy } from '../attempt';
import { CliProblem } from '../sessions/cli-check';
import { reviewsAsked, useTurnEnd } from './branch-data';
import { useAgents } from './data';
import { mayStartSessions } from './model';
import { saveAsTrial } from './save-as-trial';

interface Chosen {
  readonly profileId?: string;
  readonly cli?: string;
  readonly folder?: string;
}

/** The file of a finding, with its line where it names one. */
const placeOf = ({ file, line }: AgentReviewFinding): string => (line === null ? file : `${file}:${line}`);

/** One verdict, as text: who judged which commit, whether the branch changed since, and what was found. */
function Verdict({ review }: Readonly<{ review: AgentReview }>): ReactNode {
  const theme = useTheme();
  const { verdict, profileName, commit, dirty, at, stale, summary, findings } = review;
  // The words of a verdict passed over say who passed it over: the user, who is its name too.
  const by = verdict === 'override' ? '' : ` ${plainText(profileName)}`;
  return (
    <box flexDirection="column" flexShrink={0} paddingTop={1}>
      <text fg={theme.text}>
        <b>{VERDICT_TEXT[verdict]}</b>
        {`${by} · ${commit.slice(0, 8)}${dirty ? ' and uncommitted changes' : ''} · ${new Date(at).toLocaleString()}`}
      </text>
      {stale ? <text fg={theme.warning}>Outdated: the branch changed since this verdict.</text> : null}
      {summary ? <text fg={theme.text}>{plainText(summary)}</text> : null}
      {findings.map((finding) => (
        <text key={`${placeOf(finding)} ${finding.text}`} fg={theme.text}>
          {plainText(`  ${finding.severity} ${placeOf(finding)} ${finding.text}`)}
        </text>
      ))}
    </box>
  );
}

interface Reviewing {
  readonly agent: AgentProfileRow;
  readonly request: AgentReviewRequest;
  readonly choose: (chosen: Chosen) => void;
  readonly preview: Loaded<AgentReviewPreview>;
  readonly reviews: Loaded<AgentReview[]>;
  readonly reload: () => void;
}

function useReview(sessionId: string, agents: readonly AgentProfileRow[]): Reviewing {
  const [chosen, setChosen] = useState<Chosen>({});
  const agent = agents.find((one) => one.id === chosen.profileId) ?? present(firstReviewer(agents), 'agent');
  const { cli, folder } = chosen;
  const request: AgentReviewRequest = { sessionId, profileId: agent.id, ...(cli ? { cli } : {}), ...(folder ? { folder } : {}) };
  const preview = useLoaded(`review-preview:${JSON.stringify(request)}`, async (link) => accepted(await link.request('preview-agent-review', request)));
  const reviews = useLoaded(`review-list:${sessionId}`, (link) => link.request('get-agent-reviews', sessionId));
  const reload = (): void => {
    preview.reload();
    reviews.reload();
  };
  useTurnEnd(sessionId, reload);
  return { agent, request, choose: (next) => setChosen((was) => ({ ...was, ...next })), preview, reviews, reload };
}

/** "Ask for the review" and "Let it land anyway", each after a yes to what it says. */
function useActs({ request, reload }: Reviewing) {
  const { link, dialogs } = useShell();
  const asking = useBusy();
  /** A verdict may be new: here and in the line over the session. */
  const judged = (): void => {
    reload();
    reviewsAsked.set((count) => count + 1);
  };
  const ask = async (sent: AgentReviewPreview): Promise<void> => {
    if (!(await dialogs.confirm({ title: 'Ask a review', text: reviewSentText(sent), yes: 'Ask for the review', allows: true }))) return;
    // Busy from the yes on: before it nothing is reviewed.
    await asking.run(async () => {
      await attempt(dialogs, async () => accepted(await link.request('ask-agent-review', request)));
      judged();
    });
  };
  const letLand = async ({ reason, projectId, folderPath, commit }: NonNullable<AgentReviewPreview['landing']>): Promise<void> => {
    if (!(await dialogs.confirm({ title: 'Let it land anyway', text: passOverQuestion(plainText(reason)), yes: 'Let it land', danger: true, allows: true }))) return;
    await attempt(dialogs, async () => accepted(await link.request('allow-agent-landing', { projectId, folderPath, commit })));
    judged();
  };
  return { busy: asking.busy, ask: (sent: AgentReviewPreview) => void ask(sent), letLand };
}

/** The picks: reviewer, CLI and repository, each from a list. */
function usePickKeys(agents: readonly AgentProfileRow[], { agent, choose, preview }: Reviewing): KeyBinding[] {
  const { dialogs } = useShell();
  const pick = async (title: string, choices: readonly { id: string; title: string }[], now: string, take: (id: string) => Chosen): Promise<void> => {
    const picked = await dialogs.pick({ title, choices, initial: now });
    if (picked !== null) choose(take(picked));
  };
  const reviewers = agents.map(({ id, name }) => ({ id, title: name }));
  const keys: KeyBinding[] = [{ key: 'a', label: 'reviewer', run: () => void pick('Reviewer', reviewers, agent.id, (profileId) => ({ profileId })) }];
  const sent = preview.data;
  if (!sent) return keys;
  const clis = sent.clis.map(({ id, label }) => ({ id, title: label }));
  const folders = sent.folders.map((one) => ({ id: one, title: plainText(one) }));
  keys.push({ key: 'c', label: 'CLI', run: () => void pick('CLI of the review', clis, sent.cli, (cli) => ({ cli })) });
  if (folders.length > 1) keys.push({ key: 'p', label: 'repository', run: () => void pick('Repository', folders, sent.folder, (folder) => ({ folder })) });
  return keys;
}

/** What will be sent, and to whom. */
function Sent({ preview }: Readonly<{ preview: Loaded<AgentReviewPreview> }>): ReactNode {
  const sent = preview.data;
  if (preview.error) return <Message text={preview.error} tone="danger" />;
  if (!sent) return <Message text="Reading the change…" />;
  const cli = sent.clis.find((one) => one.id === sent.cli)?.label ?? sent.cli;
  return (
    <box flexDirection="column" flexShrink={0}>
      <Message text={`CLI: ${cli} · Repository: ${plainText(sent.folder)}`} />
      <Message text={reviewSentText(sent)} tone="text" />
      {sent.landing ? <Message text={`${plainText(sent.landing.reason)} Press l to let it land anyway…`} tone="warning" /> : null}
    </box>
  );
}

/** "Save as a trial": what was found wrong can be a case, which starts before the reviewed commit. */
function useTrialKeys(reviews: readonly AgentReview[]): KeyBinding[] {
  const shell = useShell();
  const failed = reviews.filter(({ verdict }) => verdict === 'issues');
  const save = async (): Promise<void> => {
    const choices = failed.map(({ id, commit, at }) => ({ id, title: `${commit.slice(0, 8)} · ${new Date(at).toLocaleString()}` }));
    const picked = choices.length > 1 ? await shell.dialogs.pick({ title: 'Which verdict?', choices }) : choices.map(({ id }) => id).join('');
    for (const { projectId, folder, commit, branch, summary } of failed.filter(({ id }) => id === picked)) {
      await saveAsTrial(shell, { projectId, folder, head: commit, title: editableText(trialTitleOf({ summary, branch })) });
    }
  };
  return failed.length ? [{ key: 't', label: 'save as a trial', run: () => void save() }] : [];
}

function Review({ sessionId, agents, focused }: Readonly<{ sessionId: string; agents: readonly AgentProfileRow[]; focused: boolean }>): ReactNode {
  const review = useReview(sessionId, agents);
  const acts = useActs(review);
  const keys = usePickKeys(agents, review);
  const sent = review.preview.data;
  if (sent && !review.preview.error && !acts.busy) keys.push({ key: 'return', label: 'ask for the review', run: () => acts.ask(sent) });
  const landing = sent?.landing;
  if (landing) keys.push({ key: 'l', label: 'let it land anyway', run: () => void acts.letLand(landing) });
  const verdicts = review.reviews.data ?? [];
  useKeys(focused, [...keys, ...useTrialKeys(verdicts)]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`Ask a review · Reviewer: ${review.agent.name}`} tone="accent" />
      <Sent preview={review.preview} />
      {sent ? <CliProblem runtime={sent.cli} /> : null}
      {acts.busy ? <Message text="Reviewing…" tone="info" /> : null}
      <Scroll focused={focused} wrap>
        <box flexDirection="column" flexShrink={0} paddingLeft={1}>
          {verdicts.map((one) => (
            <Verdict key={one.id} review={one} />
          ))}
        </box>
      </Scroll>
    </box>
  );
}

export function ReviewView({ target, focused }: ViewProps): ReactNode {
  const { navigation } = useShell();
  const agents = useAgents();
  const sessionId = sessionOf(target);
  useKeys(focused, [{ key: 'escape', label: 'back', run: () => navigation.close() }]);
  return (
    <State of={agents}>
      {(rows) => {
        const able = rows.filter(mayStartSessions);
        return able.length ? <Review sessionId={sessionId} agents={able} focused={focused} /> : <Message text={NO_REVIEWER} />;
      }}
    </State>
  );
}
