// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, createElement } from 'react';
import { jest } from '@jest/globals';
import { Alert, Pressable, Text, View, type AlertButton, type AlertOptions } from 'react-native';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import type { SheetOption } from '@/components/Sheet';
import { desktop, settle, type show } from './desktop';

// What the tests of the agents' knowledge, actions and starts share: a sheet that draws its options, taps that must find
// their target, fields, and the computer's questions.

type Screen = Awaited<ReturnType<typeof show>>;

/** `jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet)`. */
export const sheet = {
  Sheet: ({ visible, title, options, onClose, children }: { visible: boolean; title?: string; options?: SheetOption[]; onClose: () => void; children?: React.ReactNode }) =>
    visible
      ? createElement(
          View,
          null,
          createElement(Text, null, `sheet: ${title ?? ''}`),
          children,
          options?.map((option, index) =>
            createElement(
              Pressable,
              {
                key: index,
                disabled: option.disabled,
                onPress: () => {
                  if (!option.stay) onClose();
                  option.onPress();
                },
              },
              createElement(Text, null, option.label),
              option.hint ? createElement(Text, null, `hint: ${option.hint}`) : null,
            ),
          ),
          createElement(Pressable, { accessibilityLabel: 'Close sheet', onPress: onClose }),
        )
      : null,
};

export const shows = (screen: Screen, text: string): boolean => textsOf(screen).includes(text);

/** Taps the text or the accessibility label; false when it cannot be pressed. */
export async function press(screen: Screen, label: string): Promise<boolean> {
  const done = (await pressText(screen, label)) || (await pressLabel(screen, label));
  await settle();
  return done;
}

/** Taps what must be there. */
export async function tap(screen: Screen, label: string): Promise<void> {
  if (!(await press(screen, label))) throw new Error(`Cannot press "${label}". On screen: ${textsOf(screen).join(' | ')}`);
}

const isField = (name: string) => (node: { type: string; props: Record<string, unknown> }) => node.type === 'TextInput' && (node.props.accessibilityLabel === name || node.props.placeholder === name);

export const fieldsNamed = (screen: Screen, name: string) => screen.container.queryAll(isField(name));

export const valueOf = (screen: Screen, name: string): unknown => fieldsNamed(screen, name)[0]?.props.value;

export async function type(screen: Screen, name: string, text: string): Promise<void> {
  const [field] = fieldsNamed(screen, name);
  if (!field) throw new Error(`No field "${name}"`);
  await act(async () => (field.props.onChangeText as (value: string) => void)(text));
  await settle();
}

/** A prop of the view a screen reader calls `label`. */
export const labelled = (screen: Screen, label: string) => screen.container.queryAll((node) => node.props.accessibilityLabel === label);

/** The questions asked with Alert.alert, and the answers to them. */
export function alerts() {
  const asked: { title: string; message?: string; buttons: AlertButton[]; options?: AlertOptions }[] = [];
  jest.spyOn(Alert, 'alert').mockImplementation((title, message, buttons, options) => {
    asked.push({ title: String(title), message: message ?? undefined, buttons: buttons ?? [], options });
  });
  const last = () => asked[asked.length - 1];
  return {
    asked,
    titles: () => asked.map((one) => one.title),
    last,
    answer: async (button: string) => {
      const found = last()?.buttons.find((one) => one.text === button);
      if (!found) throw new Error(`No button "${button}" in ${JSON.stringify(last()?.title)}`);
      await act(async () => found.onPress?.());
      await settle();
    },
    dismiss: async () => {
      await act(async () => last().options!.onDismiss!());
      await settle();
    },
  };
}

/** An answer of the computer that arrives when the test says so. */
export function later<T = unknown>() {
  let give = (_value: T) => {};
  const promise = new Promise<T>((resolve) => (give = resolve));
  return {
    promise,
    give: async (value: T) => {
      await act(async () => give(value));
      await settle();
    },
  };
}

/** A newer computer: it can make agents, so what one brings to a start is shown before. */
export function newerDesktop(): void {
  for (const method of ['create-agent-profile', 'get-agent-profile', 'get-agent-actions']) desktop.methods.add(method);
  Object.assign(desktop.answers, {
    'get-agent-profile': (params: unknown[]) => ({ id: params[0], cli: params[0] === 'a2' ? 'codex' : 'claude', model: params[0] === 'a2' ? '' : 'opus', effort: '', permissions: { permissionMode: 'plan' }, claudeConfigDir: '/demo/claude-agent' }),
    'get-agent-actions': () => [],
    'get-claude-accounts': () => [],
  });
}

/** Turns the switch a screen reader calls `label`: its handler is on the component, not on the host view. */
export async function flip(screen: Screen, label: string, on: boolean): Promise<void> {
  type Fiber = { memoizedProps: { onValueChange?: (value: boolean) => void }; return: Fiber | null };
  let at = labelled(screen, label)[0]?.unstable_fiber as unknown as Fiber | null;
  while (at && !at.memoizedProps.onValueChange) at = at.return;
  if (!at) throw new Error(`No switch "${label}"`);
  await act(async () => at.memoizedProps.onValueChange!(on));
  await settle();
}
