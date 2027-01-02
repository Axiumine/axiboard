// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone at the end of the fields that are not the chat's: what is said goes in at the cursor, and nowhere else.
import { act, createRef, useState } from 'react';
import { Alert, StyleSheet, TextInput, type TextInputInstance } from 'react-native';
import { NavigationContext } from 'expo-router/react-navigation';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel, textsOf } from '@/activity/testing/press';
import { SwipePane } from '@/components/project/SwipeTabs';
import { cancelDictation, useDictation } from '@/dictation/dictation';
import { MicrophoneRefused, type MicrophoneListener } from '@/dictation/model';
import { fakeAppState } from '@/overview/testing/app-state';
import { VoiceInput, type VoiceInputProps } from '../VoiceInput';

let mockIsReady = true;
let mockIsKnown = true;
let mockOnComputer = false;
let mockSaid = 'the tests';
let mockAsk: () => Promise<void> = async () => {};
let mockMicrophone: MicrophoneListener | null = null;
const mockOpenSettings = jest.fn(async () => {});

jest.mock('@/shell/words', () => ({
  APP_NAME: 'Axiboard Mobile',
  get ON_COMPUTER() {
    return mockOnComputer;
  },
}));
jest.mock('@/dictation/queries', () => ({ useDictationReady: () => mockIsKnown && mockIsReady }));
jest.mock('@/store/connection', () => ({
  useCapability: () => mockIsKnown,
  useConnection: () => 'computer',
  request: async (method: string) => (method === 'finish-dictation' ? { text: mockSaid, isPartial: false } : { ok: true }),
}));
jest.mock('react-native-gesture-handler', () => ({}));
jest.mock('react-native-reanimated', () => ({ __esModule: true, default: {} }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
jest.mock('@/dictation/microphone', () => ({
  askForMicrophone: () => mockAsk(),
  openMicrophone: async (listener: MicrophoneListener) => {
    mockMicrophone = listener;
    return () => {
      mockMicrophone = null;
    };
  },
  openMicrophoneSettings: () => mockOpenSettings(),
}));

const mounted: ReturnType<typeof createRoot>[] = [];
const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
const inFocus = jest.spyOn(TextInput.State, 'currentlyFocusedInput');

/** A field that holds its text, as the screens do. */
function Held({ first = '', ...props }: VoiceInputProps & { first?: string }) {
  const [text, setText] = useState(first);
  return <VoiceInput value={text} onChangeText={setText} {...props} />;
}

async function show(element: React.ReactElement) {
  const renderer = createRoot();
  mounted.push(renderer);
  const render = (next: React.ReactElement) => act(async () => renderer.render(next));
  await render(element);
  const input = () => renderer.container.queryAll((node) => node.type === 'TextInput')[0]!;
  const press = async (label: string) => expect(await pressLabel(renderer, label)).toBe(true);
  const labelled = (label: string) => renderer.container.queryAll((node) => node.props.accessibilityLabel === label)[0]!;
  return {
    render,
    input,
    press,
    labelled,
    touch: (label: string) => act(async () => labelled(label).props.onResponderGrant({ persist: () => {}, nativeEvent: {} })),
    texts: () => textsOf(renderer),
    has: (label: string) => renderer.container.queryAll((node) => node.props.accessibilityLabel === label).length > 0,
    select: (start: number, end = start) => act(async () => input().props.onSelectionChange({ nativeEvent: { selection: { start, end } } })),
    say: async (said = 'the tests') => {
      mockSaid = said;
      await press('Dictate');
      await speak();
      await press('Finish dictating');
    },
  };
}

const speak = () => act(async () => mockMicrophone!.onSound(new Int16Array(16_000).fill(9000)));

beforeEach(() => {
  [mockIsReady, mockIsKnown, mockOnComputer] = [true, true, false];
  mockAsk = async () => {};
  inFocus.mockReturnValue(undefined);
  alert.mockClear();
  mockOpenSettings.mockClear();
  fakeAppState();
});
afterEach(async () => {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
    cancelDictation();
  });
});

describe('where the microphone is', () => {
  it('is at the end of a field that has its text beside it, when the computer writes what is said', async () => {
    const field = await show(<Held style={{ flex: 1, color: 'red' }} />);
    expect(field.has('Dictate')).toBe(true);
    expect(StyleSheet.flatten(field.input().props.style)).toMatchObject({ color: 'red', paddingRight: 36 });
    expect(StyleSheet.flatten(field.input().props.style)).not.toHaveProperty('flex');
  });

  it('is not there with no engine, with an older computer, or in a field that is shut', async () => {
    mockIsReady = false;
    const field = await show(<Held />);
    expect(field.has('Dictate')).toBe(false);
    expect(StyleSheet.flatten(field.input().props.style)).not.toHaveProperty('paddingRight');
    [mockIsReady, mockIsKnown] = [true, false];
    await field.render(<Held placeholder="again" />);
    expect(field.has('Dictate')).toBe(false);
    mockIsKnown = true;
    await field.render(<Held editable={false} />);
    expect(field.has('Dictate')).toBe(false);
  });

  it.each<VoiceInputProps>([{ secureTextEntry: true }, { keyboardType: 'number-pad' }, { voice: false }])('is never in %j', async (props) => {
    const ref = createRef<TextInputInstance>();
    const field = await show(<Held {...props} ref={ref} />);
    expect(field.has('Dictate')).toBe(false);
    expect(ref.current).not.toBeNull();
  });
});

describe('what is said', () => {
  it('goes in at the cursor, on one line', async () => {
    const field = await show(<Held first="Run again" />);
    await field.select(3);
    await field.say('the\n tests');
    expect(field.input().props.value).toBe('Run the tests again');
    await field.say('twice');
    expect(field.input().props.value).toBe('Run the tests twice again');
  });

  it('keeps its lines in a field of several, and goes at the end where nobody was', async () => {
    const field = await show(<Held first="Run" multiline />);
    await field.say('the\ntests');
    expect(field.input().props.value).toBe('Run the\ntests');
  });

  it('takes the place of what is selected, not of what was selected in another text', async () => {
    const onSelectionChange = jest.fn();
    const field = await show(<Held first="Old name" onSelectionChange={onSelectionChange} />);
    await field.select(0, 8);
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    await field.say('New name');
    expect(field.input().props.value).toBe('New name');
    await field.select(0, 8);
    await act(async () => field.input().props.onChangeText('A longer name'));
    await field.say('Not');
    expect(field.input().props.value).toBe('Not A longer name');
  });

  it('is cut where the field ends', async () => {
    const field = await show(<Held first="Run" maxLength={7} />);
    await field.say();
    expect(field.input().props.value).toBe('Run the');
  });

  it('goes in a field that holds its text by itself', async () => {
    const onChangeText = jest.fn();
    const field = await show(<VoiceInput defaultValue="Shop" onChangeText={onChangeText} />);
    await field.say('two');
    expect(field.input().props.value).toBe('Shop two');
    expect(onChangeText).toHaveBeenCalledWith('Shop two');
    expect((await show(<VoiceInput />)).input().props.value).toBe('');
  });

  it('shows how loud it is and for how long, and Cancel throws it away', async () => {
    const field = await show(<Held style={{ backgroundColor: 'transparent' }} />);
    await field.press('Dictate');
    await speak();
    expect(field.texts()).toEqual(expect.arrayContaining(['Listening', '0:01']));
    await field.touch('Cancel dictating');
    expect(StyleSheet.flatten(field.labelled('Cancel dictating').props.style)).toMatchObject({ opacity: 0.6 });
    await field.press('Cancel dictating');
    expect(mockMicrophone).toBeNull();
    expect(field.texts()).toEqual([]);
    expect(field.input().props.value).toBe('');
  });
});

describe('the focus once it is written', () => {
  const focused = async (props: VoiceInputProps) => {
    const ref = createRef<TextInputInstance>();
    const field = await show(<Held {...props} ref={ref} />);
    const focus = jest.spyOn(ref.current!, 'focus').mockImplementation(() => {});
    // The stand-ins of two fields share theirs.
    focus.mockClear();
    await field.say();
    return focus.mock.calls.length > 0;
  };

  it('goes to a field that saves as it is left, and raises no keyboard for the others', async () => {
    expect(await focused({})).toBe(false);
    expect(await focused({ onBlur: () => {} })).toBe(true);
    expect(await focused({ onEndEditing: () => {} })).toBe(true);
  });

  it('goes back to the field on a computer, unless the user is in another one', async () => {
    mockOnComputer = true;
    expect(await focused({})).toBe(true);
    inFocus.mockReturnValue({} as never);
    expect(await focused({})).toBe(false);
  });
});

describe('the microphone closes', () => {
  it('as the part of the screen that has the field is hidden, and what was said is in it', async () => {
    const pane = (isShown: boolean) => (
      <SwipePane isShown={isShown}>
        <Held />
      </SwipePane>
    );
    const field = await show(pane(true));
    await field.press('Dictate');
    await speak();
    await field.render(pane(false));
    expect(mockMicrophone).toBeNull();
    expect(field.input().props.value).toBe('the tests');
  });

  it('as another screen comes over it', async () => {
    let isFocused = true;
    const listeners = new Map<string, () => void>();
    const navigation = {
      isFocused: () => isFocused,
      addListener: (event: string, listener: () => void) => {
        listeners.set(event, listener);
        return () => listeners.delete(event);
      },
    };
    const field = await show(
      <NavigationContext.Provider value={navigation as never}>
        <Held />
      </NavigationContext.Provider>,
    );
    await field.press('Dictate');
    await speak();
    isFocused = false;
    await act(async () => listeners.get('blur')!());
    expect(mockMicrophone).toBeNull();
    expect(field.input().props.value).toBe('the tests');
    await field.render(<></>);
    expect(listeners.size).toBe(0);
  });

  it('with the field that goes, and nothing is written', async () => {
    const field = await show(<Held />);
    await field.press('Dictate');
    await speak();
    await field.render(<></>);
    expect(mockMicrophone).toBeNull();
    expect(useDictation.getState().phase).toBe('idle');
  });
});

describe('what goes wrong', () => {
  it('is said once, with the way to the settings when the system refuses the microphone', async () => {
    mockAsk = async () => {
      throw new MicrophoneRefused();
    };
    const field = await show(<Held />);
    await field.press('Dictate');
    expect(alert).toHaveBeenCalledTimes(1);
    const [, text, buttons] = alert.mock.calls[0]!;
    expect(text).toMatch(/may not use the microphone/);
    buttons![1]!.onPress!();
    mockOpenSettings.mockRejectedValueOnce(new Error('no settings'));
    buttons![1]!.onPress!();
    await act(async () => {});
    expect(mockOpenSettings).toHaveBeenCalledTimes(2);
    expect(useDictation.getState().problem).toBeNull();
  });

  it('is said when nothing was heard, also once the computer is gone', async () => {
    const field = await show(<Held />);
    await field.press('Dictate');
    await speak();
    mockIsKnown = false;
    await field.render(<Held placeholder="offline" />);
    expect(field.has('Finish dictating')).toBe(true);
    mockSaid = ' ';
    await field.press('Finish dictating');
    expect(alert.mock.calls[0]!.slice(1)).toEqual(['No words were heard.', undefined]);
    expect(field.has('Dictate')).toBe(false);
  });
});
