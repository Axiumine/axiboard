// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The part of jsdom's API the React test helpers (testing/**/*.tsx) and the golden harness (testing/golden) use: the
// package ships no types and @types/jsdom is not installed.
declare module 'jsdom' {
  export class VirtualConsole {
    on(event: 'jsdomError', listener: (error: Error) => void): this;
    on(event: string, listener: (...args: unknown[]) => void): this;
    forwardTo(console: Console): this;
  }
  export interface ConstructorOptions {
    url?: string;
    runScripts?: 'dangerously' | 'outside-only';
    pretendToBeVisual?: boolean;
    virtualConsole?: VirtualConsole;
  }
  export class JSDOM {
    constructor(html?: string, options?: ConstructorOptions);
    readonly window: Window & typeof globalThis & Record<string, unknown>;
    getInternalVMContext(): import('node:vm').Context;
  }
}
