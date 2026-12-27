// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals PROJECT_WINDOW and SESSION_WINDOW of app/shell/window-mode.ts (what project-window.js and session-window.js
// left on the page), for the tests that drive a page by them (testing/page-names/README.md): accessors over the page's
// window mode (a read gives it, an assignment sets it; a value the page already had is kept).
import { projectWindow, sessionWindow, setProjectWindowInfo, setSessionWindowInfo } from '../../../../src/renderer/app/shell/window-mode';
import { unchecked } from '../../../stand-in';

export function publishWindowMode(target: object = window): void {
  const prior = (name: string): unknown => {
    const found = Object.getOwnPropertyDescriptor(target, name);
    return found && 'value' in found ? Reflect.get(found, 'value') : undefined;
  };
  const project = prior('PROJECT_WINDOW');
  const session = prior('SESSION_WINDOW');
  if (project) setProjectWindowInfo(unchecked(project));
  if (session) setSessionWindowInfo(unchecked(session));
  Object.defineProperty(target, 'PROJECT_WINDOW', {
    get: () => projectWindow(),
    set: (value: Record<string, unknown> | null) => {
      setProjectWindowInfo(value);
    },
    configurable: true,
    enumerable: true,
  });
  Object.defineProperty(target, 'SESSION_WINDOW', {
    get: () => sessionWindow(),
    set: (value: { sessionId: string } | null) => {
      setSessionWindowInfo(value);
    },
    configurable: true,
    enumerable: true,
  });
}
