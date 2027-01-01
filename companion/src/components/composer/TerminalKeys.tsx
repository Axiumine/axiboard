// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type AccessibilityActionEvent, type GestureResponderEvent } from 'react-native';
import { create } from 'zustand';

import { Sheet } from '@/components/Sheet';
import { isLowWindow, useWindowHeight } from '@/layout/size';
import { ON_COMPUTER } from '@/shell/words';
import { sendTerminalCommand } from '@/terminal/commands';
import { encode, holdsAny, parseAction, spoken, type BarButton, type Command, type Modifiers } from '@/terminal/keys';
import { TERMINAL_BUTTONS } from '@/terminal/terminal-buttons.generated';
import { colors, spacing } from '@/theme';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });
const { look, rows, fn, more } = TERMINAL_BUTTONS;
const REPEATS = new Set(TERMINAL_BUTTONS.repeat);
// How far up the finger goes for a key's swipe-up action, in points.
const SWIPE = 18;
// A key's height in a low window: the label and the swipe-up one still fit.
const LOW_KEY = 36;
const REPEAT_DELAY = 400;
const REPEAT_EVERY = 60;

type Press = 'idle' | 'down' | 'up';
type Gesture = { y: number; mode: Press; repeated: boolean; delay?: ReturnType<typeof setTimeout>; timer?: ReturnType<typeof setInterval> };

/**
 * One key: a tap does its action, a swipe up its `up` action (whose label sits
 * small and faint above the key's own, and lights up while the finger is up
 * there). Keys of terminal-buttons.yml's repeat_while_held repeat while held.
 */
function BarKey({ button, lit, sheet, low, onAction }: { button: BarButton; lit?: boolean; sheet?: boolean; low?: boolean; onAction: (action: string) => void }) {
  const [press, setPress] = useState<Press>('idle');
  const gesture = useRef<Gesture>({ y: 0, mode: 'idle', repeated: false });

  useEffect(() => {
    const current = gesture.current;
    return () => {
      clearTimeout(current.delay);
      clearInterval(current.timer);
    };
  }, []);

  const setMode = (mode: Press) => {
    gesture.current.mode = mode;
    setPress(mode);
  };
  const stopRepeating = () => {
    const current = gesture.current;
    clearTimeout(current.delay);
    clearInterval(current.timer);
    current.delay = undefined;
    current.timer = undefined;
  };

  const onGrant = (event: GestureResponderEvent) => {
    const current = gesture.current;
    current.y = event.nativeEvent.pageY;
    current.repeated = false;
    setMode('down');
    if (!REPEATS.has(button.action)) return;
    current.delay = setTimeout(() => {
      current.repeated = true;
      onAction(button.action);
      current.timer = setInterval(() => onAction(button.action), REPEAT_EVERY);
    }, REPEAT_DELAY);
  };
  const onMove = (event: GestureResponderEvent) => {
    const current = gesture.current;
    if (!button.up || current.repeated) return;
    const rise = current.y - event.nativeEvent.pageY;
    if (rise > SWIPE && current.mode !== 'up') {
      stopRepeating();
      setMode('up');
    } else if (rise < SWIPE / 2 && current.mode === 'up') {
      setMode('down');
    }
  };
  const onRelease = () => {
    const current = gesture.current;
    stopRepeating();
    if (current.mode === 'up' && button.up) onAction(button.up.action);
    else if (current.mode === 'down' && !current.repeated) onAction(button.action);
    setMode('idle');
  };
  const onTerminate = () => {
    stopRepeating();
    setMode('idle');
  };
  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === 'swipeUp' && button.up) onAction(button.up.action);
    else if (event.nativeEvent.actionName === 'activate') onAction(button.action);
  };

  return (
    <View
      style={[styles.key, { height: low ? LOW_KEY : look.height }, sheet ? styles.sheetKey : styles.barKey, press !== 'idle' && styles.pressed, lit && styles.lit]}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={onGrant}
      onResponderMove={onMove}
      onResponderRelease={onRelease}
      onResponderTerminate={onTerminate}
      accessible
      accessibilityRole="button"
      accessibilityLabel={spoken(button.action)}
      accessibilityState={lit === undefined ? undefined : { selected: lit }}
      accessibilityActions={button.up ? [{ name: 'activate' }, { name: 'swipeUp', label: spoken(button.up.action) }] : [{ name: 'activate' }]}
      onAccessibilityAction={onAccessibilityAction}
    >
      {button.up ? (
        <Text style={[styles.upText, { fontSize: look.swipeText.size, opacity: press === 'up' ? 1 : look.swipeText.opacity }, press === 'up' && styles.upActive, lit && styles.litText]} numberOfLines={1} adjustsFontSizeToFit>
          {button.up.label}
        </Text>
      ) : null}
      {/* Eight keys share a phone's width: with larger text a word like PASTE is made smaller, not cut. */}
      <Text style={[styles.keyText, { fontSize: look.keyText }, press === 'up' && styles.faded, lit && styles.litText]} numberOfLines={1} adjustsFontSizeToFit>
        {button.label}
      </Text>
    </View>
  );
}

/** At the end of a low window's one row: shows the other one. Lit while a modifier waits there. */
function OtherKeys({ lit, onPress }: { lit: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.key, styles.barKey, styles.lowKey, pressed && styles.pressed, lit && styles.lit]} accessibilityRole="button" accessibilityLabel="Other keys" accessibilityState={{ selected: lit }}>
      <Ionicons name="swap-vertical-outline" size={18} color={lit ? colors.background : colors.text} />
    </Pressable>
  );
}

// How many key bars each session has up in a low window: what only informs over its terminal steps aside.
const useLowBars = create<Record<string, number>>(() => ({}));

/** Whether the keys of this session take the room of a low window. */
export const useKeysInLowWindow = (sessionId: string): boolean => useLowBars((bars) => !!bars[sessionId]);

function useCountedWhileLow(sessionId: string, low: boolean): void {
  useEffect(() => {
    if (!low) return undefined;
    const count = (by: number) => useLowBars.setState((bars) => ({ [sessionId]: (bars[sessionId] ?? 0) + by }));
    count(1);
    return () => count(-1);
  }, [sessionId, low]);
}

/**
 * The keys a phone keyboard lacks, in rows of keys all the same size, as
 * src/terminal/terminal-buttons.yml lays them out. CTRL, ALT, FN and ⌘ stay
 * lit until the next key of the bar, or the next character typed in the
 * field (`held` is shared with the composer for that). Paste, Copy and Select
 * All happen in the terminal; ⋯ opens the More keys sheet. In a low window (a
 * phone on its side) the rows take turns, so that the terminal keeps some room.
 */
export function TerminalKeys({ sessionId, send, held, onHeldChange }: { sessionId: string; send: (data: string) => void; held: Modifiers; onHeldChange: (held: Modifiers) => void }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const height = useWindowHeight();
  const low = isLowWindow(height) && !ON_COMPUTER;
  useCountedWhileLow(sessionId, low);
  const [turn, setTurn] = useState(0);

  const run = (command: Command) => {
    if (command === 'more') setMoreOpen(true);
    else if (command === 'paste') {
      Clipboard.getStringAsync()
        .then((text) => {
          if (text) sendTerminalCommand(sessionId, { type: 'paste', text });
        })
        .catch(() => {});
    } else sendTerminalCommand(sessionId, { type: command });
  };

  const act = (action: string) => {
    const parsed = parseAction(action);
    if (!parsed) return;
    if (parsed.kind === 'modifier') onHeldChange({ ...held, [parsed.modifier]: !held[parsed.modifier] });
    else if (parsed.kind === 'command') run(parsed.command);
    else {
      send(encode(parsed, held, fn));
      if (holdsAny(held)) onHeldChange({});
    }
  };

  const litFor = (button: BarButton) => {
    const parsed = parseAction(button.action);
    return parsed?.kind === 'modifier' ? !!held[parsed.modifier] : undefined;
  };

  const shown = low ? rows.slice(turn, turn + 1) : rows;
  const litElsewhere = rows.some((row) => !shown.includes(row) && row.some(litFor));

  return (
    <View style={[styles.bar, low && styles.lowBar]}>
      {shown.map((row, r) => (
        <View key={r} style={styles.row}>
          {row.map((button, k) => (
            <BarKey key={k} button={button} lit={litFor(button)} low={low} onAction={act} />
          ))}
          {low ? <OtherKeys lit={litElsewhere} onPress={() => setTurn((turn + 1) % rows.length)} /> : null}
        </View>
      ))}
      <Sheet visible={moreOpen} title="More keys" onClose={() => setMoreOpen(false)}>
        <View style={styles.grid}>
          {more.map((button, k) => (
            <View key={k} style={styles.cell}>
              <BarKey
                button={button}
                sheet
                onAction={(action) => {
                  setMoreOpen(false);
                  act(action);
                }}
              />
            </View>
          ))}
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { gap: 4, paddingHorizontal: spacing.sm, paddingVertical: 6 },
  lowBar: { paddingVertical: 4 },
  lowKey: { height: LOW_KEY },
  row: { flexDirection: 'row', gap: 4 },
  key: { minWidth: 0, borderRadius: 6, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  barKey: { flex: 1 },
  pressed: { backgroundColor: colors.border },
  lit: { backgroundColor: colors.accent },
  keyText: { color: colors.text, fontFamily: mono, textAlign: 'center' },
  upText: { color: colors.text, fontFamily: mono, textAlign: 'center', marginBottom: 1 },
  upActive: { color: colors.accent },
  litText: { color: colors.background, fontWeight: '700' },
  faded: { opacity: 0.4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  cell: { width: '25%', padding: 4 },
  // No `flex` here, not even one set back (see segmentCompact in SessionHeader.tsx): over the bar's, the key had no height on a phone.
  sheetKey: { height: 52, backgroundColor: colors.surface },
});
