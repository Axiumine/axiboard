// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a branch changed that a person should look at: the risky files, the tests that got weaker, and the proof that a
// new test failed before.
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { SelectRow } from '@/components/form';
import { BRANCH_FILES_SHOWN, BRANCH_PARTIAL, branchComparedText, branchTitle, findingsCount } from '@axiboard/shared/agents-quality-checks';
import type { BranchRisk, SessionBranchReport } from '@axiboard/shared/remote/dto-agents-checks';
import { Card, Page, styles, Waiting } from './parts';
import { RedProof } from './RedProof';
import { useBranchReport } from './useBranchReport';
import { WeakerChecks } from './WeakerChecks';

function Risk({ risk }: { risk: BranchRisk }) {
  const more = risk.files.length - BRANCH_FILES_SHOWN;
  return (
    <Card>
      <Text style={styles.title}>{risk.text}</Text>
      {risk.files.slice(0, BRANCH_FILES_SHOWN).map((file) => (
        <Text key={file} style={styles.mono}>
          {file}
        </Text>
      ))}
      {more > 0 ? <Text style={styles.note}>and {more} more</Text> : null}
    </Card>
  );
}

function Report({ sessionId, report }: { sessionId: string; report: SessionBranchReport }) {
  return (
    <>
      <Stack.Screen options={{ title: branchTitle(findingsCount(report)) }} />
      <Text style={styles.note}>{branchComparedText(report.base)}</Text>
      {report.isPartial ? <Text style={styles.warn}>{BRANCH_PARTIAL}</Text> : null}
      {report.risks.map((risk) => (
        <Risk key={risk.text} risk={risk} />
      ))}
      {report.weakened.length || report.removedTests.length ? <WeakerChecks key={report.repository} sessionId={sessionId} report={report} /> : null}
      {report.testFiles.length ? <RedProof key={`proof:${report.repository}`} sessionId={sessionId} repository={report.repository} /> : null}
    </>
  );
}

export function BranchScreen({ sessionId }: { sessionId: string }) {
  const [repository, pick] = useState<string>();
  const read = useBranchReport(sessionId, true, repository);
  // The one on screen stays until the one picked is read.
  const [last, setLast] = useState<SessionBranchReport>();
  if (read.data && read.data !== last) setLast(read.data);
  const report = read.data ?? last;
  return (
    <Page>
      {report && report.repositories.length > 1 ? <SelectRow title="Repository" choices={report.repositories.map((one) => ({ key: one, label: one }))} selected={report.repository} onSelect={(one) => (one === repository ? void read.reload() : pick(one))} /> : null}
      {report && report.repositories.length < 2 ? <Text style={styles.mono}>Repository: {report.repository}</Text> : null}
      {!read.data || read.error ? <Waiting read={read} what="Reading the branch…" /> : null}
      {report ? <Report sessionId={sessionId} report={report} /> : null}
    </Page>
  );
}
