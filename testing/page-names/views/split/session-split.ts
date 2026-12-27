// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/split/session-split.ts (every name the classic session-split.js declared), for the tests
// that drive a page by them (testing/page-names/README.md): splitSession and splitSessionWithConfiguration are
// accessors over the table the module's calls go through, so a stub a test assigns reaches those calls.
import {
  LAUNCH_SPEC_ONE_OFF,
  SESSION_LAUNCH_SPECS_KEY,
  SESSION_LAUNCH_SPECS_MAX,
  cleanLaunchSpec,
  defaultSplitPlace,
  isLaunchSpecObject,
  launchSpecTarget,
  normalizeSplitKind,
  readLaunchSpecs,
  rekeyLaunchSpec,
  rememberLaunchSpec,
  sessionSplitCalls,
  splitFormOverrides,
  splitKindItems,
  splitMenuItems,
  splitSourceSession,
  splitSpecFor,
  splitTargetFor,
  writeLaunchSpecs,
} from '../../../../src/renderer/views/split/session-split';
import { defineOwnFunctions, pageWindow, publishValues } from '../../publish';
import type { Target } from '../../publish';

/** splitSession and splitSessionWithConfiguration as accessors over the table the module's calls go through. */
export function defineSessionSplitGlobals(target: Target): void {
  defineOwnFunctions(target, sessionSplitCalls);
}

export function installSessionSplit(target: Target = pageWindow()): void {
  publishValues(target, {
    SESSION_LAUNCH_SPECS_KEY,
    SESSION_LAUNCH_SPECS_MAX,
    LAUNCH_SPEC_ONE_OFF,
    isLaunchSpecObject,
    launchSpecTarget,
    readLaunchSpecs,
    writeLaunchSpecs,
    cleanLaunchSpec,
    rememberLaunchSpec,
    rekeyLaunchSpec,
    splitSpecFor,
    splitSourceSession,
    defaultSplitPlace,
    splitTargetFor,
    normalizeSplitKind,
    ...sessionSplitCalls,
    splitFormOverrides,
    splitKindItems,
    splitMenuItems,
  });
  // What a test assigns to splitSession or splitSessionWithConfiguration reaches the calls between them.
  defineSessionSplitGlobals(target);
}
