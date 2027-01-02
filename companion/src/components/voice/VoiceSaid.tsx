// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What this device says to the voice of the computer: typed, or dictated with
// its own microphone, and what came of each. A yes is never said here: the
// questions and the plans have their buttons.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { VoiceTurnDto } from '@axiboard/shared/remote/dto-voice';
import { DictationStrip } from '@/components/composer/DictationStrip';
import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Field, Hint } from '@/components/form';
import { finishDictation, startDictation, useDictation } from '@/dictation/dictation';
import { useDictationReady } from '@/dictation/queries';
import { useShown } from '@/layout/shown';
import { colors, spacing } from '@/theme';
import { pickLine, sayToVoice, stopVoice, useMaySay, useSaid } from '@/voice/said';

/** Whose dictation it is: no session's, so that its text is in no field of one. */
const HERE = 'voice-said';
const MAX_CHARS = 4000;

const STATE_COLOR: Partial<Record<VoiceTurnDto['state'], string>> = { asks: colors.attention, failed: colors.danger, done: colors.running };

type Ask = (doing: Promise<string | null>) => void;

function Lines({ turn: { id, card }, ask }: { turn: VoiceTurnDto; ask: Ask }) {
  if (!card) return null;
  return (
    <View style={styles.lines}>
      <Text style={styles.cardTitle}>{card.title}</Text>
      {card.rows.map(({ text, name, detail, at }, index) => {
        const words = [text, name && `“${name}”`, detail, at !== undefined && new Date(at).toLocaleString()].filter(Boolean).join(' · ');
        return card.isChoice ? (
          <Pressable key={index} onPress={() => ask(pickLine(id, index + 1))} style={({ pressed }) => [styles.line, pressed && styles.pressed]} accessibilityRole="button">
            <Text style={styles.link}>{words}</Text>
          </Pressable>
        ) : (
          <Text key={index} style={styles.text} selectable>
            {words}
          </Text>
        );
      })}
    </View>
  );
}

function Turn({ turn, ask }: { turn: VoiceTurnDto; ask: Ask }) {
  const { said, action, name, outcome, state, isThinking } = turn;
  const did = [action, name && `“${name}”`].filter(Boolean).join(' ');
  const now = outcome || (state === 'working' ? 'Working…' : '');
  return (
    <View style={styles.turn}>
      <Text style={styles.said}>{said}</Text>
      {did ? <Text style={styles.text}>{did}</Text> : null}
      {now ? (
        <Text style={[styles.text, { color: STATE_COLOR[state] ?? colors.textDim }]} accessibilityLiveRegion="polite">
          {now}
        </Text>
      ) : null}
      <Lines turn={turn} ask={ask} />
      {isThinking ? <FactoryButton label="Stop" accessibilityLabel="Stop what the voice is doing" onPress={() => ask(stopVoice())} /> : null}
    </View>
  );
}

/** The microphone of this device: what it writes goes in the field, to be read before it is sent. */
function Microphone({ write }: { write: (said: string) => void }) {
  const isReady = useDictationReady();
  const phase = useDictation((s) => s.phase);
  const isHere = useDictation((s) => s.sessionId === HERE);
  if (!isReady) return null;
  const isListening = isHere && phase === 'listening';
  return <FactoryButton label={isListening ? 'Done' : 'Speak'} accessibilityLabel={isListening ? 'Finish speaking' : 'Speak to the voice'} disabled={phase !== 'idle' && !isListening} onPress={() => void (isListening ? finishDictation() : startDictation(HERE, write))} />;
}

export function VoiceSaid() {
  const isOffered = useMaySay();
  const turns = useSaid();
  const isShown = useShown();
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  if (!isOffered) return null;
  const ask: Ask = (doing) => {
    setProblem(null);
    void doing.then(setProblem);
  };
  const send = () => {
    const said = text.trim();
    if (!said) return;
    setText('');
    setProblem(null);
    void sayToVoice(said).then((why) => {
      setProblem(why);
      // It did not get there: the words stay, unless others were written meanwhile.
      if (why) setText((now) => now || said);
    });
  };
  return (
    <View style={styles.all}>
      <Hint>Say what the computer should do: open a session, write a note, think a task through. What needs a yes asks you with its buttons.</Hint>
      {turns.map((turn) => (
        <Turn key={turn.id} turn={turn} ask={ask} />
      ))}
      <DictationStrip sessionId={HERE} isShown={isShown} />
      <Field value={text} onChangeText={setText} onSubmitEditing={send} maxLength={MAX_CHARS} placeholder="Tell the voice what to do" returnKeyType="send" accessibilityLabel="What to tell the voice" />
      <ErrorText>{problem}</ErrorText>
      <View style={styles.actions}>
        <Microphone write={(said) => setText((now) => [now.trim(), said].filter(Boolean).join(' '))} />
        <FactoryButton label="Send" accessibilityLabel="Send to the voice" disabled={!text.trim()} onPress={send} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: spacing.sm },
  turn: { gap: spacing.xs, padding: spacing.md, borderRadius: 10, backgroundColor: colors.surface, alignItems: 'flex-start' },
  said: { color: colors.text, fontSize: 15, fontWeight: '600' },
  text: { color: colors.text, fontSize: 15 },
  lines: { gap: spacing.xs, alignSelf: 'stretch' },
  cardTitle: { color: colors.textDim, fontSize: 13 },
  line: { minHeight: 44, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  link: { color: colors.accent, fontSize: 15 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
