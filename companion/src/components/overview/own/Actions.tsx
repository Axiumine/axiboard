// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { spacing } from '@/theme';
import { useCapability } from '@/store/connection';
import type { Action, IconName } from '@axiboard/shared/overview/types';
import { ActionButton, BOX_PADDING, BUTTON_AREA, ButtonFace, isSecondPress } from '../bodies/parts';
import { TodoField } from '../bodies/TodoField';
import type { OwnProps } from './index';

// Quick actions: a button for each of the commands used most that the computer lets this device do. Where their words have
// no room they are icons. A todo is written here, in a field that takes the place of the buttons until it is added or left.

type Quick = { icon: Exclude<IconName, 'dot'>; text: string; label: string; action: Action | 'write-todo' };

function useQuickActions(): Quick[] {
  const canStart = useCapability('launch-session');
  const canPlan = useCapability('apply-plan-ops');
  const canCommit = useCapability('run-git-graph-action');
  const canAskForges = useCapability('get-project-forges');
  const canPull = useCapability('edit-pull-request');
  const canMerge = useCapability('edit-gitlab-merge-request');
  const canRun = useCapability('start-task');
  return [
    ...(canStart ? [{ icon: 'session' as const, text: 'New session', label: 'New session', action: { op: 'new-session' as const } }] : []),
    ...(canPlan ? [{ icon: 'todo' as const, text: 'Add todo', label: 'Add a todo', action: 'write-todo' as const }] : []),
    ...(canCommit ? [{ icon: 'commit' as const, text: 'Commit…', label: 'Commit', action: { op: 'commit' as const } }] : []),
    ...(canAskForges && (canPull || canMerge) ? [{ icon: 'pull' as const, text: 'Pull request…', label: 'Open a pull request', action: { op: 'new-pull-request' as const } }] : []),
    ...(canRun ? [{ icon: 'play' as const, text: 'Run task…', label: 'Run a task', action: { op: 'pick-task' as const } }] : []),
  ];
}

const GAP = spacing.sm;

/** How many lines boxes this wide take, one after the other. */
function linesOf(widths: readonly number[], width: number): number {
  let lines = 1;
  let used = 0;
  for (const own of widths) {
    if (used && used + GAP + own > width) {
      lines += 1;
      used = own;
    } else used += (used ? GAP : 0) + own;
  }
  return lines;
}

export function Actions({ room, width, scale, onAction }: OwnProps) {
  const [isWriting, setIsWriting] = useState(false);
  const quick = useQuickActions();
  if (isWriting) return <TodoField onAction={onAction} onLeave={() => setIsWriting(false)} />;
  const widths = quick.map(({ text }) => Math.max(BUTTON_AREA, scale.widthOf(text, 14) + 2 * BOX_PADDING + 2));
  const isShort = linesOf(widths, width) * BUTTON_AREA > room;
  return (
    <View style={styles.quick}>
      {quick.map(({ icon, text, label, action }) => {
        const face = { text, icon: isShort ? icon : undefined };
        if (action !== 'write-todo') return <ActionButton key={text} boxed {...face} label={label} action={action} onAction={onAction} />;
        return (
          <Pressable
            key={text}
            onPress={() => {
              if (!isSecondPress()) setIsWriting(true);
            }}
            style={({ pressed }) => [styles.area, pressed && styles.faded]}
            accessibilityRole="button"
            accessibilityLabel={label}
          >
            <ButtonFace boxed {...face} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  quick: { flexDirection: 'row', flexWrap: 'wrap', columnGap: GAP },
  area: { minWidth: BUTTON_AREA, height: BUTTON_AREA, alignItems: 'center', justifyContent: 'center' },
  faded: { opacity: 0.6 },
});
