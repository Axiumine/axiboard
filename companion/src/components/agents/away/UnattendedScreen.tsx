// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What goes on with nobody there: the branches the night left to review, what waits for tonight, the sessions that wait,
// and what the last morning summary said. Each row can be opened or taken back.

import { router, Stack } from 'expo-router';
import { type ReactElement, type ReactNode } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';

import { useAgentRead, useAgentSend } from '@/agents/api';
import { ScreenKeyboardSpacer } from '@/components/composer/ScreenKeyboardSpacer';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { Section } from '@/components/project/Section';
import { AWAY_WORDS, clockOf, MORNING_KINDS, nightDetail, nightWindow } from '@axiboard/shared/agents-away-unattended';
import type { NightItemView, WaitView } from '@axiboard/shared/remote/dto-agents-unattended';
import { BAD_TIME, CLOCK, ReadState, styles, TimeField } from './parts';

const openSession = (id: string) => router.push({ pathname: '/session/[id]', params: { id } });

function Row({ text, detail, children }: { text: string; detail: string; children?: ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={styles.text}>{text}</Text>
      <Text style={styles.note}>{detail}</Text>
      {children ? <View style={styles.buttons}>{children}</View> : null}
    </View>
  );
}

function Open({ sessionId, text }: { sessionId: string; text: string }) {
  return <FactoryButton label={AWAY_WORDS.openSession} accessibilityLabel={`${AWAY_WORDS.openSession}: ${text}`} onPress={() => openSession(sessionId)} />;
}

/** A queued item can have another start time (the end keeps its clock time) or be taken back. */
function Queued({ item }: { item: NightItemView }) {
  const { busy, send } = useAgentSend();
  // An emptied box asks for nothing, as on the desktop.
  const change = async (from: string) => {
    if (!from || from === clockOf(item.startAt)) return true;
    if (CLOCK.test(from)) return !!(await send('change-night-item', [item.id, nightWindow(from, clockOf(item.until), new Date())]));
    Alert.alert(BAD_TIME);
    return true;
  };
  return (
    <>
      <TimeField label={`Start of ${item.text}`} value={clockOf(item.startAt)} onSave={change} />
      <FactoryButton label="Cancel" accessibilityLabel={`Cancel ${item.text}`} disabled={busy} onPress={() => void send('cancel-night-item', [item.id])} />
    </>
  );
}

function NightRow({ item }: { item: NightItemView }) {
  return (
    <Row text={item.text} detail={nightDetail(item)}>
      {item.status === 'queued' ? <Queued item={item} /> : null}
      {item.sessionId ? <Open sessionId={item.sessionId} text={item.text} /> : null}
    </Row>
  );
}

function WaitRow({ wait }: { wait: WaitView }) {
  const { busy, send } = useAgentSend();
  return (
    <Row text={wait.session} detail={`Waits ${wait.text}`}>
      <Open sessionId={wait.sessionId} text={wait.session} />
      <FactoryButton label={AWAY_WORDS.stopWaiting} accessibilityLabel={`${AWAY_WORDS.stopWaiting}: ${wait.session}`} disabled={busy} onPress={() => void send('cancel-session-wait', [wait.id])} />
    </Row>
  );
}

function Block({ title, empty, rows }: { title: string; empty: string; rows: ReactElement[] }) {
  return <Section title={title}>{rows.length ? rows : <Text style={styles.note}>{empty}</Text>}</Section>;
}

function Summary() {
  const read = useAgentRead('get-morning-summary', []);
  if (!read.data) return <ReadState read={read} />;
  const rows = read.data.map(({ kind, text, sessionId }) => (
    <Row key={`${kind}-${text}`} text={text} detail={MORNING_KINDS[kind]}>
      {sessionId ? <Open sessionId={sessionId} text={text} /> : null}
    </Row>
  ));
  return <Block title={AWAY_WORDS.summary} empty={AWAY_WORDS.noSummary} rows={rows} />;
}

export function UnattendedScreen() {
  const read = useAgentRead('get-unattended-state', []);
  const state = read.data;
  const night = (wanted: (item: NightItemView) => boolean) => (state?.night ?? []).filter(wanted).map((item) => <NightRow key={item.id} item={item} />);
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: AWAY_WORDS.away }} />
      <ConnectionBanner />
      <ScrollView contentContainerStyle={styles.end} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {!read.supported && read.online ? <Text style={styles.error}>This computer cannot show this from here.</Text> : <ReadState read={read} />}
        {state ? (
          <>
            <Block title={AWAY_WORDS.review} empty={AWAY_WORDS.noReview} rows={night((item) => item.status === 'review')} />
            <Block title={AWAY_WORDS.tonight} empty={AWAY_WORDS.noTonight} rows={night((item) => item.status !== 'review' && item.status !== 'cancelled')} />
            <Block
              title={AWAY_WORDS.waits}
              empty={AWAY_WORDS.noWaits}
              rows={state.waits.map((wait) => (
                <WaitRow key={wait.id} wait={wait} />
              ))}
            />
            <Summary />
          </>
        ) : null}
      </ScrollView>
      <ScreenKeyboardSpacer />
    </View>
  );
}
