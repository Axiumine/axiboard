// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { actionsOf, type ActivityPeriod } from '@/activity/model';
import { useActionSearch } from '@/activity/queries';
import { Field, SwitchRow } from '@/components/form';
import type { Project } from '@/projects/model';
import type { ActivityOverview } from '@axiboard/shared/activity-types';
import { Section } from '../project/Section';
import { ActionLine } from './ActionLine';
import { Empty, Failure, Loading } from './ActivityParts';
import { MoreButton } from './ActivityTimeline';

const PAUSE_MS = 400;

/**
 * The Search view: the actions of the period whose tool or target holds the words (without words, the latest ones), the newest first,
 * only the errors if asked, a page at a time. A tap opens the timeline of the session the action is in.
 */
export function ActivitySearchView({ project, period, overview, onOpen }: { project: Project; period: ActivityPeriod; overview: ActivityOverview | undefined; onOpen: (sessionId: string) => void }) {
  const [text, setText] = useState('');
  const [errorsOnly, setErrorsOnly] = useState(false);
  // The words are asked for when the typing pauses: a request for each key would be a request for each key.
  const asked = useAfterPause(text.trim());
  const query = useActionSearch(project.id, { text: asked, errorsOnly, period, enabled: true });
  const actions = actionsOf(query.data?.pages);
  const titles = new Map((overview?.sessions ?? []).map(({ sessionId, title }) => [sessionId, title || 'Session']));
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
      <View>
        {query.isLoading ? <Loading /> : null}
        <Failure error={query.error} />
        {actions.map((action) => (
          <ActionLine key={action.id} action={action} withDay where={titles.get(action.sessionId)} onPress={() => onOpen(action.sessionId)} />
        ))}
        {query.data && !actions.length ? <Empty>{asked || errorsOnly ? 'No action matches.' : 'No action was read in this period.'}</Empty> : null}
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
