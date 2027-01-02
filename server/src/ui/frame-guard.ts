// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A frame that cannot be drawn leaves the screen as it was, while the keys are still obeyed: one would act on what nobody
// sees. OpenTUI says it only in a line of its log. Every picture is then taken off, as only a picture is known to do
// this, the person is told, and until a frame is drawn again no key and no paste acts.
import { CliRenderEvents, type CliRenderer } from '@opentui/core';
import { createStore, type Store } from './store';

/** What OpenTUI writes of a frame it could not draw. */
const FRAME_FAILED = 'Native frame render failed';

const SAID = 'The screen could not be drawn: pictures are off until Axiboard Server starts again.';

export interface FrameGuard {
  readonly picturesOff: Store<boolean>;
  /** The log as it is given, which also hears of a frame that failed. */
  readonly watch: (log: (text: string) => void) => (text: string) => void;
  /** Called once there is a screen, with how to tell the person. */
  readonly follow: (renderer: CliRenderer, say: (text: string) => void) => void;
}

/** Takes a key or a paste from everything behind. */
function swallow(event: { preventDefault: () => void; stopPropagation: () => void }): void {
  event.preventDefault();
  event.stopPropagation();
}

export function createFrameGuard(): FrameGuard {
  const picturesOff = createStore(false);
  let failed = (): void => undefined;
  return {
    picturesOff,
    watch: (log) => (text) => {
      log(text);
      if (text.includes(FRAME_FAILED)) failed();
    },
    follow: (renderer, say) => {
      let blind = false;
      const seen = (): void => {
        blind = false;
        renderer.keyInput.off('keypress', swallow);
        renderer.keyInput.off('paste', swallow);
      };
      failed = () => {
        if (blind) return;
        blind = true;
        // Before every other listener: the last one put first is heard first.
        renderer.keyInput.prependListener('keypress', swallow);
        renderer.keyInput.prependListener('paste', swallow);
        renderer.once(CliRenderEvents.FRAME, seen);
        // Not from inside the frame that failed.
        queueMicrotask(() => {
          picturesOff.set(() => true);
          say(SAID);
          renderer.requestRender();
        });
      };
    },
  };
}
