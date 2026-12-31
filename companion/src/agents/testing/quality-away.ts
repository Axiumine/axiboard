// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the quality and away views share, over the made-up computer of desktop.tsx: a connection that can be
// lost, the questions of the dialogs, and taps. A test puts it in place of the connection with
//   jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/quality-away')>('@/agents/testing/quality-away').connection);

import { act } from 'react';
import { expect, jest } from '@jest/globals';
import { Alert, type AlertButton } from 'react-native';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { connection as base, desktop, settle, type show } from './desktop';

type Screen = Awaited<ReturnType<typeof show>>;

const online = () => desktop.state.status.state === 'online';
const can = (method: string) => online() && desktop.methods.has(method);

/** desktop.tsx's connection, with what these views read besides: a computer that is offline can do nothing. */
export const connection = {
  ...base,
  useCapability: can,
  hasCapability: (_status: unknown, method: string) => can(method),
  onComputerChange: () => () => {},
};

export const goOffline = (): void => {
  desktop.state.status = { state: 'offline' };
};
export const goOnline = (): void => {
  desktop.state.status = { state: 'online' };
};

/** An answer the test gives when it wants, as a computer that takes its time. */
export function later<T = unknown>() {
  let give!: (value: T) => void;
  let fail!: (error: Error) => void;
  const promise = new Promise<T>((resolve, reject) => {
    give = resolve;
    fail = reject;
  });
  const answer = async (value: T) => {
    await act(async () => give(value));
    await settle();
  };
  const refuse = async (why: string) => {
    await act(async () => fail(new Error(why)));
    await settle();
  };
  return { wait: () => promise, answer, refuse };
}

type Asked = { title: string; message?: string; buttons: AlertButton[] };
export const dialogs: Asked[] = [];

export function watchAlerts(): void {
  dialogs.length = 0;
  jest.spyOn(Alert, 'alert').mockImplementation((title, message, buttons) => void dialogs.push({ title: title ?? '', message: message ?? undefined, buttons: buttons ?? [] }));
}

/** Presses a button of the last dialog. */
export async function answerDialog(label: string): Promise<void> {
  const button = dialogs.at(-1)?.buttons.find((one) => one.text === label);
  expect(button).toBeDefined();
  await act(async () => button!.onPress?.());
  await settle();
}

/** Taps what says `label`, by its words or by its name; false when there is none or it is off. */
export async function tap(screen: Screen, label: string): Promise<boolean> {
  const done = (await pressLabel(screen, label)) || (await pressText(screen, label));
  await settle();
  return done;
}

export async function press(screen: Screen, label: string): Promise<void> {
  expect([label, await tap(screen, label)]).toEqual([label, true]);
}

type Fiber = { memoizedProps?: { onPress?: () => unknown; disabled?: boolean }; return: Fiber | null };

/** Two taps before anything is drawn again, as a finger that bounces. */
export async function tapTwice(screen: Screen, label: string): Promise<void> {
  const node = screen.container.queryAll((one) => one.props.accessibilityLabel === label || (one.type === 'Text' && one.children.join('') === label))[0];
  let fiber = (node?.unstable_fiber ?? null) as Fiber | null;
  while (fiber && typeof fiber.memoizedProps?.onPress !== 'function') fiber = fiber.return;
  expect([label, !!fiber && !fiber.memoizedProps?.disabled]).toEqual([label, true]);
  await act(async () => {
    void fiber!.memoizedProps!.onPress!();
    void fiber!.memoizedProps!.onPress!();
  });
  await settle();
}

/** Opens the list of a row and picks in it: the option that says `option` is the last one drawn, as the row may say it too. */
export async function choose(screen: Screen, row: string, option: string): Promise<void> {
  await press(screen, row);
  const said = screen.container.queryAll((node) => node.type === 'Text' && node.children.join('') === option);
  let fiber = (said.at(-1)?.unstable_fiber ?? null) as Fiber | null;
  while (fiber && typeof fiber.memoizedProps?.onPress !== 'function') fiber = fiber.return;
  expect([option, !!fiber]).toEqual([option, true]);
  await act(async () => void fiber!.memoizedProps!.onPress!());
  await settle();
}

const inputs = (screen: Screen, label: string) => screen.container.queryAll((node) => node.type === 'TextInput' && node.props.accessibilityLabel === label);

export const field = (screen: Screen, label: string) => inputs(screen, label)[0]!;
export const valueOf = (screen: Screen, label: string): unknown => field(screen, label)?.props.value;

export async function write(screen: Screen, label: string, text: string): Promise<void> {
  await act(async () => (field(screen, label).props.onChangeText as (value: string) => void)(text));
}

/** Leaving the field, as a tap elsewhere does. */
export async function leave(screen: Screen, label: string): Promise<void> {
  await act(async () => (field(screen, label).props.onBlur as (event: unknown) => void)({}));
  await settle();
}

export const words = (screen: Screen): string => textsOf(screen).join('\n');
