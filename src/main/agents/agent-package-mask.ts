// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is taken out of every text of an agent that leaves the computer: secrets and private keys, addresses of the
// tailnet, the folders of this computer, ids and email addresses. It knows the shapes these usually have; the user
// reads each file before it is saved. Pure: the folders are given.

import { maskSecrets } from './ask-prompt';

/** A folder of this computer and what is written in its place. */
export interface KnownFolder {
  path: string;
  as: string;
}

export interface Masked {
  text: string;
  /** What was taken out, each with how many times. */
  removed: { what: string; count: number }[];
}

interface Rule {
  what: string;
  find: RegExp;
  put: string;
}

const RULES: readonly Rule[] = [
  { what: 'Axiboard token', find: /\baxb_[\w-]{8,}/g, put: '***' },
  { what: 'tailnet address', find: /\b[a-z\d.-]{1,200}\.ts\.net\b/gi, put: '<tailnet address>' },
  { what: 'tailnet address', find: /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/g, put: '<tailnet address>' },
  { what: 'tailnet address', find: /\bfd7a:115c:a1e0:[\da-f:]{1,30}/gi, put: '<tailnet address>' },
  { what: 'home folder path', find: /(?:\/Users|\/home)\/[^/\\\s"'`<>:|*?()]+/g, put: '~' },
  { what: 'home folder path', find: /\b[a-z]:[\\/]Users[\\/][^/\\\s"'`<>:|*?()]+/gi, put: '~' },
  { what: 'email address', find: /[\w.+-]{1,64}@[a-z\d.-]{1,200}\.[a-z]{2,24}\b/gi, put: '<email>' },
  { what: 'id', find: /\b[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\b/gi, put: '<id>' },
];

/** The folders Axiboard knows, the deepest first, so that a project inside the home folder is named as a project. */
function maskFolders(text: string, folders: readonly KnownFolder[], count: (what: string, times: number) => void): string {
  let out = text;
  for (const folder of [...folders].sort((a, b) => b.path.length - a.path.length)) {
    // A root alone ('/', 'C:\') would take every path with it.
    if (folder.path.length < 4) continue;
    const parts = out.split(folder.path);
    count('folder path', parts.length - 1);
    out = parts.join(folder.as);
  }
  return out;
}

export function maskForPackage(text: string, folders: readonly KnownFolder[]): Masked {
  const counts = new Map<string, number>();
  const count = (what: string, times: number): void => {
    if (times > 0) counts.set(what, (counts.get(what) ?? 0) + times);
  };
  const secrets = maskSecrets(text);
  count('secret or private key', secrets.masked);
  let out = maskFolders(secrets.text, folders, count);
  for (const { what, find, put } of RULES) {
    count(what, [...out.matchAll(find)].length);
    out = out.replace(find, put);
  }
  return { text: out, removed: [...counts].map(([what, times]) => ({ what, count: times })) };
}
