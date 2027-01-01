// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a branch changed that a person should look at: the risky files and the tests that got weaker, with the message for
// the session as a draft, and the proof that a new test failed before. Read with git alone, no model.
import { BRANCH_FILES_SHOWN, BRANCH_PARTIAL, branchComparedText, branchTitle, findingsCount, findingsText, RED_PROOF_OUTCOMES } from '@axiboard/shared/agents-quality-checks';
import type { BranchRisk, SessionBranchReport } from '@axiboard/shared/remote/dto-agents-checks';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { escapeIsHeld, useKeys, useShell } from '../../ui/hooks';
import { Message, plainText, Scroll, State, useCopy, useTheme } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { sessionsOf } from '../../ui/sidebar-model';
import { sessionOf } from '../../ui/target';
import { draftFindings } from './answer-back';
import { useBranchReport } from './branch-data';
import { useRedProof, type Step } from './red-proof';
import { ProofPreview } from './red-proof-preview';

const NOTHING = 'Nothing to look at on this branch.';

function heading(report: SessionBranchReport): string {
  const count = findingsCount(report);
  return count || report.testFiles.length || report.removedTests.length ? branchTitle(count) : NOTHING;
}

function Risk({ risk }: Readonly<{ risk: BranchRisk }>): ReactNode {
  const theme = useTheme();
  const more = risk.files.length - BRANCH_FILES_SHOWN;
  return (
    <box flexDirection="column" flexShrink={0} paddingTop={1}>
      <text fg={theme.warning}>
        <b>{plainText(risk.text)}</b>
      </text>
      {risk.files.slice(0, BRANCH_FILES_SHOWN).map((file) => (
        <text key={file} fg={theme.text}>{`  ${plainText(file)}`}</text>
      ))}
      {more > 0 ? <text fg={theme.muted}>{`  and ${more} more`}</text> : null}
    </box>
  );
}

function Proof({ step }: Readonly<{ step: Exclude<Step, { at: 'ask' }> }>): ReactNode {
  const theme = useTheme();
  if (step.at === 'idle') return null;
  if (step.at === 'reading') return <text fg={theme.muted}>{'\nReading the branch…'}</text>;
  if (step.at === 'running') return <text fg={theme.info}>{'\nRunning the tests… s stops them.'}</text>;
  const { outcome, reason, output } = step.result;
  return (
    <box flexDirection="column" flexShrink={0} paddingTop={1}>
      <text fg={theme.text}>
        <b>{RED_PROOF_OUTCOMES[outcome]}</b>
      </text>
      <text fg={theme.muted}>{plainText(reason)}</text>
      {output ? <text fg={theme.text}>{plainText(output)}</text> : null}
    </box>
  );
}

/** "Put in the prompt" and "Copy", for the message about the weaker tests. */
function useDraftKeys(sessionId: string, report: SessionBranchReport): { keys: KeyBinding[]; done: string } {
  const { link, dialogs } = useShell();
  const copy = useCopy();
  const [done, setDone] = useState('');
  const store = useLiveSessions();
  // OpenCode takes the message from the clipboard alone.
  const canType = sessionsOf(store).find((one) => one.sessionId === sessionId)?.runtime !== 'opencode';
  if (!report.weakened.length && !report.removedTests.length) return { keys: [], done };
  const put = async (): Promise<void> => {
    if (await draftFindings({ link, dialogs }, sessionId, report.repository)) setDone('It is in the prompt, not sent.');
  };
  const keys: KeyBinding[] = [{ key: 'y', label: 'copy the message', run: () => copy(findingsText(report)) }];
  return { keys: canType ? [{ key: 'p', label: 'put in the prompt', run: () => void put() }, ...keys] : keys, done };
}

interface ReportProps {
  readonly sessionId: string;
  readonly report: SessionBranchReport;
  readonly focused: boolean;
  readonly pick: (repository: string) => void;
}

/** The proof's keys and the other repositories of the session. */
function useOtherKeys({ report, pick }: ReportProps, proof: ReturnType<typeof useRedProof>): KeyBinding[] {
  const { dialogs } = useShell();
  const other = async (): Promise<void> => {
    const picked = await dialogs.pick({ title: 'Repository', choices: report.repositories.map((one) => ({ id: one, title: plainText(one) })), initial: report.repository });
    if (picked !== null) pick(picked);
  };
  const busy = proof.step.at === 'reading' || proof.step.at === 'running';
  return [
    ...(report.testFiles.length && !busy ? [{ key: 't', label: 'check the test failed before', run: proof.start }] : []),
    ...(proof.step.at === 'running' ? [{ key: 's', label: 'stop', run: proof.stop }] : []),
    ...(report.repositories.length > 1 ? [{ key: 'o', label: 'repository', run: () => void other() }] : []),
  ];
}

function Report(props: Readonly<ReportProps>): ReactNode {
  const { sessionId, report, focused } = props;
  const theme = useTheme();
  const draft = useDraftKeys(sessionId, report);
  const proof = useRedProof(sessionId, report.repository);
  const { step } = proof;
  // While the command is read, its preview has the keys.
  useKeys(focused && step.at !== 'ask', [...draft.keys, ...useOtherKeys(props, proof)]);
  const weaker = findingsText(report);
  if (step.at === 'ask') return <ProofPreview plan={step.plan} command={step.command} focused={focused} run={proof.run} other={proof.other} back={proof.back} />;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={heading(report)} tone="accent" />
      <Message text={`Repository: ${plainText(report.repository)}`} />
      <Scroll focused={focused} wrap>
        <box flexDirection="column" flexShrink={0} paddingLeft={1}>
          <text fg={theme.muted}>{branchComparedText(report.base)}</text>
          {report.isPartial ? <text fg={theme.warning}>{BRANCH_PARTIAL}</text> : null}
          {report.risks.map((risk) => (
            <Risk key={risk.text} risk={risk} />
          ))}
          {weaker ? <text fg={theme.warning}>{'\nWeaker checks'}</text> : null}
          {weaker ? <text fg={theme.text}>{plainText(weaker)}</text> : null}
          {draft.done ? <text fg={theme.info}>{draft.done}</text> : null}
          <Proof step={step} />
        </box>
      </Scroll>
    </box>
  );
}

export function BranchView({ target, focused }: ViewProps): ReactNode {
  const { navigation } = useShell();
  const sessionId = sessionOf(target);
  const [repository, setRepository] = useState('');
  const loaded = useBranchReport(sessionId, repository, true);
  const leave = (): void => {
    if (!escapeIsHeld()) navigation.close();
  };
  useKeys(focused, [{ key: 'escape', label: 'back', run: leave }]);
  return <State of={loaded}>{(report) => (report ? <Report key={report.repository} sessionId={sessionId} report={report} focused={focused} pick={setRepository} /> : <Message text="This computer has no branch checks." />)}</State>;
}
