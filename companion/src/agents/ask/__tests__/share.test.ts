// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { shareAsked, shareWords } from '@/agents/ask/share';
import { clearHandoffs, takeHandoff } from '@/agents/handoff';
import { getDraft, useDrafts } from '@/sessions/drafts';

// The windows of Axiboard Remote have a memory each: what one puts in a composer, or asks about, reaches the others.

type Heard = (event: { data: unknown }) => void;
const mockWindows: { heard: Heard | null; name: string }[] = [];

class Channel {
  heard: Heard | null = null;
  constructor(public name: string) {
    mockWindows.push(this);
  }
  addEventListener(_: string, heard: Heard) {
    this.heard = heard;
  }
  /** As a browser does: every other page of the same name, never the one that posts. */
  postMessage(data: unknown) {
    for (const other of mockWindows) if (other !== this && other.name === this.name) other.heard?.({ data: JSON.parse(JSON.stringify(data)) });
  }
}

beforeEach(() => {
  mockWindows.length = 0;
  clearHandoffs();
  useDrafts.setState({ bySession: {} });
});

describe('between the windows of Axiboard Remote', () => {
  const window = () => {
    Object.assign(globalThis, { BroadcastChannel: Channel });
    let share!: typeof import('@/agents/ask/share.web');
    jest.isolateModules(() => {
      share = jest.requireActual('../share.web');
    });
    return share;
  };

  it("puts an answer in the composer of the other window's session, after what is there", () => {
    const own = window();
    // The window that hears: its stores are its own.
    let drafts!: typeof import('@/sessions/drafts');
    jest.isolateModules(() => {
      jest.requireActual('../share.web');
      drafts = jest.requireActual('@/sessions/drafts');
    });
    drafts.setDraftText('s0', 'Mine');
    own.shareWords('s0', 'The answer.');
    expect(drafts.getDraft('s0').text).toBe('Mine\nThe answer.');
    expect(getDraft('s0').text).toBe('');
  });

  it('hands the text an Ask is about to the window that opens it', () => {
    const own = window();
    let handoff!: typeof import('@/agents/handoff');
    jest.isolateModules(() => {
      jest.requireActual('../share.web');
      handoff = jest.requireActual('@/agents/handoff');
    });
    own.shareAsked({ selection: 'line 3' });
    expect(handoff.takeHandoff('ask')).toEqual({ selection: 'line 3' });
    expect(takeHandoff('ask')).toBeUndefined();
  });
});

describe('on a phone', () => {
  it('passes nothing, as all it shows has one memory', () => {
    shareWords('s0', 'x');
    shareAsked({ selection: 'x' });
    expect(getDraft('s0').text).toBe('');
    expect(takeHandoff('ask')).toBeUndefined();
  });
});
