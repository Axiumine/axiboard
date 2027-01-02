// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// OpenTUI's test renderer around a piece of the interface: draw it, press keys, click, read what is on screen.
import { MouseButtons, type TestRendererSetup } from '@opentui/core/testing';
import { testRender } from '@opentui/react/test-utils';
import { act, type ReactNode } from 'react';
import { yesClock } from '../../src/ui/prepared';
import { pressKey } from './keys';

// The time a yes goes by (ui/prepared.tsx): here it passes only when a test says so, so nothing waits for it.
let time = 0;
yesClock.now = () => time;

/** Lets `ms` go by for the keys of a yes. */
export const pass = (ms: number): void => {
  time += ms;
};

/** How far apart a person presses two keys of `press`: long enough for a yes to be taken (ui/prepared.tsx). */
export const APART_MS = 3100;

export interface ScreenOptions {
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

export interface Screen {
  readonly setup: TestRendererSetup;
  /** Lets promises, effects and the layout run. */
  readonly settle: () => Promise<void>;
  /** What is on screen, after settling. */
  readonly frame: () => Promise<string>;
  /** One key after the other, by the names KeyBinding uses, as a person presses them: each by itself. */
  readonly press: (...keys: string[]) => Promise<void>;
  readonly type: (text: string) => Promise<void>;
  readonly paste: (text: string) => Promise<void>;
  /** A click on the first place where the text shows. */
  readonly click: (text: string) => Promise<void>;
  /** The same with the right button, which opens a row's menu. */
  readonly rightClick: (text: string) => Promise<void>;
  /** Runs what changes the interface from outside it, such as an event of the engine. */
  readonly run: (change: () => unknown) => Promise<void>;
  readonly resize: (width: number, height: number) => Promise<void>;
  readonly destroy: () => Promise<void>;
}

const ROUNDS = 4;

/** Where a text starts on screen. */
function find(frame: string, text: string): { x: number; y: number } {
  for (const [y, line] of frame.split('\n').entries()) {
    const at = line.indexOf(text);
    if (at >= 0) return { x: at, y };
  }
  throw new Error(`Not on screen: ${text}\n${frame}`);
}

function actions(setup: TestRendererSetup): Screen {
  const settle = async (): Promise<void> => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await act(async () => {
        await new Promise((resolve) => setImmediate(resolve));
      });
      await act(() => setup.renderOnce());
    }
  };
  const run = async (change: () => unknown): Promise<void> => {
    await act(async () => {
      await change();
    });
    await settle();
  };
  const frame = async (): Promise<string> => {
    await settle();
    return setup.captureCharFrame();
  };
  return {
    setup,
    settle,
    frame,
    run,
    press: async (...keys) => {
      for (const key of keys) {
        pass(APART_MS);
        await run(() => pressKey(setup.mockInput, key));
      }
    },
    type: (text) => run(() => setup.mockInput.typeText(text)),
    paste: (text) => run(() => setup.mockInput.pasteBracketedText(text)),
    click: async (text) => {
      const { x, y } = find(await frame(), text);
      await run(() => setup.mockMouse.click(x, y));
    },
    rightClick: async (text) => {
      const { x, y } = find(await frame(), text);
      await run(() => setup.mockMouse.click(x, y, MouseButtons.RIGHT));
    },
    resize: (width, height) => run(() => setup.resize(width, height)),
    destroy: () =>
      act(() => {
        setup.renderer.destroy();
        return Promise.resolve();
      }),
  };
}

export async function draw(node: ReactNode, { width = 100, height = 30 }: ScreenOptions = {}): Promise<Screen> {
  // As the program starts it: ctrl+c is a key, not the end.
  const setup = await testRender(node, { width, height, kittyKeyboard: true, exitOnCtrlC: false, autoFocus: false });
  const screen = actions(setup);
  await screen.settle();
  return screen;
}
