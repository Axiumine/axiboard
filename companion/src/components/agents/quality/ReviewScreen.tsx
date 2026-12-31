// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask a review: the agent, the CLI it runs on, what will be sent to whom, and the verdicts so far. Nothing is sent
// before the button.
import { useIsFetching } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { agentKey, useAgentRead, useAgentRequest } from '@/agents/api';
import { useReadOnArrival } from '@/agents/quality/useReadOnArrival';
import { useStartableAgents } from '@/agents/quality/useStartableAgents';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Label, PrimaryButton, SelectRow } from '@/components/form';
import { useCapability } from '@/store/connection';
import { firstReviewer, NO_REVIEWER, passOverQuestion, reviewSentText } from '@axiboard/shared/agents-quality-words';
import type { AgentReviewPreview, AgentReviewRequest } from '@axiboard/shared/remote/dto-agents-review';
import { Message, Page, styles, Waiting } from './parts';
import { ReviewVerdicts } from './ReviewVerdicts';
import { useReviews } from './useReviews';

/** A model reads the whole diff. */
const REVIEW_TIMEOUT_MS = 900_000;

export function ReviewScreen({ sessionId }: { sessionId: string }) {
  const agents = useStartableAgents();
  const can = useCapability('ask-agent-review');
  if (!agents.data) {
    return (
      <Page>
        <Waiting read={agents} />
      </Page>
    );
  }
  const first = firstReviewer(agents.startable);
  if (!can && agents.online) return <Message text="Update Axiboard on the computer to use this." />;
  return first ? <Review sessionId={sessionId} agents={agents.startable} firstId={first.id} /> : <Message text={NO_REVIEWER} />;
}

function useReview(sessionId: string, firstId: string) {
  const [profileId, setProfile] = useState(firstId);
  const [cli, setCli] = useState('');
  const [folder, setFolder] = useState('');
  const request: AgentReviewRequest = { sessionId, profileId, ...(cli ? { cli } : {}), ...(folder ? { folder } : {}) };
  const preview = useAgentRead('preview-agent-review', [request], { timeoutMs: 60_000 });
  useReadOnArrival(preview, JSON.stringify(request));
  // What goes is what is on screen: nothing is asked while it is read again, or when it could not be.
  const reading = useIsFetching({ queryKey: agentKey('preview-agent-review', [request]) }) > 0;
  const shown = preview.error ? undefined : preview.data;
  const reviews = useReviews(sessionId);
  const write = useAgentRequest();
  const sending = useRef(false);
  const ask = async () => {
    if (sending.current) return;
    sending.current = true;
    await write.run('ask-agent-review', [request], { timeoutMs: REVIEW_TIMEOUT_MS });
    sending.current = false;
  };
  // A refusal was of the choice before.
  const choose = (set: (value: string) => void) => (value: string) => {
    write.clear();
    set(value);
  };
  return { profileId, setProfile: choose(setProfile), setCli: choose(setCli), setFolder: choose(setFolder), preview, shown, reading, reviews, write, ask };
}

type Form = ReturnType<typeof useReview>;

function Sent({ preview, form }: { preview: AgentReviewPreview; form: Form }) {
  return (
    <>
      <Label>CLI of the review</Label>
      <SelectRow title="CLI of the review" choices={preview.clis.map((one) => ({ key: one.id, label: one.label }))} selected={preview.cli} onSelect={form.setCli} />
      <Label>Repository</Label>
      {preview.folders.length < 2 ? <Text style={styles.mono}>{preview.folder}</Text> : <SelectRow title="Repository" choices={preview.folders.map((one) => ({ key: one, label: one }))} selected={preview.folder} onSelect={form.setFolder} />}
      <Text style={styles.note}>{reviewSentText(preview)}</Text>
    </>
  );
}

/** What a rule of the project still asks, and the user's way past it. */
function Landing({ landing }: { landing: NonNullable<AgentReviewPreview['landing']> }) {
  const write = useAgentRequest();
  const { reason, projectId, folderPath, commit } = landing;
  const passOver = () =>
    Alert.alert('Review before landing', passOverQuestion(reason), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Let it land', style: 'destructive', onPress: () => void write.run('allow-agent-landing', [{ projectId, folderPath, commit }]) },
    ]);
  return (
    <View style={styles.actions}>
      <Text style={styles.note}>{reason}</Text>
      <FactoryButton label="Let it land anyway…" onPress={passOver} disabled={write.busy} />
      <ErrorText>{write.error}</ErrorText>
    </View>
  );
}

function Review({ sessionId, agents, firstId }: { sessionId: string; agents: ReturnType<typeof useStartableAgents>['startable']; firstId: string }) {
  const form = useReview(sessionId, firstId);
  const { preview, shown, write, reviews } = form;
  return (
    <Page>
      <Label>Reviewer</Label>
      <SelectRow title="Reviewer" choices={agents.map((agent) => ({ key: agent.id, label: agent.name }))} selected={form.profileId} onSelect={form.setProfile} />
      {shown ? <Sent preview={shown} form={form} /> : <Waiting read={preview} what="Reading the branch…" />}
      <ErrorText>{write.error}</ErrorText>
      <PrimaryButton label="Ask for the review" busyLabel="Reviewing…" busy={write.busy} disabled={!shown || form.reading || !preview.online} onPress={() => void form.ask()} />
      {shown?.landing ? <Landing key={shown.landing.commit} landing={shown.landing} /> : null}
      {reviews.data ? <ReviewVerdicts reviews={reviews.data} /> : <Waiting read={reviews} />}
    </Page>
  );
}
