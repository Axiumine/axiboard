// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { action, overview, project, session, settings } from '@/activity/testing/fixtures';
import { pressText, textsOf as texts } from '@/activity/testing/press';
import { ActivityOverviewView } from '../ActivityOverview';
import { ActivityReview } from '../ActivityReview';
import { ActivitySearchView } from '../ActivitySearch';
import { ActivitySessionsView } from '../ActivitySessions';
import { ActivitySettings } from '../ActivitySettings';

const mockOpenSession = jest.fn();
const mockReview = jest.fn<(projectId: string) => Promise<string>>();
const mockSave = jest.fn<(projectId: string, use: string, on: boolean) => Promise<unknown>>();
const mockNext = jest.fn();
const mockOnSignal = jest.fn();
let mockSettings: ReturnType<typeof settings> | undefined;
let mockSupported = true;
let mockPages: { actions: ReturnType<typeof action>[]; more: boolean; titles?: Record<string, string> }[] | undefined;
const mockTimelineCalls: unknown[][] = [];
const mockSearchCalls: unknown[][] = [];

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => mockOpenSession }));
jest.mock('@/activity/queries', () => ({
  useActivitySupported: () => mockSupported,
  useMemoryUpdates: () => false,
  useActivitySettings: () => ({ data: mockSettings, error: null }),
  reviewActivity: (projectId: string) => mockReview(projectId),
  saveActivitySetting: (projectId: string, use: string, on: boolean) => mockSave(projectId, use, on),
  useTimeline: (...args: unknown[]) => {
    mockTimelineCalls.push(args);
    return mockPaged();
  },
  useActionSearch: (...args: unknown[]) => {
    mockSearchCalls.push(args);
    return mockPaged();
  },
}));

function mockPaged() {
  const more = !!mockPages?.at(-1)?.more;
  return { data: mockPages ? { pages: mockPages } : undefined, isLoading: false, error: null, hasNextPage: more, isFetchingNextPage: false, fetchNextPage: mockNext };
}

const mounted: ReturnType<typeof createRoot>[] = [];
async function show(element: React.ReactElement) {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(element);
  });
  return renderer;
}

let alert: jest.SpiedFunction<typeof Alert.alert>;
beforeEach(() => {
  jest.clearAllMocks();
  mockTimelineCalls.length = 0;
  mockSearchCalls.length = 0;
  mockSupported = true;
  mockSettings = settings();
  mockPages = undefined;
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(async () => {
  alert.mockRestore();
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
});

/** The button of the alert the app opened, by its text. */
const alertButton = (text: string) => (alert.mock.calls.at(-1)?.[2] ?? []).find((button) => button.text === text);

describe('Review the sessions', () => {
  it("lists the signals in the desktop's words and the reviews with their todos", async () => {
    const all = texts(await show(<ActivityReview onSignal={mockOnSignal} project={project()} overview={overview()} />));
    expect(all).toEqual(expect.arrayContaining(['npm test', 'run 6 times in 2 sessions: a script or a tool could do it', 'Reviews of the harness']));
    expect(all.join('\n')).toMatch(/20 sessions read · 1 todo proposed\n○ Add a test script/);
  });

  it('adds the signals of large outputs, from a computer that sends them', async () => {
    const outputSignals = [{ kind: 'large-output' as const, subject: 'Read', count: 3, sessions: 1, errors: 0, actions: [] }];
    const all = texts(await show(<ActivityReview onSignal={mockOnSignal} project={project()} overview={overview({ outputSignals })} />));
    expect(all).toEqual(expect.arrayContaining(['npm test', 'Read', 'gave back a very long output 3 times in 1 session: ask for less, or cut it']));
  });

  it('says under a tool what failed and how much it gave back', async () => {
    const tools = [
      { tool: 'Bash', count: 4, errors: 1, outputChars: 1500 },
      { tool: 'Read', count: 2, errors: 0 },
    ];
    const all = texts(await show(<ActivityOverviewView onSignal={mockOnSignal} project={project()} overview={overview({ tools, commands: [] })} />));
    expect(all).toContain('1 error (25%) · 1.5 k chars of output');
  });

  it('hands over the signal that is tapped', async () => {
    await pressText(await show(<ActivityReview onSignal={mockOnSignal} project={project()} overview={overview()} />), 'npm test');
    expect(mockOnSignal).toHaveBeenCalledWith({ kind: 'repeated-command', subject: 'npm test' });
  });

  it('says that nothing stands out when there is no signal', async () => {
    expect(texts(await show(<ActivityReview onSignal={mockOnSignal} project={project()} overview={overview({ signals: [], reviews: [] })} />))).toContain('Nothing stands out yet.');
  });

  it('asks before it starts a session, and starts nothing when the user cancels', async () => {
    const renderer = await show(<ActivityReview onSignal={mockOnSignal} project={project()} overview={overview()} />);
    await pressText(renderer, 'Review the sessions');
    expect(alert).toHaveBeenCalledWith('Review the sessions?', expect.stringMatching(/starts a session/), expect.any(Array));
    expect(mockReview).not.toHaveBeenCalled();
    expect(alertButton('Cancel')?.onPress).toBeUndefined();
  });

  it('starts the review once confirmed and opens its session, as the app opens a session elsewhere', async () => {
    mockReview.mockResolvedValue('s42');
    const renderer = await show(<ActivityReview onSignal={mockOnSignal} project={project()} overview={overview()} />);
    await pressText(renderer, 'Review the sessions');
    await act(async () => {
      alertButton('Start the review')?.onPress?.();
    });
    expect(mockReview).toHaveBeenCalledWith('p1');
    expect(mockOpenSession).toHaveBeenCalledWith('s42');
  });

  it('says what the computer refused when the review does not start, and opens nothing', async () => {
    mockReview.mockRejectedValue(new Error('There is nothing to review yet.'));
    const renderer = await show(<ActivityReview onSignal={mockOnSignal} project={project()} overview={overview()} />);
    await pressText(renderer, 'Review the sessions');
    await act(async () => {
      alertButton('Start the review')?.onPress?.();
    });
    expect(alert).toHaveBeenLastCalledWith('The review did not start', 'There is nothing to review yet.');
    expect(mockOpenSession).not.toHaveBeenCalled();
  });

  it('opens the session of a review that is on the phone, and not one that is gone', async () => {
    const renderer = await show(<ActivityReview onSignal={mockOnSignal} project={project()} overview={overview()} />);
    const when = texts(renderer).find((text) => /^[A-Z][a-z]{2} \d+ Mar, \d\d:\d\d$/.test(text)) ?? '';
    expect(await pressText(renderer, when)).toBe(true);
    expect(mockOpenSession).toHaveBeenCalledWith('s9');
    const gone = await show(<ActivityReview onSignal={mockOnSignal} project={project({ sessions: [] })} overview={overview()} />);
    expect(await pressText(gone, when)).toBe(false);
  });
});

describe("the switches of a project's activity", () => {
  it('say nothing on a computer without the tab', async () => {
    mockSupported = false;
    expect(texts(await show(<ActivitySettings project={project()} />))).toEqual([]);
  });

  it('are those of the desktop, with their hints', async () => {
    const all = texts(await show(<ActivitySettings project={project()} />));
    expect(all).toEqual(expect.arrayContaining(['Activity', 'Index of the actions', 'Tokens and cost', 'Tool output size', 'Activity tab', 'Review of the harness']));
  });

  it('save a switch at once', async () => {
    mockSave.mockResolvedValue(settings({ cost: false }));
    const renderer = await show(<ActivitySettings project={project()} />);
    await pressText(renderer, 'Tokens and cost');
    expect(mockSave).toHaveBeenCalledWith('p1', 'cost', false);
    expect(alert).not.toHaveBeenCalled();
  });

  it('ask before the index is turned off, because it deletes what is kept, and save only when the user agrees', async () => {
    mockSave.mockResolvedValue(settings({ index: false }));
    const renderer = await show(<ActivitySettings project={project()} />);
    await pressText(renderer, 'Index of the actions');
    expect(alert).toHaveBeenCalledWith('Turn off the index?', expect.stringMatching(/deleted/), expect.any(Array));
    expect(mockSave).not.toHaveBeenCalled();
    await act(async () => {
      alertButton('Turn off and delete')?.onPress?.();
    });
    expect(mockSave).toHaveBeenCalledWith('p1', 'index', false);
  });

  it('turn the index on without asking, and shut the others while it is off', async () => {
    mockSettings = settings({ index: false });
    mockSave.mockResolvedValue(settings());
    const renderer = await show(<ActivitySettings project={project()} />);
    expect(await pressText(renderer, 'Tokens and cost')).toBe(false);
    await pressText(renderer, 'Index of the actions');
    expect(mockSave).toHaveBeenCalledWith('p1', 'index', true);
    expect(alert).not.toHaveBeenCalled();
  });

  it('show what the computer refused', async () => {
    mockSave.mockRejectedValue(new Error('This is not a setting of the activity.'));
    const renderer = await show(<ActivitySettings project={project()} />);
    await pressText(renderer, 'Tokens and cost');
    expect(texts(renderer)).toContain('This is not a setting of the activity.');
  });
});

describe('the sessions and their timeline', () => {
  const sessions = () => overview({ sessions: [session(), session({ sessionId: 's2', title: 'Write the docs', actions: 12, errors: 0, usage: [] })] });

  it('list the sessions with what each did and cost, and open one on a tap', async () => {
    const opened: (string | null)[] = [];
    const renderer = await show(<ActivitySessionsView project={project()} overview={sessions()} openId={null} onOpen={(id) => opened.push(id)} />);
    expect(texts(renderer)).toEqual(expect.arrayContaining(['Fix the importer', 'Write the docs', '$1.50']));
    expect(texts(renderer).some((text) => /Claude Code · 3 actions · 1 error$/.test(text))).toBe(true);
    await pressText(renderer, 'Write the docs');
    expect(opened).toEqual(['s2']);
  });

  it('say so when no session did anything', async () => {
    expect(texts(await show(<ActivitySessionsView project={project()} overview={overview({ sessions: [] })} openId={null} onOpen={() => {}} />))).toContain('No session did anything in this period.');
  });

  it('show a timeline from the first action, with how each ended and the subagent that did it', async () => {
    mockPages = [{ actions: [action({ id: 1 }), action({ id: 2, tool: 'Edit', target: 'src/a.ts', state: 'error', agent: 'reviewer', durationMs: 30 })], more: false }];
    const all = texts(await show(<ActivitySessionsView project={project()} overview={sessions()} openId="s1" onOpen={() => {}} />));
    expect(all).toEqual(expect.arrayContaining(['Fix the importer', 'Timeline', 'Bash', 'npm test', 'Edit', 'src/a.ts', '✓', '✗', 'subagent reviewer']));
    expect(mockTimelineCalls.at(-1)).toEqual(['p1', 's1', false, '']);
  });

  it('ask for only the errors when the switch is on, and say so when there are none', async () => {
    mockPages = [{ actions: [], more: false }];
    const renderer = await show(<ActivitySessionsView project={project()} overview={sessions()} openId="s1" onOpen={() => {}} />);
    expect(texts(renderer)).toContain('No action was read for this session.');
    await pressText(renderer, 'Only the errors');
    expect(mockTimelineCalls.at(-1)).toEqual(['p1', 's1', true, '']);
    expect(texts(renderer)).toContain('No action of this session failed.');
  });

  it('ask for the next page on "Show more", and offer it only while there is one', async () => {
    mockPages = [{ actions: [action({ id: 1 })], more: true }];
    const renderer = await show(<ActivitySessionsView project={project()} overview={sessions()} openId="s1" onOpen={() => {}} />);
    await pressText(renderer, 'Show more');
    expect(mockNext).toHaveBeenCalledTimes(1);
    mockPages = [{ actions: [action({ id: 1 })], more: false }];
    const last = await show(<ActivitySessionsView project={project()} overview={sessions()} openId="s1" onOpen={() => {}} />);
    expect(texts(last)).not.toContain('Show more');
  });

  it('open the conversation when the session is on the phone, and not otherwise, and go back to the list', async () => {
    mockPages = [{ actions: [], more: false }];
    const back = jest.fn();
    const renderer = await show(<ActivitySessionsView project={project()} overview={sessions()} openId="s1" onOpen={back} />);
    await pressText(renderer, 'Open the conversation');
    expect(mockOpenSession).toHaveBeenCalledWith('s1');
    await pressText(renderer, '‹ Sessions');
    expect(back).toHaveBeenCalledWith(null);
    const gone = await show(<ActivitySessionsView project={project()} overview={sessions()} openId="s2" onOpen={() => {}} />);
    expect(texts(gone)).not.toContain('Open the conversation');
  });

  it('say that a session is not in the period when the list does not have it', async () => {
    mockPages = [{ actions: [], more: false }];
    expect(texts(await show(<ActivitySessionsView project={project()} overview={sessions()} openId="s7" onOpen={() => {}} />))).toContain('This session is not in the period.');
  });
});

describe('the search in the actions', () => {
  it("lists the latest actions with the session of each, and opens that session's timeline on a tap", async () => {
    mockPages = [{ actions: [action({ id: 7, target: 'git push' })], more: true }];
    const opened: string[] = [];
    const renderer = await show(<ActivitySearchView signal={null} onSignal={mockOnSignal} project={project()} period="30" overview={overview()} onOpen={(id) => opened.push(id)} />);
    expect(texts(renderer).join('\n')).toMatch(/Fix the importer/);
    expect(mockSearchCalls.at(-1)).toEqual(['p1', { text: '', errorsOnly: false, agent: '', signal: null, period: '30', enabled: true }]);
    await pressText(renderer, 'git push');
    expect(opened).toEqual(['s1']);
    await pressText(renderer, 'Show more');
    expect(mockNext).toHaveBeenCalled();
  });

  it('asks for only the errors, and says when nothing matches', async () => {
    mockPages = [{ actions: [], more: false }];
    const renderer = await show(<ActivitySearchView signal={null} onSignal={mockOnSignal} project={project()} period="7" overview={undefined} onOpen={() => {}} />);
    expect(texts(renderer)).toContain('No action was read in this period.');
    await pressText(renderer, 'Only the errors');
    expect(mockSearchCalls.at(-1)).toEqual(['p1', { text: '', errorsOnly: true, agent: '', signal: null, period: '7', enabled: true }]);
    expect(texts(renderer)).toContain('No action matches.');
  });

  it('names a session the overview does not list by the title that came with the page', async () => {
    mockPages = [{ actions: [action({ sessionId: 'old' })], more: false, titles: { old: 'Older work' } }];
    const renderer = await show(<ActivitySearchView signal={null} onSignal={mockOnSignal} project={project()} period="all" overview={overview()} onOpen={() => {}} />);
    expect(texts(renderer).join('\n')).toMatch(/Older work/);
  });

  it('shows only the actions of a signal, named, until it is taken away', async () => {
    mockPages = [{ actions: [], more: false }];
    const signal = { kind: 'throwaway-script' as const, subject: 'python' };
    const renderer = await show(<ActivitySearchView signal={signal} onSignal={mockOnSignal} project={project()} period="7" overview={undefined} onOpen={() => {}} />);
    expect(mockSearchCalls.at(-1)?.[1]).toEqual(expect.objectContaining({ signal }));
    expect(texts(renderer)).toEqual(expect.arrayContaining(['Signal: Scripts in python, written in the command', 'No action matches.']));
    await pressText(renderer, 'Show every action');
    expect(mockOnSignal).toHaveBeenCalledWith(null);
  });

  it('asks for the words once the typing pauses, not at each key', async () => {
    jest.useFakeTimers();
    try {
      mockPages = [{ actions: [], more: false }];
      const renderer = await show(<ActivitySearchView signal={null} onSignal={mockOnSignal} project={project()} period="30" overview={overview()} onOpen={() => {}} />);
      const field = renderer.container.queryAll((node) => node.type === 'TextInput')[0];
      await act(async () => {
        field?.props.onChangeText('git');
      });
      expect(mockSearchCalls.at(-1)?.[1]).toEqual(expect.objectContaining({ text: '' }));
      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      expect(mockSearchCalls.at(-1)?.[1]).toEqual(expect.objectContaining({ text: 'git' }));
    } finally {
      jest.useRealTimers();
    }
  });
});
