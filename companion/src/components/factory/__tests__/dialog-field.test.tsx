// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { ScrollView } from 'react-native';
import { describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { FactoryEnableSheet } from '../FactoryEnableSheet';
import { FactoryWordsSheet } from '../FactoryWordsSheet';

let mockRoom = { keyboard: 0, room: 600, tight: false };
jest.mock('@/layout/useModalKeyboard', () => ({
  useDialogRoom: () => mockRoom,
  useModalKeyboard: () => mockRoom.keyboard,
}));

jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
// The host view of the field: the same object for as long as React keeps the field mounted, a new one when it mounts it again.
const field = (renderer: ReturnType<typeof createRoot>) => renderer.container.queryAll((node) => node.type === 'TextInput')[0]?.unstable_fiber?.stateNode;

async function packsWithoutMountingTheFieldAgain(sheet: () => React.ReactElement) {
  mockRoom = { keyboard: 0, room: 600, tight: false };
  const renderer = createRoot();
  await act(async () => { renderer.render(sheet()); });
  const before = field(renderer);
  expect(before).toBeDefined();
  mockRoom = { keyboard: 300, room: 100, tight: true };
  await act(async () => { renderer.render(sheet()); });
  expect(field(renderer) === before).toBe(true);
  mockRoom = { keyboard: 0, room: 600, tight: false };
  await act(async () => { renderer.render(sheet()); });
  expect(field(renderer) === before).toBe(true);
}

describe('the dialogs of the Factory tab with a field', () => {
  it('keep the box of words when the dialog packs itself for the keyboard and when it unpacks', async () => {
    await packsWithoutMountingTheFieldAgain(() => (
      <FactoryWordsSheet title="Answer" confirm="Send" text="" onText={() => {}} error={null} busy={false} onSend={() => {}} onClose={() => {}} />
    ));
  });

  it('keep the typed name when the dialog packs itself for the keyboard and when it unpacks', async () => {
    await packsWithoutMountingTheFieldAgain(() => (
      <FactoryEnableSheet
        title="Work without protection" intro="Words" points={['One']} error={null} onClose={() => {}}
        typed={{ name: 'alpha', value: '', onChange: () => {} }}
        actions={[{ label: 'I agree', disabled: true, busy: false, onPress: () => {} }]}
      />
    ));
  });

  it('put the typed name and its button before the text they agree to when the keyboard leaves too little room, packed or not', async () => {
    mockRoom = { keyboard: 283, room: 424, tight: false };
    const renderer = createRoot();
    await act(async () => {
      renderer.render(
        <FactoryEnableSheet
          title="Work without protection" intro="The words they agree to" points={['One']} error={null} onClose={() => {}}
          typed={{ name: 'alpha', value: '', onChange: () => {} }}
          actions={[{ label: 'I agree', disabled: true, busy: false, onPress: () => {} }]}
        />,
      );
    });
    const texts = renderer.container.queryAll((node) => node.type === 'Text').map((node) => node.children.join(''));
    expect(texts.indexOf('I agree')).toBeGreaterThan(-1);
    expect(texts.indexOf('I agree')).toBeLessThan(texts.indexOf('The words they agree to'));
  });

  it('show the top of the dialog again when it packs itself, where the name and its button now are, not where they were scrolled to', async () => {
    mockRoom = { keyboard: 0, room: 600, tight: false };
    const renderer = createRoot();
    const sheet = () => (
      <FactoryEnableSheet
        title="Work without protection" intro="The words they agree to" points={['One']} error={null} onClose={() => {}}
        typed={{ name: 'alpha', value: '', onChange: () => {} }}
        actions={[{ label: 'I agree', disabled: true, busy: false, onPress: () => {} }]}
      />
    );
    await act(async () => { renderer.render(sheet()); });
    const scrollTo = ScrollView.prototype.scrollTo as unknown as jest.Mock;
    scrollTo.mockClear();
    mockRoom = { keyboard: 283, room: 181, tight: true };
    await act(async () => { renderer.render(sheet()); });
    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: false });
  });

  it('hold the top of a packed dialog against the scroll Android makes to the field in use, until the user scrolls it', async () => {
    mockRoom = { keyboard: 0, room: 600, tight: false };
    const renderer = createRoot();
    const sheet = () => (
      <FactoryEnableSheet
        title="Work without protection" intro="The words they agree to" points={['One']} error={null} onClose={() => {}}
        typed={{ name: 'alpha', value: '', onChange: () => {} }}
        actions={[{ label: 'I agree', disabled: true, busy: false, onPress: () => {} }]}
      />
    );
    await act(async () => { renderer.render(sheet()); });
    mockRoom = { keyboard: 283, room: 181, tight: true };
    await act(async () => { renderer.render(sheet()); });
    const scrollTo = ScrollView.prototype.scrollTo as unknown as jest.Mock;
    const body = () => renderer.container.queryAll((node) => node.type === 'RCTScrollView')[0]?.props;
    scrollTo.mockClear();
    body()?.onScroll({ nativeEvent: { contentOffset: { y: 121 } } });
    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: false });
    scrollTo.mockClear();
    body()?.onScroll({ nativeEvent: { contentOffset: { y: 0 } } });
    expect(scrollTo).not.toHaveBeenCalled();
    body()?.onScrollBeginDrag();
    body()?.onScroll({ nativeEvent: { contentOffset: { y: 40 } } });
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
