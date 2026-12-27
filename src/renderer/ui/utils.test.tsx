// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import * as ts from './utils';
import { unchecked } from '../../../testing/stand-in';

// utils.ts reads ICONS and the session choices from its modules; the characterization pins, for each export, the
// outputs the pages' hand-frozen utils.js gave (frozen outputs of R23a: same inputs, same results), recorded below.
vi.mock('./icons', () => ({
  get ICONS(): unknown {
    return Reflect.get(globalThis, 'ICONS') as unknown;
  },
}));
vi.mock('../../../shared/src/session-config', () => {
  const config = () => unchecked<Record<string, unknown>>(Reflect.get(globalThis, 'SessionConfig'));
  return {
    get PERMISSION_MODES() {
      return config().PERMISSION_MODES;
    },
    get CODEX_SANDBOX_MODES() {
      return config().CODEX_SANDBOX_MODES;
    },
    get CODEX_APPROVAL_POLICIES() {
      return config().CODEX_APPROVAL_POLICIES;
    },
  };
});

type Choice = { value: string | null; label: string; desc: string };
type Draw = (size: number, cls: string) => string;

const PERMISSION_MODES: Choice[] = [
  { value: null, label: 'Default', desc: 'd' },
  { value: 'plan', label: 'Plan', desc: 'p' },
];
const CODEX_SANDBOX_MODES: Choice[] = [{ value: 'read-only', label: 'RO', desc: 'r' }];
const CODEX_APPROVAL_POLICIES: Choice[] = [{ value: 'never', label: 'Never', desc: 'n' }];

const draw =
  (name: string): Draw =>
  (s, c) =>
    `<svg ${name} ${s} ${c}>`;
const ICONS: Record<string, Draw> = { claude: draw('claude'), codex: draw('codex'), opencode: draw('opencode') };

beforeAll(() => {
  Reflect.set(globalThis, 'SessionConfig', { PERMISSION_MODES, CODEX_SANDBOX_MODES, CODEX_APPROVAL_POLICIES });
  Reflect.set(globalThis, 'ICONS', ICONS);
});

afterEach(() => {
  vi.useRealTimers();
});

// The results of the frozen utils.js for the cases below, in the order of the cases ('__undefined__' is undefined).
const EXPECTED = {
  shortProjectPath: ['', '', '', '', '', 'a', 'a', 'a/b', 'c/d', 'b/c', 'b/c', 'me/proj', 'me/proj', 'me/proj', 'share/x', 'émile/projeto ação'],
  harnessLabel: ['Claude', 'Claude', 'Claude', 'Claude', 'Codex', 'OpenCode', 'gemini', 'Claude', 'constructor', 'toString', '__proto__', ' '],
  cliIconClass: ['', '', '', '', 'codex-icon', 'opencode-icon', 'gemini-icon', 'Claude-icon', 'constructor-icon', 'toString-icon', '__proto__-icon', ' -icon'],
  cliCanFork: [true, true, true, true, true, false, true, true, true, true, true, true],
  harnessIcon: [
    ['<svg claude 14 >', '<svg claude 14 >', '<svg claude 20 big>', '<svg claude 0 x y>', '<svg claude 16 >', '<svg claude 14 cls>', '<svg claude 14 >'],
    ['<svg claude 14 >', '<svg claude 14 >', '<svg claude 20 big>', '<svg claude 0 x y>', '<svg claude 16 >', '<svg claude 14 cls>', '<svg claude 14 >'],
    ['<svg claude 14 >', '<svg claude 14 >', '<svg claude 20 big>', '<svg claude 0 x y>', '<svg claude 16 >', '<svg claude 14 cls>', '<svg claude 14 >'],
    ['<svg claude 14 >', '<svg claude 14 >', '<svg claude 20 big>', '<svg claude 0 x y>', '<svg claude 16 >', '<svg claude 14 cls>', '<svg claude 14 >'],
    ['<svg codex 14 >', '<svg codex 14 >', '<svg codex 20 big>', '<svg codex 0 x y>', '<svg codex 16 >', '<svg codex 14 cls>', '<svg codex 14 >'],
    ['<svg opencode 14 >', '<svg opencode 14 >', '<svg opencode 20 big>', '<svg opencode 0 x y>', '<svg opencode 16 >', '<svg opencode 14 cls>', '<svg opencode 14 >'],
    ['<svg claude 14 >', '<svg claude 14 >', '<svg claude 20 big>', '<svg claude 0 x y>', '<svg claude 16 >', '<svg claude 14 cls>', '<svg claude 14 >'],
    ['<svg claude 14 >', '<svg claude 14 >', '<svg claude 20 big>', '<svg claude 0 x y>', '<svg claude 16 >', '<svg claude 14 cls>', '<svg claude 14 >'],
    ['<svg claude 14 >', '<svg claude 14 >', '<svg claude 20 big>', '<svg claude 0 x y>', '<svg claude 16 >', '<svg claude 14 cls>', '<svg claude 14 >'],
  ],
  encodeProjectPath: [
    '',
    '-',
    '-a-b',
    'C--Users-me-proj',
    '-home--mile-projeto-a--o',
    'a-b-c-d',
    '------',
    '-Users-someone-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very--6n4oug',
    '-Users-someone-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very-long-segment-very--76arj3',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-rkvsv5',
    '---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------h5b9ls',
    '---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------2vonpc',
  ],
  cleanDisplayName: ['__undefined__', null, '', '', 'plain', 'spaced out', 'do it', '', '# Title', 'run now', 'x y', 'a bold c', 'line', 'x < y and y > z', '<1tag> stays', 'tabs and newlines', 'ünïcode <é>tag</é> ok', '">'],
  formatDate: ['just now', 'just now', 'just now', '1m ago', '59m ago', '1h ago', '23h ago', '1d ago', '6d ago', 'Jun 8', 'May 16', 'May 11', 'just now'],
  escapeHtml: ['', '', '', 'plain', 'a &amp; b', '&lt;script&gt;alert("x")&lt;/script&gt;', 'it\'s "quoted"', '&amp;amp; &amp;lt;', 'ünï 日本 😀', '\n\t', '0', '5', 'false', 'true', '1.5'],
  escapeAttr: ['', '', '', 'plain', 'a &amp; b', '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;', 'it&#39;s &quot;quoted&quot;', '&amp;amp; &amp;lt;', 'ünï 日本 😀', '\n\t', '0', '5', 'false', 'true', '1.5'],
  escapeAttrObjects: ['[object Object]', '1,2', '&lt;b&gt;'],
  shellEscape: ["''", "'/a/b'", "'it'\\''s'", "''\\'''", "''\\'''\\'''", "'a b'", '\'$HOME `x` "y"\'', "'C:\\Users\\me'", "'ünï 日本'", "'a'\\''b'\\''c'"],
} as const;

const decode = (value: unknown): unknown => (value === '__undefined__' ? undefined : value);

const idCases: Array<string | null | undefined> = [undefined, null, '', 'claude', 'codex', 'opencode', 'gemini', 'Claude', 'constructor', 'toString', '__proto__', ' '];

describe('constants', () => {
  test('CLIS and LAUNCH_CLIS are the CLIs the lists show, in order', () => {
    expect(ts.CLIS).toEqual({
      claude: { label: 'Claude', canFork: true },
      codex: { label: 'Codex', canFork: true },
      opencode: { label: 'OpenCode', canFork: false },
    });
    expect(ts.LAUNCH_CLIS).toEqual(['claude', 'codex', 'opencode']);
    expect(Object.keys(ts.CLIS)).toEqual(['claude', 'codex', 'opencode']);
  });

  test('the getters return the session choices (the destructured constants utils.js had)', () => {
    expect(ts.permissionModes()).toEqual(PERMISSION_MODES);
    expect(ts.codexSandboxModes()).toEqual(CODEX_SANDBOX_MODES);
    expect(ts.codexApprovalPolicies()).toEqual(CODEX_APPROVAL_POLICIES);
  });

  test('the getters read SessionConfig at call time', () => {
    const before: unknown = Reflect.get(globalThis, 'SessionConfig');
    const next: Choice[] = [{ value: 'x', label: 'X', desc: 'x' }];
    Reflect.set(globalThis, 'SessionConfig', { PERMISSION_MODES: next, CODEX_SANDBOX_MODES: next, CODEX_APPROVAL_POLICIES: next });
    try {
      expect(ts.permissionModes()).toBe(next);
      expect(ts.codexSandboxModes()).toBe(next);
      expect(ts.codexApprovalPolicies()).toBe(next);
    } finally {
      Reflect.set(globalThis, 'SessionConfig', before);
    }
  });
});

describe('shortProjectPath', () => {
  const cases: Array<string | null | undefined> = [undefined, null, '', '/', '//', 'a', '/a', '/a/b', '/a/b/c/d', 'a/b/c/', '/a//b///c', 'C:\\Users\\me\\proj', 'C:\\Users\\me\\proj\\', 'C:/Users/me/proj', '\\\\server\\share\\x', '/home/émile/projeto ação'];
  test.each(cases.map((input, i) => [input, EXPECTED.shortProjectPath[i]] as const))('%j', (input, expected) => {
    expect(ts.shortProjectPath(input)).toBe(expected);
  });
});

describe('harness helpers', () => {
  test.each(idCases.map((id, i) => [id, EXPECTED.harnessLabel[i]] as const))('harnessLabel(%j)', (id, expected) => {
    expect(ts.harnessLabel(id)).toBe(expected);
  });

  test.each(idCases.map((id, i) => [id, EXPECTED.cliIconClass[i]] as const))('cliIconClass(%j)', (id, expected) => {
    expect(ts.cliIconClass(id)).toBe(expected);
  });

  test.each(idCases.map((id, i) => [id, EXPECTED.cliCanFork[i]] as const))('cliCanFork(%j)', (id, expected) => {
    expect(ts.cliCanFork(id)).toBe(expected);
  });

  const sizes: Array<[number | undefined, string | undefined]> = [
    [undefined, undefined],
    [14, ''],
    [20, 'big'],
    [0, 'x y'],
    [16, undefined],
    [undefined, 'cls'],
  ];
  const iconIds = idCases.filter((id) => id !== 'constructor' && id !== '__proto__' && id !== 'toString');
  test.each(iconIds.map((id, i) => [id, EXPECTED.harnessIcon[i]] as const))('harnessIcon(%j, sizes and classes)', (id, expected) => {
    const results = [...sizes.map(([size, cls]) => ts.harnessIcon(id, size, cls)), ts.harnessIcon(id)];
    expect(results).toEqual(expected);
  });

  test('harnessIcon reads ICONS at call time', () => {
    const before: unknown = Reflect.get(globalThis, 'ICONS');
    Reflect.set(globalThis, 'ICONS', { claude: () => 'swapped' });
    try {
      expect(ts.harnessIcon('claude')).toBe('swapped');
      expect(ts.harnessIcon('codex')).toBe('swapped');
    } finally {
      Reflect.set(globalThis, 'ICONS', before);
    }
  });
});

describe('encodeProjectPath', () => {
  const long = '/Users/someone/' + 'very-long-segment/'.repeat(20) + 'proj';
  const boundary200 = 'a'.repeat(200);
  const boundary201 = 'a'.repeat(201);
  const cases = ['', '/', '/a/b', 'C:\\Users\\me\\proj', '/home/émile/projeto ação', 'a.b_c-d', '日本語/パス', long, long + 'é', boundary200, boundary201, '/'.repeat(250), 'ü'.repeat(300)];
  test.each(cases.map((input, i) => [input, EXPECTED.encodeProjectPath[i]] as const))('%j', (input, expected) => {
    expect(ts.encodeProjectPath(input)).toBe(expected);
  });
  test('long paths are hashed', () => {
    expect(long.length).toBeGreaterThan(200);
    expect(ts.encodeProjectPath(long)).toMatch(/-[0-9a-z]+$/);
  });
});

describe('cleanDisplayName', () => {
  const cases: Array<string | null | undefined> = [
    undefined,
    null,
    '',
    '   ',
    'plain',
    '  spaced   out  ',
    'Implement the following plan: do it',
    'Implement the following plan:',
    'Implement the following plan:\n\n# Title\n',
    '<command>run</command> now',
    '<system-reminder>x</system-reminder>y',
    'a <b class="x">bold</b> c',
    '<br/>line<br />',
    'x < y and y > z',
    '<1tag> stays',
    'tabs\tand\nnewlines',
    'ünïcode <é>tag</é> ok',
    '<a-b_c d=">">',
  ];
  test.each(cases.map((input, i) => [input, decode(EXPECTED.cleanDisplayName[i])] as const))('%j', (input, expected) => {
    expect(ts.cleanDisplayName(input)).toBe(expected);
  });
});

describe('formatDate', () => {
  const NOW = new Date('2026-06-15T12:00:00.000Z');
  const offsets: Array<[string, number]> = [
    ['now', 0],
    ['30s', 30_000],
    ['59s', 59_999],
    ['1m', 60_000],
    ['59m', 59 * 60_000],
    ['1h', 3_600_000],
    ['23h', 23 * 3_600_000],
    ['1d', 86_400_000],
    ['6d', 6 * 86_400_000],
    ['7d', 7 * 86_400_000],
    ['30d', 30 * 86_400_000],
    ['400d', 400 * 86_400_000],
    ['future', -5 * 60_000],
  ];
  test.each(offsets.map(([label, ms], i) => [label, ms, EXPECTED.formatDate[i]] as const))('%s ago', (_label, ms, expected) => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const date = new Date(NOW.getTime() - ms);
    // A week or more back, the label is the date itself, in the machine's time zone.
    const label = ms >= 7 * 86_400_000 ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : expected;
    expect(ts.formatDate(date)).toBe(label);
  });

  test('produces the documented labels', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(ts.formatDate(new Date(NOW.getTime() - 5 * 60_000))).toBe('5m ago');
    expect(ts.formatDate(new Date(NOW.getTime() - 3 * 3_600_000))).toBe('3h ago');
    expect(ts.formatDate(new Date(NOW.getTime() - 2 * 86_400_000))).toBe('2d ago');
    expect(ts.formatDate(new Date(NOW.getTime() - 30_000))).toBe('just now');
  });
});

describe('escaping', () => {
  const cases: unknown[] = [undefined, null, '', 'plain', 'a & b', '<script>alert("x")</script>', `it's "quoted"`, '&amp; &lt;', 'ünï 日本 😀', '\n\t', 0, 5, false, true, 1.5];
  test.each(cases.map((input, i) => [input, EXPECTED.escapeHtml[i]] as const))('escapeHtml(%j)', (input, expected) => {
    expect(ts.escapeHtml(unchecked(input))).toBe(expected);
  });
  test.each(cases.map((input, i) => [input, EXPECTED.escapeAttr[i]] as const))('escapeAttr(%j)', (input, expected) => {
    expect(ts.escapeAttr(input)).toBe(expected);
  });
  test.each(([{ a: 1 }, [1, 2], ['<b>']] as unknown[]).map((input, i) => [input, EXPECTED.escapeAttrObjects[i]] as const))('escapeAttr of an object %j', (input, expected) => {
    expect(ts.escapeAttr(input)).toBe(expected);
  });
});

describe('shellEscape', () => {
  const cases = ['', '/a/b', "it's", "'", "''", 'a b', '$HOME `x` "y"', 'C:\\Users\\me', 'ünï 日本', "a'b'c"];
  test.each(cases.map((input, i) => [input, EXPECTED.shellEscape[i]] as const))('%j', (input, expected) => {
    expect(ts.shellEscape(input)).toBe(expected);
  });
});
