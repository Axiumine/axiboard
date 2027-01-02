// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import type { Rename, Run } from '@/components/project/actions';
import { trackOptions } from '@/components/project/actions';
import { RenamePrompt } from '@/components/project/RenamePrompt';
import { ProjectSessionRow } from '@/components/projects/ListRows';
import { SessionActions } from '@/components/SessionActions';
import { Sheet } from '@/components/Sheet';
import { useTextScale } from '@/layout/size';
import { useCardScale } from '@/overview/fit';
import { placeTracks, trackGroups, type ShownTrack } from '@/overview/track-rows';
import { useSessionMemory } from '@/processes/session-memory';
import { trackTint } from '@/projects/drawer';
import type { Project, Track } from '@/projects/model';
import { act } from '@/projects/queries';
import { useSessionsLater } from '@/session-extras/later';
import { launchLabel } from '@/sessions/launches';
import { shownState, type Session } from '@/sessions/model';
import { useLaunchIndex } from '@/sessions/useLaunchIndex';
import { useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { WIDGETS } from '@axiboard/shared/overview/registry';
import { More } from '../bodies/parts';
import { CardText } from '../CardText';
import type { OwnProps } from './index';

// The tracks of the project with their latest sessions, in the rows the Projects tab has: as many as fit.

/** A session's row with a text of the usual size, and its two lines of text, which grow with the system's. */
const ROW = 60;
const ROW_TEXT = 34;

type HeadProps = { group: ShownTrack; project: Project; height: number; onNew: () => void; onMenu: () => void };

/** The name of a track, which opens its menu, with a new session beside it. */
function TrackHead({ group: { track, sessions }, project, height, onNew, onMenu }: HeadProps) {
  const name = track?.name ?? 'General';
  const isDone = track?.status === 'done';
  const words = (
    <>
      <CardText style={[styles.name, { color: trackTint(project, track).fg }]} numberOfLines={1}>
        {name}
      </CardText>
      <CardText style={styles.count}>{isDone ? `done · ${sessions.length}` : sessions.length}</CardText>
    </>
  );
  return (
    <View style={[styles.head, { height }]}>
      {track ? (
        <Pressable onPress={onMenu} style={({ pressed }) => [styles.words, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Track ${name}, ${sessions.length} sessions`} accessibilityHint="Opens its menu">
          {words}
        </Pressable>
      ) : (
        <View style={styles.words}>{words}</View>
      )}
      <Pressable onPress={onNew} style={({ pressed }) => [styles.plus, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={track ? `New session in ${name}` : 'New session'}>
        <Ionicons name="add" size={20} color={colors.accent} />
      </Pressable>
    </View>
  );
}

/** Calls the computer, and says what did not work: the project is read again by itself. */
const run: Run = async (method, params, after) => {
  try {
    await act(method, params);
    after?.();
  } catch (error) {
    Alert.alert('That did not work', error instanceof Error ? error.message : String(error));
  }
};

type GroupProps = Omit<HeadProps, 'height'> & { heights: { head: number; row: number }; launches: ReadonlyMap<string, Session>; memory: ReadonlyMap<string, number>; onPress: (session: Session) => void; onLongPress: (session: Session) => void };

function TrackGroupRows({ heights, launches, memory, onPress, onLongPress, ...head }: GroupProps) {
  const live = useConnection((state) => state.live);
  const notices = useConnection((state) => state.notices);
  return (
    <>
      <TrackHead {...head} height={heights.head} />
      {head.group.shown.map((session) => (
        <View key={session.sessionId} style={[styles.row, { height: heights.row }]}>
          <ProjectSessionRow session={session} project={head.project} state={shownState(session.sessionId, live[session.sessionId], notices)} showTrack={false} ram={memory.get(session.sessionId)} launch={launchLabel(session, launches)} onPress={onPress} onLongPress={onLongPress} />
        </View>
      ))}
    </>
  );
}

/** The dialogs the rows open: the menu of a track, the one of a session, and the name of a new track. */
function useDialogs(project: Project) {
  const [track, setTrack] = useState<Track | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [rename, setRename] = useState<Rename | null>(null);
  const dialogs = (
    <>
      <Sheet visible={!!track} title={track?.name} options={track ? trackOptions(project, track, run, setRename) : []} onClose={() => setTrack(null)} />
      <SessionActions session={session} onClose={() => setSession(null)} />
      <RenamePrompt rename={rename} run={run} onClose={() => setRename(null)} />
    </>
  );
  return { dialogs, setTrack, setSession, newTrack: () => setRename({ kind: 'new-track', id: project.id, name: '' }) };
}

const newSession = (project: Project, track: Track | null): void => {
  router.push({ pathname: '/new', params: { target: track ? `t:${track.id}` : `p:${project.id}` } });
};

export function Tracks({ project, room, onAction }: OwnProps) {
  const { fit } = useCardScale();
  const textScale = useTextScale();
  const canAdd = useCapability('create-track');
  const { dialogs, setTrack, setSession, newTrack } = useDialogs(project);
  const heights = { head: fit.heights.more, row: ROW + ROW_TEXT * Math.max(0, textScale - 1), foot: fit.heights.more };
  const { bySession } = useSessionsLater();
  const { shown, more } = placeTracks(
    useMemo(() => trackGroups(project, bySession), [project, bySession]),
    room,
    heights,
  );
  const launches = useLaunchIndex();
  const memory = useSessionMemory();
  return (
    <>
      {shown.map((group) => (
        <TrackGroupRows
          key={group.track?.id ?? ''}
          group={group}
          project={project}
          heights={heights}
          launches={launches}
          memory={memory}
          onNew={() => newSession(project, group.track)}
          onMenu={() => setTrack(group.track)}
          onPress={({ sessionId }) => {
            void onAction({ op: 'open-session', id: sessionId }, {});
          }}
          onLongPress={setSession}
        />
      ))}
      <View style={styles.foot}>
        <More more={more} shown={shown.length} isLeast={false} title="Tracks" opens={WIDGETS.tracks.opens ?? null} onAction={onAction} />
        {canAdd ? (
          <Pressable onPress={newTrack} style={({ pressed }) => [styles.add, { height: heights.foot }, pressed && styles.pressed]} accessibilityRole="button">
            <CardText style={styles.addText}>New track…</CardText>
          </Pressable>
        ) : null}
      </View>
      {dialogs}
    </>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center' },
  words: { flex: 1, height: '100%', flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: 6 },
  name: { flexShrink: 1, fontSize: 15, fontWeight: '600' },
  count: { flexShrink: 0, color: colors.textDim, fontSize: 13, fontVariant: ['tabular-nums'] },
  plus: { width: 48, height: '100%', alignItems: 'center', justifyContent: 'center', marginRight: -spacing.sm, borderRadius: 6 },
  // The row has a padding of its own beside its words.
  row: { justifyContent: 'center', overflow: 'hidden', marginHorizontal: -spacing.sm },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  add: { justifyContent: 'center', paddingHorizontal: spacing.sm, marginRight: -spacing.sm, marginLeft: 'auto', borderRadius: 6 },
  addText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  pressed: { backgroundColor: 'rgba(255,255,255,0.05)' },
});
