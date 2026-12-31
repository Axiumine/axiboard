// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { jest } from '@jest/globals';

import { request } from './desktop';

// The computer's own checks of what a device sends (src/main/remote-agents-*.ts), to hold against what a screen sent.

type Check = (value: unknown) => boolean;

function load(): Map<string, Check[]> {
  const checks = new Map<string, Check[]>();
  jest.isolateModules(() => {
    jest.doMock('../../../../src/main/remote-api', () => ({ allow: (method: string, own: Check[]) => checks.set(method, own) }));
    for (const part of ['ask', 'learn', 'package', 'knowledge', 'profiles', 'catalog']) jest.requireActual(`../../../../src/main/remote-agents-${part}`);
  });
  return checks;
}

let loaded: Map<string, Check[]> | null = null;

/** The calls of the methods of those files that the computer would refuse, and how many were held against them. */
export function againstComputer(): { refused: unknown[]; checked: string[] } {
  loaded ??= load();
  const refused: unknown[] = [];
  const checked: string[] = [];
  for (const [method, params = []] of request.mock.calls) {
    const own = loaded.get(method);
    if (!own) continue;
    checked.push(method);
    // A field or a parameter too many is refused, as one of the wrong shape.
    if (params.length > own.length || !own.every((check, at) => check(params[at]))) refused.push([method, params]);
  }
  return { refused, checked };
}
