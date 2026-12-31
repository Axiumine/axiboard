// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { HEIGHTS, useCardScale } from '@/overview/fit';
import { WIDGET_ICONS } from '@/overview/icons';
import { colors, spacing } from '@/theme';
import { moreText } from '@axiboard/shared/overview/content';
import type { Action, IconName, Tone } from '@axiboard/shared/overview/types';
import { CardText } from '../CardText';

// What the bodies of the widgets share: what is pressed to run an action, the figure of a row, the line of what is left out.
// The state of what is pressed is said with aria-*: react-native-web, which draws Axiboard Remote, drops accessibilityState.

/** The button an action comes from: its words, and the question to ask before it. */
export type ActionFrom = { label?: string | undefined; confirm?: string | undefined };

/** Runs an action of a widget. It never rejects: false when it was not done, and then the user was told why. */
export type RunAction = (action: Action, from: ActionFrom) => Promise<boolean>;

export const TONES: Readonly<Record<Tone, string>> = {
  neutral: colors.textDim,
  good: colors.running,
  warn: colors.attention,
  bad: colors.danger,
  busy: colors.accent,
  info: colors.unread,
};

/** The second tap of a double tap comes within this. */
const DOUBLE_TAP_MS = 350;
let lastPressAt = 0;

/**
 * The second tap of a double tap, wherever in the Overview it lands. When the first one took its row away, it lands on the
 * row that slid under the finger: it must not act on that one.
 */
export function isSecondPress(): boolean {
  const now = Date.now();
  const isSecond = now - lastPressAt < DOUBLE_TAP_MS;
  lastPressAt = now;
  return isSecond;
}

/** One run at a time: another press while it lasts does nothing. */
export function useRunning(): [isRunning: boolean, run: (job: () => Promise<unknown>) => void] {
  const [isRunning, setIsRunning] = useState(false);
  const running = useRef(false);
  const run = (job: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true;
    setIsRunning(true);
    void job().finally(() => {
      running.current = false;
      setIsRunning(false);
    });
  };
  return [isRunning, run];
}

type ActionAreaProps = {
  action: Action;
  from?: ActionFrom;
  /** Its name for a screen reader. */
  label: string;
  style?: StyleProp<ViewStyle>;
  /** Under the finger; none for a shape of its own colour. */
  pressedStyle?: StyleProp<ViewStyle>;
  /** Not now: what is there may have just come under the finger. */
  held?: boolean;
  /** What a long press does (explain.ts, `wholeText`). */
  longPress?: { onLongPress: () => void; accessibilityHint: string };
  onAction: RunAction;
  children?: ReactNode | ((isRunning: boolean) => ReactNode);
};

/** A part of a card that runs an action: paler while it runs, when it does nothing else. */
export function ActionArea({ action, from = {}, label, style, pressedStyle = styles.pressed, held = false, longPress, onAction, children }: ActionAreaProps) {
  const [isRunning, run] = useRunning();
  return (
    <Pressable
      onPress={() => {
        if (!isSecondPress() && !held) run(() => onAction(action, from));
      }}
      style={({ pressed }) => [style, pressed && !isRunning && pressedStyle, isRunning && styles.running]}
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-disabled={isRunning || held}
      aria-busy={isRunning}
      {...longPress}
    >
      {typeof children === 'function' ? children(isRunning) : children}
    </Pressable>
  );
}

type ActionButtonProps = Omit<ActionAreaProps, 'style' | 'pressedStyle' | 'children' | 'from' | 'label'> & {
  text: string;
  confirm?: string | undefined;
  /** Its name for a screen reader, when the text alone says too little. */
  label?: string;
  /** Drawn as a button, in the content; else as the text of a link. */
  boxed?: boolean;
  /** In place of the text, where there is no room for it. */
  icon?: Exclude<IconName, 'dot'> | undefined;
};

type ButtonFaceProps = Pick<ActionButtonProps, 'text' | 'icon' | 'boxed'> & { isRunning?: boolean };

/** What is seen of a button, in an area as high as a finger needs. */
export function ButtonFace({ text, icon, boxed = false, isRunning = false }: ButtonFaceProps) {
  const { button, font } = useCardScale();
  return (
    <View style={boxed ? [styles.box, { height: button }] : null}>
      {icon ? (
        <Ionicons name={WIDGET_ICONS[icon]} size={font(18)} color={colors.text} />
      ) : (
        <CardText style={[styles.buttonText, boxed && styles.boxText]} numberOfLines={1}>
          {text}
        </CardText>
      )}
      {isRunning ? <ActivityIndicator size="small" color={colors.accent} style={StyleSheet.absoluteFill} /> : null}
    </View>
  );
}

/** A button with a text, as high as a finger needs; a ring turns over it while it runs. */
export function ActionButton({ text, icon, confirm, label = text, boxed = false, ...area }: ActionButtonProps) {
  return (
    <ActionArea {...area} from={{ label: text, confirm }} label={label} style={boxed ? styles.boxedArea : styles.linkArea} pressedStyle={styles.faded}>
      {(isRunning) => <ButtonFace text={text} icon={icon} boxed={boxed} isRunning={isRunning} />}
    </ActionArea>
  );
}

/** The figure of a row, in the colour of its tone: a dot for what is at work, as in the lists of sessions. */
export function Mark({ icon, tone = 'neutral' }: { icon: IconName; tone?: Tone | undefined }) {
  return <View style={styles.mark}>{icon === 'dot' || (tone === 'busy' && icon === 'session') ? <View style={[styles.dot, { backgroundColor: TONES[tone] }]} /> : <Ionicons name={WIDGET_ICONS[icon]} size={18} color={TONES[tone]} />}</View>;
}

type MoreProps = {
  more: number;
  /** None when only this line has room. */
  shown: number;
  isLeast: boolean;
  /** The widget's. */
  title: string;
  opens: Action | null;
  onAction: RunAction;
};

/** “+3 more”, which opens the tab of the widget; only said by a widget that has no other place to show them. */
export function More({ more, shown, isLeast, title, opens, onAction }: MoreProps) {
  if (more <= 0) return null;
  const text = moreText({ more, shown, isLeast });
  if (!opens)
    return (
      <View style={styles.more}>
        <CardText style={styles.moreText}>{text}</CardText>
      </View>
    );
  return (
    <ActionArea action={opens} label={`${text}: open ${title}`} style={styles.more} onAction={onAction}>
      <CardText style={styles.moreText}>{text}</CardText>
    </ActionArea>
  );
}

/** How high what is pressed is around a button, and what the button has on each side of its words. */
export const BUTTON_AREA = 48;
export const BOX_PADDING = spacing.md;

const styles = StyleSheet.create({
  pressed: { backgroundColor: 'rgba(255,255,255,0.05)' },
  faded: { opacity: 0.6 },
  running: { opacity: 0.55 },
  linkArea: { minWidth: 48, height: BUTTON_AREA, paddingHorizontal: spacing.sm, alignItems: 'center', justifyContent: 'center' },
  boxedArea: { minWidth: 48, height: BUTTON_AREA, alignItems: 'center', justifyContent: 'center' },
  box: { paddingHorizontal: BOX_PADDING, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: 'rgba(255,255,255,0.05)' },
  buttonText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  boxText: { color: colors.text },
  mark: { width: 20, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5 },
  more: { height: HEIGHTS.more, justifyContent: 'center', borderRadius: 6 },
  moreText: { color: colors.textDim, fontSize: 13 },
});
