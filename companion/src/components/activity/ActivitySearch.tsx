// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { actionsOf, type ActivityPeriod, type PickedSignal } from '@/activity/model';
import { useActionSearch } from '@/activity/queries';
import { Field, SwitchRow } from '@/components/form';
import type { Project } from '@/projects/model';
import { signalName } from '@axiboard/shared/activity-text';
import type { ActivityOverview } from '@axiboard/shared/activity-types';
import { Section } from '../project/Section';
import { ActionLine } from './ActionLine';
import { AgentFilter } from './AgentFilter';
import { ActivityButton, Empty, Failure, Line, Loading, activityStyles } from './ActivityParts';
import { MoreButton } from './ActivityTimeline';

const PAUSE_MS = 400;

/**
 * The Search view: the actions of the period whose tool or target holds the words (without words, the latest ones), the newest first,
 * only the errors or one agent's if asked, only those of the signal that was tapped until it is taken away, a page at a time. A tap opens the timeline of the session the action is in.
 */
export function ActivitySearchView({ project, period, overview, onOpen, signal, onSignal }: {
  project: Project; period: ActivityPeriod; overview: ActivityOverview | undefined; onOpen: (sessionId: string) => void;
  signal: PickedSignal | null; onSignal: (signal: null) => void;
}) {
  const [text, setText] = useState('');
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [agent, setAgent] = useState('');
  // The words are asked for when the typing pauses: a request for each key would be a request for each key.
  const asked = useAfterPause(text.trim());
  const query = useActionSearch(project.id, { text: asked, errorsOnly, agent, signal, period, enabled: true });
  const actions = actionsOf(query.data?.pages);
  // The overview lists a hundred sessions: the pages have the titles of the others.
  const titles = new Map([...(query.data?.pages ?? []).flatMap((page) => Object.entries(page.titles ?? {})), ...(overview?.sessions ?? []).map(({ sessionId, title }) => [sessionId, title || 'Session'] as const)]);
  return (
    <Section title="Search the actions">
      <Field
        value={text}
        onChangeText={setText}
        placeholder="A command, a file, a tool…"
        returnKeyType="search"
        clearButtonMode="while-editing"
        maxLength={200}
        accessibilityLabel="Search the actions"
      />
      <SwitchRow label="Only the errors" value={errorsOnly} onChange={setErrorsOnly} />
      {signal ? (
        <View>
          <Line title={`Signal: ${signalName(signal)}`} detail="Only the actions it was counted from." />
          <View style={activityStyles.actions}><ActivityButton label="Show every action" onPress={() => onSignal(null)} /></View>
        </View>
      ) : null}
      <AgentFilter agents={query.data?.pages[0]?.agents} value={agent} onChange={setAgent} />
      <View>
        {query.isLoading ? <Loading /> : null}
        <Failure error={query.error} />
        {actions.map((action) => (
          <ActionLine key={action.id} action={action} withDay where={titles.get(action.sessionId)} onPress={() => onOpen(action.sessionId)} />
        ))}
        {query.data && !actions.length ? <Empty>{asked || errorsOnly || agent || signal ? 'No action matches.' : 'No action was read in this period.'}</Empty> : null}
        <MoreButton query={query} />
      </View>
    </Section>
  );
}

/** A value once it has stayed the same for a moment. */
function useAfterPause<T>(value: T, ms = PAUSE_MS): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
