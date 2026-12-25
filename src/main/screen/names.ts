// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The name of a program, which each system writes its own way: Google Chrome,
// google-chrome, org.gimp.GIMP.

/** The letters and digits of a name, in lower case. */
export const lettersOf = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** The letters of the last part of a name with dots, which is an id. */
export const lastPartOf = (name: string): string => lettersOf(name.slice(name.lastIndexOf('.') + 1));

/** What Windows calls the window of every app of its Store. */
const HOST = 'applicationframehost';

/** Whether the system does not say whose it is: a yes to such a name would be one to every other window without one. */
export const isNameless = ({ app, program }: { app: string; program?: string }): boolean => !program && ['', HOST].includes(lettersOf(app));

/** Whether a program is the one with this name. Never by a part of it: "Code" is not Xcode. */
export const isNamed = (program: string, name: string): boolean => [lettersOf(program), lastPartOf(program)].includes(lettersOf(name));
