// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions about the screen among the others, and the row that lets a phone in.
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { createRoot } from 'test-renderer';

import { ConfirmationList } from '@/components/confirmations/ConfirmationList';
import { ScreenYesRow } from '@/components/settings/ScreenYesRow';
import { queryClient } from '@/remote/query';

const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<unknown>>();
const mockLetIn = jest.fn<(key: string, showCode: (code: string) => void) => Promise<void>>();
const mockAnswer = jest.fn<(id: string, yes: boolean) => Promise<unknown>>();
let mockOffered = true;
let mockState = 'ready';
let mockKey: string | null = 'a2V5';
let mockDesktop: { name: string; desktopKey: string } | null = null;
jest.mock('@/store/connection', () => ({
  useCapability: () => mockOffered,
  useConnection: (pick: (state: unknown) => unknown) => pick({ desktop: mockDesktop }),
  request: (method: string, params?: unknown[]) => mockRequest(method, params),
}));
jest.mock('@/screen-yes/let-in', () => ({ letPhoneIn: (key: string, showCode: (code: string) => void) => mockLetIn(key, showCode) }));
jest.mock('@/screen-yes/sign', () => ({ answerScreenQuestion: (id: string, yes: boolean) => mockAnswer(id, yes) }));
jest.mock('@/components/settings/found', () => ({ SettingRow: 'View' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0, top: 0, left: 0, right: 0 }) }));
jest.mock('../../../modules/axiboard-signing', () => ({ signingState: () => mockState, signingKey: async () => mockKey }));

const question = { id: 'q1', sessionId: 's1', from: '"Work"', tool: 'look_at_screen', title: 'Look at “Safari”', details: [], askedAt: 0, expiresAt: 0, where: 'signed' };
const LET_IN = 'Let this phone say yes…';
const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
const drawn: ReturnType<typeof createRoot>[] = [];
const turn = (ms = 0) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function draw(node: React.ReactNode) {
  const renderer = createRoot();
  drawn.push(renderer);
  await act(async () => renderer.render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>));
  await turn();
  const texts = () => renderer.container.queryAll((found) => found.type === 'Text').map((found) => found.children.filter((child) => typeof child === 'string').join(''));
  const press = async (label: string) => {
    const host = renderer.container.queryAll((found) => !!found.props.onClick && found.queryAll((inner) => inner.children.includes(label)).length > 0).at(-1);
    await act(async () => host?.props.onClick({ stopPropagation() {} }));
    await turn();
  };
  return { texts, press };
}

beforeEach(() => {
  jest.clearAllMocks();
  queryClient.clear();
  mockOffered = true;
  mockState = 'ready';
  mockKey = 'a2V5';
  mockDesktop = { name: 'Desk', desktopKey: 'mac' };
  mockAnswer.mockResolvedValue({ ok: true });
  mockRequest.mockImplementation(async (method) => (method === 'get-screen-questions' ? { can: 'sign', questions: [question] } : []));
});

afterEach(async () => {
  await act(async () => {
    for (const renderer of drawn.splice(0)) renderer.unmount();
  });
  queryClient.clear();
});

describe('a question about the screen of the Mac', () => {
  it('is among the others, says what Allow asks for, and is answered with a signature', async () => {
    const { texts, press } = await draw(<ConfirmationList />);
    expect(texts()).toEqual(expect.arrayContaining(['Look at “Safari”', 'Allow asks for your fingerprint or your face.']));
    await turn(1050);
    await press('Allow');
    expect(mockAnswer).toHaveBeenCalledWith('q1', true);
    expect(mockRequest).not.toHaveBeenCalledWith('answer-confirmation', expect.anything());
  });

  it('says nothing when the user cancelled, and that it closed when it did', async () => {
    const { press } = await draw(<ConfirmationList />);
    mockAnswer.mockResolvedValue(null);
    await press("Don't allow");
    expect(alert).not.toHaveBeenCalled();
    mockAnswer.mockResolvedValue({ ok: false });
    await press("Don't allow");
    expect(alert).toHaveBeenCalledWith('No longer open', expect.any(String));
  });

  it('is not asked for by a phone that cannot sign, nor of a computer from before it', async () => {
    mockState = 'none';
    expect((await draw(<ConfirmationList />)).texts()).toEqual(['No question waits for your answer.']);
    queryClient.clear();
    mockState = 'ready';
    mockOffered = false;
    await draw(<ConfirmationList />);
    expect(mockRequest).not.toHaveBeenCalledWith('get-screen-questions', undefined);
  });
});

describe('the row that lets a phone in', () => {
  const ASK = { can: 'ask', questions: [] };

  it('shows the code while the Mac asks, then that the phone may', async () => {
    let may = false;
    mockRequest.mockImplementation(async () => (may ? { can: 'sign', questions: [] } : ASK));
    let end = () => {};
    mockLetIn.mockImplementation((_key, showCode) => {
      showCode('HA4W 9LH3 YYUU YEMZ');
      return new Promise((resolve) => {
        end = () => {
          may = true;
          resolve();
        };
      });
    });
    const { texts, press } = await draw(<ScreenYesRow />);
    await press(LET_IN);
    expect(mockLetIn).toHaveBeenCalledWith('mac', expect.any(Function));
    expect(texts()).toContain('HA4W 9LH3 YYUU YEMZ');
    expect(texts()).not.toContain(LET_IN);
    await act(async () => end());
    await turn();
    expect(texts().join('\n')).toContain('This phone may say yes.');
    expect(texts()).not.toContain('HA4W 9LH3 YYUU YEMZ');
  });

  it('says why the phone was not let in, and can be tried again', async () => {
    mockRequest.mockResolvedValue(ASK);
    mockLetIn.mockRejectedValue(new Error('It was cancelled on the Mac, so nothing changed.'));
    const { texts, press } = await draw(<ScreenYesRow />);
    await press(LET_IN);
    expect(alert).toHaveBeenCalledWith('This phone was not let in', 'It was cancelled on the Mac, so nothing changed.');
    expect(texts()).toContain(LET_IN);
  });

  it('offers it again once the key of the phone is gone', async () => {
    mockKey = null;
    expect((await draw(<ScreenYesRow />)).texts()).toContain(LET_IN);
  });

  it('asks for a fingerprint or a face first, where none is set', async () => {
    mockState = 'not-set';
    mockRequest.mockResolvedValue(ASK);
    const { texts } = await draw(<ScreenYesRow />);
    expect(texts().join('\n')).toContain('Set a fingerprint or a face');
    expect(texts()).not.toContain(LET_IN);
  });

  it('is not there where no phone may, or with no computer', async () => {
    mockRequest.mockResolvedValue({ can: 'nothing', questions: [] });
    expect((await draw(<ScreenYesRow />)).texts()).toEqual([]);
    mockDesktop = null;
    expect((await draw(<ScreenYesRow />)).texts()).toEqual([]);
  });
});
