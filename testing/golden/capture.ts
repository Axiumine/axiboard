// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the capture tests of the legacy views share (r*/*.capture.test.ts and their drivers): the harness and the
// classic copies, loaded through require() and typed once here, and the registration of a test.
/// <reference types="node" />
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { unchecked } from '../stand-in';
import type { Golden } from './types';

const load = createRequire(__filename);

export const golden = unchecked<Golden>(load('./index.js'));

// R23a: a helper the pages no longer load is read from testing/classic.
export const { legacyOrClassic } = unchecked<{ legacyOrClassic(dir: string, ...parts: string[]): string }>(load('../classic/pages.js'));

// A capture test is registered at the top level of its module, where nothing can await it (a CommonJS module has no
// top-level await): its promise is kept, and waited for once every test has run.
const registered: Promise<void>[] = [];
after(() => Promise.all(registered));

export function captureTest(name: string, options: { skip: boolean | string }, run: () => Promise<void>): void {
  registered.push(test(name, options, run));
}
