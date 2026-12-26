// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the xterm stand-ins (testing/xterm/*.js): declarations only.

/** A page's global as a stand-in uses it, read by property: a class (Terminal) or a namespace of classes. */
export type PageGlobal = { [key: string | symbol]: unknown } | undefined;

/** An add-on's namespace on the page (window.FitAddon), which holds its class. */
export type PageNamespace = { [name: string]: PageGlobal } | undefined;

/** Reflect.construct as it is at run time: it takes any value, and throws a TypeError for one that is no constructor. */
export interface Constructing {
  construct(target: unknown, args: unknown[]): object;
}
