// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is taken out of every text of an agent that leaves the computer: secrets and private keys, addresses of the
// tailnet, the folders of this computer, ids and email addresses. It knows the shapes these usually have; the user
// reads each file before it is saved. Pure: the folders are given.

import { maskSecrets } from './ask-prompt';
import { maskShapes } from './secret-shapes';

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
  { what: 'email address', find: /[\w.+-]{1,64}@[a-z\d.-]{1,200}\.[a-z]{2,24}\b/gi, put: '<email>' },
  { what: 'id', find: /\b[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\b/gi, put: '<id>' },
];

const WINDOWS_PATH = /^(?:[a-z]:[\\/]|\\\\)/i;
const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What is left of a name that only starts as a known folder does ('/home/jo' in '/home/john'): it goes with it. */
const REST_OF_NAME = String.raw`(?:[\w-]|\.(?=[\w-]))*`;

/** What finds a known folder. A Windows one is written in any case, with either separator, doubled too as in JSON. */
function finderOf(folder: string): RegExp {
  const isWindows = WINDOWS_PATH.test(folder);
  const source = isWindows
    ? folder
        .split(/[\\/]+/)
        .map(literal)
        .join(String.raw`[\\/]+`)
    : literal(folder);
  // eslint-disable-next-line security/detect-non-literal-regexp -- every character of the path is escaped
  return new RegExp(source + REST_OF_NAME, isWindows ? 'gi' : 'g');
}

const WINDOWS_HOME = /(?:\b[a-z]:|\/mnt\/[a-z])[\\/]+Users[\\/]+([^/\\\r\n"'`<>:|*?()]+)/gi;
/** What says that the name of a folder stops there. */
const NAME_STOPS = /^(?:[\\/"'`\r\n]|$)/;
/** The words a user's name is taken to have at most. */
const NAME_WORDS = 4;

/**
 * The home folders of Windows. A name there may have spaces: the whole of it is taken when a separator, a quote or the
 * end of the line says where it stops, else its first word.
 */
function maskWindowsHomes(text: string, count: (what: string, times: number) => void): string {
  count('home folder path', [...text.matchAll(WINDOWS_HOME)].length);
  return text.replace(WINDOWS_HOME, (found: string, name: string, at: number) => {
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, one character or the end, with nothing repeated
    const isWhole = name.split(' ').length <= NAME_WORDS && NAME_STOPS.test(text.slice(at + found.length));
    return isWhole ? '~' : name.replace(/^[^ ]*/, '~');
  });
}

/** The folders Axiboard knows, the deepest first, so that a project inside the home folder is named as a project. */
function maskFolders(text: string, folders: readonly KnownFolder[], count: (what: string, times: number) => void): string {
  let out = text;
  for (const folder of [...folders].sort((a, b) => b.path.length - a.path.length)) {
    // A root alone ('/', 'C:\') would take every path with it.
    if (folder.path.length < 4) continue;
    const parts = out.split(finderOf(folder.path));
    count('folder path', parts.length - 1);
    out = parts.join(folder.as);
  }
  return out;
}

const TOKEN = RULES.filter(({ what }) => what === 'Axiboard token');

/** The same for the texts of a skill, code as often as not: what is a secret by its shape, and nothing else is touched. */
export function maskSkillText(text: string): Masked {
  const { text: out, masked } = maskShapes(text);
  return { text: out, removed: masked ? [{ what: 'secret or private key', count: masked }] : [] };
}

/** For a copy that stays the user's: only what gives access to something is taken out. */
export function maskSecretsOnly(text: string): Masked {
  const secrets = maskSecrets(text);
  const removed = secrets.masked ? [{ what: 'secret or private key', count: secrets.masked }] : [];
  let out = secrets.text;
  for (const { what, find, put } of TOKEN) {
    const count = [...out.matchAll(find)].length;
    if (count) removed.push({ what, count });
    out = out.replace(find, put);
  }
  return { text: out, removed };
}

/** Everything but the secrets: tokens of Axiboard, addresses of the tailnet, folders of this computer, ids and email addresses. */
export function maskPlaces(text: string, folders: readonly KnownFolder[]): Masked {
  const counts = new Map<string, number>();
  const count = (what: string, times: number): void => {
    if (times > 0) counts.set(what, (counts.get(what) ?? 0) + times);
  };
  // Before the rules: the one for /Users would stop 'C:/Users/Jane Doe' at the space.
  let out = maskWindowsHomes(maskFolders(text, folders, count), count);
  for (const { what, find, put } of RULES) {
    count(what, [...out.matchAll(find)].length);
    out = out.replace(find, put);
  }
  return { text: out, removed: [...counts].map(([what, times]) => ({ what, count: times })) };
}

export function maskForPackage(text: string, folders: readonly KnownFolder[]): Masked {
  const secrets = maskSecrets(text);
  const { text: out, removed } = maskPlaces(secrets.text, folders);
  return { text: out, removed: [...(secrets.masked ? [{ what: 'secret or private key', count: secrets.masked }] : []), ...removed] };
}
