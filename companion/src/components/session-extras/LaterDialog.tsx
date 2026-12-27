// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's "Later…": until when a session is set aside, why, and whether it is stopped too.
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Chips, Field, Hint, Label, PrimaryButton, SwitchRow } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { setLater } from '@/session-extras/later';
import { runAction } from '@/session-extras/run';
import { sessionTitle, type Session } from '@/sessions/model';
import { request } from '@/store/connection';
import { spacing } from '@/theme';
import type { SetAsideDto } from '@axiboard/shared/remote/dto-session-extras';
import { resolveSnoozePresets, toLocalInputValue } from '@axiboard/shared/snooze';

const MAX_NOTE = 200;

/** The date field's text: local time, to the minute. */
const inField = (time: string) => toLocalInputValue(new Date(time)).replace('T', ' ');

/** The time the field says, or null for text that is none. */
function timeOf(text: string): Date | null {
  const parts = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!parts) return null;
  const [, year, month, day, hour, minute] = parts.map(Number);
  return new Date(year, month - 1, day, hour, minute);
}

const tomorrowMorning = () =>
  resolveSnoozePresets()
    .filter(({ id }) => id === 'tomorrow')
    .map(({ snoozedUntil }) => inField(snoozedUntil))
    .join('');

export type LaterTarget = { session: Session; running: boolean; before?: SetAsideDto };

/** Mounted only while it is open, so it starts from what the session has. */
export function LaterDialog({ target: { session, running, before }, onClose }: { target: LaterTarget; onClose: () => void }) {
  const [now] = useState(() => new Date());
  const [until, setUntil] = useState(() => (before ? inField(before.until) : tomorrowMorning()));
  const [note, setNote] = useState(before?.note ?? '');
  const [stops, setStops] = useState(false);
  const [busy, setBusy] = useState(false);
  const presets = resolveSnoozePresets(now).map(({ id, label, snoozedUntil }) => ({ key: inField(snoozedUntil), label, id }));

  const submit = async () => {
    const at = timeOf(until);
    if (!at || at.getTime() <= Date.now()) {
      Alert.alert('Pick a time in the future.', 'As year-month-day hour:minute.');
      return;
    }
    setBusy(true);
    if (!(await setLater(session.sessionId, { until: at.toISOString(), note }))) {
      setBusy(false);
      return;
    }
    onClose();
    // It is set aside already: what went wrong with the stop is told apart.
    if (stops) await runAction(request('stop-session', [session.sessionId]));
  };

  return (
    <Sheet visible title={`Set aside until later: ${sessionTitle(session)}`} onClose={onClose}>
      <View style={styles.body}>
        <Hint>The session leaves the lists and waits under “Later”. It comes back sooner if it asks you something.</Hint>
        <Label>Comes back</Label>
        <Chips items={presets} selected={until} onSelect={setUntil} />
        <Field value={until} onChangeText={setUntil} accessibilityLabel="Date and time" placeholder="YYYY-MM-DD HH:MM" />
        <Label>Why (optional)</Label>
        <Field value={note} onChangeText={setNote} accessibilityLabel="Why (optional)" maxLength={MAX_NOTE} autoCapitalize="sentences" />
        {running ? <SwitchRow label="Stop the session too" value={stops} onChange={setStops} /> : null}
        <PrimaryButton label="Set aside" busy={busy} onPress={submit} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.xl, paddingBottom: spacing.md, gap: spacing.sm },
});
