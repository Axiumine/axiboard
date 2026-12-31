// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change a session proposed to a skill, or a new skill: its whole diff, and the yes and the no. The yes is given only
// over the text and the files that are shown, and that text and the hash of those files go with it.

import { useState } from 'react';
import { Text, View } from 'react-native';

import { useAgentRequest, useAgentSend } from '@/agents/api';
import { useOnce } from '@/agents/knowledge/hooks';
import { ErrorText, PrimaryButton } from '@/components/form';
import { DiffLines } from '@/components/git/DiffLines';
import { Sheet } from '@/components/Sheet';
import { useSessionTitle } from '@/sessions/titles';
import type { AgentSkill } from '@axiboard/shared/agent-knowledge';
import { filesTakenAway, isNewSkill, skillText, SKILL_WORDS } from '@axiboard/shared/agents-knowledge-skills';
import { lineDiff } from '@axiboard/shared/git-line-diff';
import { Actions, styles, Warnings } from './parts';
import { SkillFiles } from './SkillFiles';

type Proposal = NonNullable<AgentSkill['proposal']>;

/**
 * The three texts that were seen and, with the hash of them, the files that were listed: nothing else of the proposal. An
 * older computer gives no hash, and is sent none.
 */
const seen = ({ name, description, body, filesHash }: Proposal) => ({ name, description, body, ...(filesHash === undefined ? {} : { filesHash }) });

const titleOf = (skill: AgentSkill, proposal: Proposal): string => (isNewSkill(skill) ? `A new skill: ${proposal.name}` : `A change to ${skill.name}`);

/** Every line, the unchanged ones too; past what a diff can show, the two texts whole. */
function Change({ before, after }: { before: string; after: string }) {
  const lines = lineDiff(before, after, Number.MAX_SAFE_INTEGER);
  if (lines.some((line) => line.kind !== 'meta'))
    return (
      <View>
        <DiffLines lines={lines} style={styles.diff} />
      </View>
    );
  return (
    <>
      {lines.length ? <Text style={styles.warn}>Too many changes to mark: here is the new text, then the old one.</Text> : null}
      <Text style={[styles.text, styles.diff]}>{after}</Text>
      {lines.length ? <Text style={[styles.removed, styles.diff]}>{before}</Text> : null}
    </>
  );
}

function Origin({ skill, proposal }: { skill: AgentSkill; proposal: Proposal }) {
  const title = useSessionTitle(proposal.sourceSessionId ?? undefined);
  return (
    <>
      <Text style={styles.note}>{proposal.sourceSessionId ? `proposed by “${title || 'a session'}”` : `copied from ${skill.source}`}</Text>
      {proposal.quote ? <Text style={styles.note}>From: “{proposal.quote}”</Text> : null}
    </>
  );
}

/** `skill` as it was when the review was opened: what changes meanwhile is refused by the computer. */
function Review({ skill, proposal, onClose }: { skill: AgentSkill; proposal: Proposal; onClose: () => void }) {
  const request = useAgentRequest();
  const [busy, once] = useOnce();
  const gone = filesTakenAway(skill);
  const decide = (accept: boolean) =>
    once(async () => {
      if (await request.run('decide-agent-skill', [skill.id, accept, seen(proposal)])) onClose();
    });
  return (
    <Sheet visible title={titleOf(skill, proposal)} onClose={onClose}>
      <View style={styles.sheet}>
        <Origin skill={skill} proposal={proposal} />
        <Warnings warnings={skill.warnings} />
        <Change before={isNewSkill(skill) ? '' : skillText(skill)} after={skillText(proposal)} />
        <SkillFiles skillId={skill.id} files={proposal.files} filesHash={proposal.filesHash} isProposal />
        {gone.length ? (
          <Text style={styles.note}>
            {SKILL_WORDS.takesAway} {gone.join(', ')}
          </Text>
        ) : null}
        <ErrorText>{request.error}</ErrorText>
        <PrimaryButton label="Accept" busy={busy} onPress={() => void decide(true)} />
        <Actions items={[{ label: 'Discard', danger: true, disabled: busy, onPress: () => void decide(false) }]} />
      </View>
    </Sheet>
  );
}

export function SkillProposal({ skill }: { skill: AgentSkill }) {
  const [reviewed, setReviewed] = useState<AgentSkill | null>(null);
  const { send } = useAgentSend();
  const [busy, once] = useOnce();
  const { proposal } = skill;
  if (!proposal) return null;
  return (
    <View style={styles.item}>
      <Text style={styles.text}>{titleOf(skill, proposal)}</Text>
      <Origin skill={skill} proposal={proposal} />
      <Warnings warnings={skill.warnings} />
      <Actions
        items={[
          { label: 'See the change', onPress: () => setReviewed(skill) },
          { label: 'Discard', disabled: busy, onPress: () => void once(() => send('decide-agent-skill', [skill.id, false, seen(proposal)])) },
        ]}
      />
      {reviewed?.proposal ? <Review skill={reviewed} proposal={reviewed.proposal} onClose={() => setReviewed(null)} /> : null}
    </View>
  );
}
