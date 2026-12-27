// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The entry of each tool window (commands, file-window, prompt-improver, stats, task-manager, web-window, annotations, listening, voice, screen-control): what each
// one installs, and in which order. The modules they install are stand-ins that log their call.
import { beforeEach, describe, expect, test, vi } from 'vitest';

const calls = vi.hoisted(() => [] as string[]);
const logged = (name: string) => () => {
  calls.push(name);
};

vi.mock('../state/bridge', () => ({ installBridge: logged('installBridge') }));
vi.mock('../ui/tool-window', () => ({ windowPinAtLoad: logged('windowPinAtLoad') }));
vi.mock('../app/install-page-vendors', () => ({ installPageVendors: logged('installPageVendors') }));
vi.mock('../views/viewer/install', () => ({ installViewer: logged('installViewer') }));
vi.mock('../views/viewer/file-window', () => ({ startFileWindow: logged('startFileWindow') }));
vi.mock('../views/commands/island', () => ({ installCommandsWindow: logged('installCommandsWindow') }));
vi.mock('../views/prompt-improver/island', () => ({ installPromptImproverWindow: logged('installPromptImproverWindow') }));
vi.mock('../views/stats/island', () => ({ installStatsWindow: logged('installStatsWindow') }));
vi.mock('../views/task-manager/island', () => ({ installTaskManagerWindow: logged('installTaskManagerWindow') }));
vi.mock('../views/screen/island', () => ({ installAnnotations: logged('installAnnotations') }));
vi.mock('../views/listening/island', () => ({ installListening: logged('installListening') }));
vi.mock('../views/voice/island', () => ({ installVoiceWindow: logged('installVoiceWindow') }));
vi.mock('../views/screen-control/island', () => ({ installControlFrame: logged('installControlFrame') }));
vi.mock('../views/web/island', () => ({ installWebWindow: logged('installWebWindow') }));

beforeEach(() => {
  calls.length = 0;
  vi.resetModules();
});

describe("the tool windows' entries", () => {
  test.each([
    ['commands', () => import('./commands'), ['installBridge', 'installCommandsWindow', 'windowPinAtLoad']],
    ['prompt-improver', () => import('./prompt-improver'), ['installBridge', 'installPromptImproverWindow']],
    ['stats', () => import('./stats'), ['installBridge', 'installStatsWindow', 'windowPinAtLoad']],
    ['task-manager', () => import('./task-manager'), ['installBridge', 'installTaskManagerWindow', 'windowPinAtLoad']],
    ['web-window', () => import('./web-window'), ['installBridge', 'installWebWindow', 'windowPinAtLoad']],
    ['annotations', () => import('./annotations'), ['installAnnotations']],
    ['listening', () => import('./listening'), ['installBridge', 'installListening']],
    ['voice', () => import('./voice'), ['installBridge', 'installVoiceWindow']],
    ['screen-control', () => import('./screen-control'), ['installBridge', 'installControlFrame']],
  ])('%s installs its window in order', async (_name, load, expected) => {
    await load();
    expect(calls).toEqual(expected);
  });

  describe('file-window', () => {
    const setReadyState = (state: DocumentReadyState) => {
      Object.defineProperty(document, 'readyState', { configurable: true, get: () => state });
    };

    test('opens the file at once when the page is parsed', async () => {
      setReadyState('complete');
      await import('./file-window');
      expect(calls).toEqual(['installBridge', 'installViewer', 'windowPinAtLoad', 'installPageVendors', 'startFileWindow']);
    });

    test('waits for DOMContentLoaded while the page is loading, and opens the file once', async () => {
      setReadyState('loading');
      await import('./file-window');
      expect(calls).toEqual(['installBridge', 'installViewer', 'windowPinAtLoad', 'installPageVendors']);
      document.dispatchEvent(new Event('DOMContentLoaded'));
      document.dispatchEvent(new Event('DOMContentLoaded'));
      expect(calls.at(-1)).toBe('startFileWindow');
      expect(calls.filter((c) => c === 'startFileWindow')).toHaveLength(1);
    });
  });
});
