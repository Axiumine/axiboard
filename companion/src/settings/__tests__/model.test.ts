// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { ACCENT_DEFAULT } from '@axiboard/shared/settings-model';
import { KEPT_ON, TEMPLATES_AFTER, choicesFor, commitField, computerHas, fieldText, fieldsFor, harnessesOff, isReadOnly, noteAfterSave, parseFieldInput, readOnlyText, savedValue, terminalEngineNow, textAfterSave, type SettingsField } from '@axiboard/shared/settings-fields';
import type { GlobalSettingsInfo } from '../types';

const info: GlobalSettingsInfo = {
  values: {
    disabledHarnesses: ['opencode'],
    permissionMode: 'auto',
    worktree: false,
    worktreeName: '',
    chrome: false,
    addDirs: '',
    codexSandbox: 'workspace-write',
    codexApproval: '',
    codexModel: '',
    preLaunchCmd: '',
    appTheme: 'axiboard',
    accentColor: '#5b9dff',
    uiFont: 'default',
    codeFont: 'default',
    shellProfile: 'auto',
    visibleSessionCount: 5,
    sessionMaxAgeDays: 3,
    sidebarMessageCount: true,
    navBackDepth: 20,
    terminalEngine: 'hc',
    projectsRoot: '',
    mcpEmulation: false,
    agentSessions: true,
    agentSessionsMaxChildren: 6,
    agentSessionsMaxDepth: 2,
    agentSessionsMaxRunning: 10,
    agentSessionsRead: 'squad',
    agentSessionsGuard: false,
    agentSessionsForbid: '',
    editorPrefs: { minimap: true, stickyScroll: true, whitespace: false, usageHints: true, vim: false },
    languageServers: true,
  },
  options: {
    harnesses: [
      { id: 'claude', label: 'Claude Code', enabled: true },
      { id: 'codex', label: 'Codex', enabled: true },
      { id: 'opencode', label: 'OpenCode', enabled: false },
    ],
    shellProfiles: [{ id: 'zsh', name: 'zsh' }],
    terminalEngine: { engine: 'hc', version: '0.6.1', source: 'bundled', path: '/Users/demo/app/herdr-core', session: 'axiboard' },
    templatesDir: '/Users/demo/.axiboard/templates',
  },
};

const field = (key: string): SettingsField => {
  for (const tab of ['application', 'notifications', 'features', 'agents', 'voice', 'editor'] as const) {
    for (const section of fieldsFor(tab)) {
      const found = section.fields.find((f) => f.key === key);
      if (found) return found;
    }
  }
  throw new Error(`no field ${key}`);
};

describe('fieldsFor', () => {
  it("CLIs: the desktop's sections, in order", () => {
    expect(fieldsFor('agents').map((s) => s.section)).toEqual(['CLI Agents', 'Who does the work', 'Claude CLI Options', 'Codex CLI Options', 'Session Launch', 'Sessions started by sessions']);
  });

  it("Application: the desktop's fields, in order", () => {
    expect(fieldsFor('application').map((s) => s.section)).toEqual(['Application']);
    expect(fieldsFor('application')[0].fields.map((f) => f.label)).toEqual([
      'Theme',
      'Accent Color',
      'Interface Font',
      'Code Font',
      'Shell Profile',
      'Max Visible Sessions',
      'Session Max Age (days)',
      'Message Count in Sidebar',
      'Mouse Back Button Steps',
      'Terminal Engine',
      'Projects Folder',
      'IDE Emulation',
      'IDE Port',
    ]);
  });

  it('Notifications: which there are, then how long the list keeps them', () => {
    expect(fieldsFor('notifications').map((s) => [s.section, s.fields.map((f) => f.label)])).toEqual([
      ['Notifications', ['Desktop Notifications', 'When a Session Needs You', 'When a Session Finishes', 'When a Working Session Is Quiet For (minutes)', 'When an Agent Notifies You', "Agent's Words in This Computer's Alerts", "Agent's Words in the Phones' Alerts"]],
      ['Notification Center', ['Number of Unread Notifications', 'Archive Read Notifications After (days)', 'Delete Archived Notifications After (days)']],
    ]);
  });

  it('what only the computer changes is there to be seen: the screen for the sessions and for Axiboard, its microphone, and what the voice does without asking', () => {
    const readOnly = (['features', 'voice', 'agents'] as const).flatMap((tab) => fieldsFor(tab).flatMap((s) => s.fields.filter((f) => isReadOnly(f, { options: {} } as GlobalSettingsInfo)).map((f) => f.key)));
    expect(readOnly).toEqual(['agentsSeeScreen', 'axiboardUsesScreen', 'voiceDictationButton', 'voiceWriteWhileSpeaking', 'voiceShortcut', 'voiceMicrophone', 'voiceAlwaysListening', 'voiceMayWrite', 'voiceMayStart', 'voiceMayStop', 'voiceMayCarryOut', 'voiceMayUseScreen', 'voiceMayDoLasting', 'voiceMayWhenUnsure']);
    const info = { values: { agentsSeeScreen: true, voiceShortcut: 'Ctrl+Shift+Digit5', voiceMicrophone: '' } } as unknown as GlobalSettingsInfo;
    expect(['agentsSeeScreen', 'voiceShortcut', 'voiceMicrophone', 'voiceAlwaysListening'].map((key) => readOnlyText(field(key), info))).toEqual(['On', 'Ctrl+Shift+5', 'The system’s', 'Off']);
    const keys = (text: string) => readOnlyText(field('voiceShortcut'), { values: { voiceShortcut: text } } as unknown as GlobalSettingsInfo);
    expect(['', 'F6', 'KeyV', 'Ctrl+Space'].map(keys)).toEqual(['Not set', 'F6', 'V', 'Ctrl+Space']);
  });

  it('a setting an older computer does not have is told from one it has turned off', () => {
    const older = { values: { desktopNotifications: false } } as unknown as GlobalSettingsInfo;
    expect(computerHas(field('desktopNotifications'), older)).toBe(true);
    expect(computerHas(field('notifyAgents'), older)).toBe(false);
    expect(computerHas(field('agentTextPhone'), older)).toBe(false);
  });

  it('Application: Project Templates between Projects Folder and IDE Emulation, as on the desktop', () => {
    const rows = fieldsFor('application')[0].fields.flatMap((f) => (f.key === TEMPLATES_AFTER ? [f.label, 'Project Templates'] : [f.label]));
    expect(rows.slice(-4)).toEqual(['Projects Folder', 'Project Templates', 'IDE Emulation', 'IDE Port']);
  });

  it('Editor: the five switches, one per preference', () => {
    const [editor] = fieldsFor('editor');
    expect(editor.section).toBe('Editor');
    expect(editor.fields.map((f) => [f.key, f.kind, f.label])).toEqual([
      ['editorPrefs.minimap', 'bool', 'Minimap'],
      ['editorPrefs.stickyScroll', 'bool', 'Sticky Scroll'],
      ['editorPrefs.whitespace', 'bool', 'Show Whitespace'],
      ['editorPrefs.usageHints', 'bool', 'Usages'],
      ['editorPrefs.vim', 'bool', 'Vim Mode'],
      ['languageServers', 'bool', 'Language Servers'],
    ]);
  });
});

describe('sessions started by sessions', () => {
  it("CLIs ends with the section: a switch, four whole numbers with the desktop's limits, what sessions can read, then the command guard", () => {
    const section = fieldsFor('agents').at(-1);
    expect(section?.section).toBe('Sessions started by sessions');
    expect(section?.fields.map((f) => [f.key, f.kind, f.label, f.min, f.max])).toEqual([
      ['agentSessions', 'bool', 'Let sessions start other sessions', undefined, undefined],
      ['agentSessionsMaxChildren', 'int', 'Most sessions one session can start', 1, 1000],
      ['agentSessionsMaxDepth', 'int', 'Most levels of sessions started by sessions', 1, 1000],
      ['agentSessionsMaxRunning', 'int', 'Most sessions started by sessions running at once', 1, 1000],
      ['agentSessionsQuotaPercent', 'int', 'Usage at which sessions start no more sessions (%)', 0, 100],
      ['agentSessionsRead', 'choice', 'What sessions can read of other sessions', undefined, undefined],
      ['agentSessionsGuard', 'bool', 'Hold dangerous commands in Claude sessions started by sessions', undefined, undefined],
      ['agentSessionsForbid', 'text', 'Commands to hold (one regular expression per line; empty for the built-in list)', undefined, undefined],
    ]);
    expect(field('agentSessionsGuard').help).toBe('Checks the shell commands (Bash and PowerShell) of Claude sessions only. Codex and OpenCode sessions started by sessions are not checked.');
    expect([field('agentSessionsForbid').multiline, field('agentSessionsForbid').maxLength]).toEqual([true, 8000]);
  });

  it('the guard is saved as on or off, and its rules as typed, one expression per line', () => {
    expect(parseFieldInput(field('agentSessionsGuard'), true, info)).toEqual({ ok: true, patch: { agentSessionsGuard: true } });
    expect(parseFieldInput(field('agentSessionsGuard'), false, info)).toEqual({ ok: true, patch: null });
    expect(fieldText(field('agentSessionsForbid'), info)).toBe('');
    expect(parseFieldInput(field('agentSessionsForbid'), ' git +stash\n!git +stash +list\n', info)).toEqual({ ok: true, patch: { agentSessionsForbid: 'git +stash\n!git +stash +list' } });
    expect(parseFieldInput(field('agentSessionsForbid'), 'x'.repeat(8001), info)).toEqual({
      ok: false,
      error: 'Commands to hold (one regular expression per line; empty for the built-in list) is too long (at most 8000 characters)',
    });
  });

  it('a rule that is not a regular expression is refused, as the desktop refuses it', () => {
    expect(parseFieldInput(field('agentSessionsForbid'), 'git +stash\n!git +(stash', info)).toEqual({
      ok: false,
      error: 'Commands to hold (one regular expression per line; empty for the built-in list): line 2 is not a regular expression',
    });
  });

  it("the switch and the limits are read from the computer's values", () => {
    expect(savedValue(field('agentSessions'), info)).toBe(true);
    expect([field('agentSessionsMaxChildren'), field('agentSessionsMaxDepth'), field('agentSessionsMaxRunning')].map((f) => fieldText(f, info))).toEqual(['6', '2', '10']);
  });

  it('a limit is saved as a number, and the values the desktop refuses are refused with its range', () => {
    expect(parseFieldInput(field('agentSessionsMaxChildren'), '20', info)).toEqual({ ok: true, patch: { agentSessionsMaxChildren: 20 } });
    expect(parseFieldInput(field('agentSessionsMaxDepth'), '1', info)).toEqual({ ok: true, patch: { agentSessionsMaxDepth: 1 } });
    expect(parseFieldInput(field('agentSessionsMaxRunning'), '6', info)).toEqual({ ok: true, patch: { agentSessionsMaxRunning: 6 } });
    expect(parseFieldInput(field('agentSessionsMaxRunning'), '10', info)).toEqual({ ok: true, patch: null });
    for (const [key, label, max] of [
      ['agentSessionsMaxChildren', 'Most sessions one session can start', 1000],
      ['agentSessionsMaxDepth', 'Most levels of sessions started by sessions', 1000],
      ['agentSessionsMaxRunning', 'Most sessions started by sessions running at once', 1000],
    ] as const) {
      for (const raw of ['0', String(max + 1), '2.5', '-1', 'abc', '', '  ']) {
        expect(parseFieldInput(field(key), raw, info)).toEqual({ ok: false, error: `${label} must be a whole number from 1 to ${max}` });
      }
    }
  });

  it('the switch is saved as on or off', () => {
    expect(parseFieldInput(field('agentSessions'), false, info)).toEqual({ ok: true, patch: { agentSessions: false } });
    expect(parseFieldInput(field('agentSessions'), true, info)).toEqual({ ok: true, patch: null });
  });
});

describe('who does the work', () => {
  const chosen = { ...info, values: { ...info.values, workReasoningProvider: 'local', workReasoningModel: '', workReasoningEffort: '', workSessionsProvider: 'codex', workSessionsModel: 'gpt-a', workSessionsEffort: 'high' } } as GlobalSettingsInfo;
  const keys =
    fieldsFor('agents')
      .find((s) => s.section === 'Who does the work')
      ?.fields.map((f) => f.key) ?? [];

  it('a provider, a model and an effort for each role, which a computer from before does not show', () => {
    expect(keys).toEqual(['workReasoningProvider', 'workReasoningModel', 'workReasoningEffort', 'workSessionsProvider', 'workSessionsModel', 'workSessionsEffort']);
    expect(keys.map((key) => computerHas(field(key), chosen))).toEqual(keys.map(() => true));
    expect(keys.map((key) => computerHas(field(key), info))).toEqual(keys.map(() => false));
  });

  it('the provider is a choice, and the names are texts saved trimmed', () => {
    expect(choicesFor(field('workReasoningProvider'), chosen).map((c) => c.label)).toEqual(['Local model', 'Claude Code', 'Codex', 'OpenCode']);
    expect(choicesFor(field('workSessionsProvider'), chosen).map((c) => [c.key, c.label])).toEqual([
      ['', 'Folder settings'],
      ['claude', 'Claude Code'],
      ['codex', 'Codex'],
      ['opencode', 'OpenCode'],
    ]);
    expect(parseFieldInput(field('workSessionsProvider'), '', chosen)).toEqual({ ok: true, patch: { workSessionsProvider: '' } });
    expect(parseFieldInput(field('workReasoningModel'), ' qwen3.5:4b ', chosen)).toEqual({ ok: true, patch: { workReasoningModel: 'qwen3.5:4b' } });
    expect([fieldText(field('workSessionsModel'), chosen), fieldText(field('workSessionsEffort'), chosen)]).toEqual(['gpt-a', 'high']);
  });
});

describe('parseFieldInput', () => {
  const count = field('visibleSessionCount');

  it('a number that is empty, not a number, 0 or 101 is refused', () => {
    for (const raw of ['0', '', '   ', 'abc', '101', '2.5']) {
      const res = parseFieldInput(count, raw, info);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toBe('Max Visible Sessions must be a whole number from 1 to 100');
    }
  });

  it('a new number is its patch, as a number', () => {
    expect(parseFieldInput(count, '12', info)).toEqual({ ok: true, patch: { visibleSessionCount: 12 } });
    expect(parseFieldInput(count, ' 12 ', info)).toEqual({ ok: true, patch: { visibleSessionCount: 12 } });
  });

  it('the value already saved writes nothing', () => {
    expect(parseFieldInput(count, '5', info)).toEqual({ ok: true, patch: null });
    expect(parseFieldInput(field('codexModel'), '   ', info)).toEqual({ ok: true, patch: null });
    expect(parseFieldInput(field('worktree'), false, info)).toEqual({ ok: true, patch: null });
    expect(parseFieldInput(field('editorPrefs.minimap'), true, info)).toEqual({ ok: true, patch: null });
  });

  it('a text is saved trimmed', () => {
    expect(parseFieldInput(field('codexModel'), ' gpt-5 ', info)).toEqual({ ok: true, patch: { codexModel: 'gpt-5' } });
  });

  it('a path must be a full one, a Windows one too', () => {
    expect(parseFieldInput(field('projectsRoot'), 'projects', info)).toEqual({ ok: false, error: 'Projects Folder must be a full path, like ~/Code' });
    expect(parseFieldInput(field('projectsRoot'), '~/Code', info)).toEqual({ ok: true, patch: { projectsRoot: '~/Code' } });
    expect(parseFieldInput(field('projectsRoot'), 'C:\\Code', info)).toEqual({ ok: true, patch: { projectsRoot: 'C:\\Code' } });
    expect(parseFieldInput(field('projectsRoot'), '\\\\server\\share', info)).toEqual({ ok: true, patch: { projectsRoot: '\\\\server\\share' } });
  });

  it('an Editor preference is saved under editorPrefs', () => {
    expect(parseFieldInput(field('editorPrefs.vim'), true, info)).toEqual({ ok: true, patch: { editorPrefs: { vim: true } } });
    expect(parseFieldInput(field('languageServers'), false, info)).toEqual({ ok: true, patch: { languageServers: false } });
  });

  it("a choice: Claude Code's own setting of Permission Mode is null, Sandbox's Default is empty", () => {
    expect(parseFieldInput(field('permissionMode'), '', info)).toEqual({ ok: true, patch: { permissionMode: null } });
    expect(parseFieldInput(field('codexSandbox'), '', info)).toEqual({ ok: true, patch: { codexSandbox: '' } });
    expect(parseFieldInput(field('codexSandbox'), 'workspace-write', info)).toEqual({ ok: true, patch: null });
  });

  it("a shell is one of the computer's profiles", () => {
    expect(parseFieldInput(field('shellProfile'), 'zsh', info)).toEqual({ ok: true, patch: { shellProfile: 'zsh' } });
    expect(parseFieldInput(field('shellProfile'), 'fish', info)).toEqual({ ok: false, error: 'Invalid Shell Profile' });
  });

  it('the default accent is saved as null, as the desktop does', () => {
    expect(parseFieldInput(field('accentColor'), ACCENT_DEFAULT, info)).toEqual({ ok: true, patch: { accentColor: null } });
    expect(parseFieldInput(field('accentColor'), '#5b9dff', info)).toEqual({ ok: true, patch: null });
    expect(parseFieldInput(field('accentColor'), '#2FC4B2', info)).toEqual({ ok: true, patch: { accentColor: '#2fc4b2' } });
    const onDefault = { ...info, values: { ...info.values, accentColor: ACCENT_DEFAULT } };
    expect(parseFieldInput(field('accentColor'), ACCENT_DEFAULT, onDefault)).toEqual({ ok: true, patch: null });
  });

  it("CLI Agents: the switched-off CLIs, checked against the computer's", () => {
    const clis = field('disabledHarnesses');
    expect(parseFieldInput(clis, ['codex', 'opencode'], info)).toEqual({ ok: true, patch: { disabledHarnesses: ['codex', 'opencode'] } });
    expect(parseFieldInput(clis, ['opencode'], info)).toEqual({ ok: true, patch: null });
    expect(parseFieldInput(clis, ['gemini'], info)).toEqual({ ok: false, error: 'Unknown CLI agent' });
  });
});

describe('the pieces a control shows', () => {
  it('harnessesOff: one switch flipped, the others as shown', () => {
    expect(harnessesOff(info.options.harnesses, ['opencode'], 'codex', false)).toEqual(['codex', 'opencode']);
    expect(harnessesOff(info.options.harnesses, ['opencode'], 'opencode', true)).toEqual([]);
  });

  it('savedValue reads an Editor preference and the accent', () => {
    expect(savedValue(field('editorPrefs.stickyScroll'), info)).toBe(true);
    expect(savedValue(field('accentColor'), info)).toBe('#5b9dff');
    expect(savedValue(field('visibleSessionCount'), info)).toBe(5);
  });

  it("choicesFor: the words of the catalog, as on the desktop, and the computer's shells", () => {
    expect(choicesFor(field('permissionMode'), info)[0]).toEqual({ key: '', label: "Claude Code's own setting", value: null });
    expect(choicesFor(field('shellProfile'), info)).toEqual([
      { key: 'auto', label: 'Auto (detect)', value: 'auto' },
      { key: 'zsh', label: 'zsh', value: 'zsh' },
    ]);
  });

  it('terminalEngineNow: the desktop\'s "Now:" line', () => {
    expect(terminalEngineNow(info.options.terminalEngine)).toBe('Now: herdr-core 0.6.1 (the copy inside the app), session "axiboard".');
    expect(terminalEngineNow({ engine: 'hc', version: '0.6.1', source: 'installed', path: '/usr/local/bin/herdr-core', session: 'axiboard' })).toBe('Now: herdr-core 0.6.1 (/usr/local/bin/herdr-core), session "axiboard".');
    expect(terminalEngineNow({ engine: 'inside', reason: 'Turned off in settings' })).toBe('Now: inside Axiboard. Turned off in settings');
    expect(terminalEngineNow({ engine: 'inside' })).toBe('Now: inside Axiboard.');
  });
});

describe('commitField', () => {
  const count = field('visibleSessionCount');

  it('a refused value is not sent, and says why', async () => {
    const save = jest.fn(async (_patch: Record<string, unknown>) => {});
    expect(await commitField(count, 'abc', info, save)).toEqual({ saved: false, error: 'Max Visible Sessions must be a whole number from 1 to 100' });
    expect(save).not.toHaveBeenCalled();
  });

  it('an unchanged value is not sent', async () => {
    const save = jest.fn(async (_patch: Record<string, unknown>) => {});
    expect(await commitField(count, ' 5 ', info, save)).toEqual({ saved: false, error: null });
    expect(save).not.toHaveBeenCalled();
  });

  it('a new value is sent as its patch', async () => {
    const save = jest.fn(async (_patch: Record<string, unknown>) => {});
    expect(await commitField(count, '12', info, save)).toEqual({ saved: true, error: null });
    expect(save).toHaveBeenCalledWith({ visibleSessionCount: 12 });
  });

  it('a value the computer refuses comes back as the error', async () => {
    const save = jest.fn(async (_patch: Record<string, unknown>) => {
      throw new Error('Projects Folder must be a full path, like ~/Code');
    });
    expect(await commitField(field('projectsRoot'), '~/Code', info, save)).toEqual({ saved: false, error: 'Projects Folder must be a full path, like ~/Code' });
  });

  it('without the settings yet, nothing is sent', async () => {
    const save = jest.fn(async (_patch: Record<string, unknown>) => {});
    expect(await commitField(count, '12', undefined, save)).toEqual({ saved: false, error: "The computer's settings are not loaded yet." });
    expect(save).not.toHaveBeenCalled();
  });
});

describe('after a save', () => {
  const count = field('visibleSessionCount');
  const harnesses = field('disabledHarnesses');
  const withCount = (n: number): GlobalSettingsInfo => ({ ...info, values: { ...info.values, visibleSessionCount: n } });

  it('commitField gives back what the computer answered', async () => {
    const answer = { ok: true as const, settings: { visibleSessionCount: 12 } };
    const save = jest.fn(async (_patch: Record<string, unknown>) => answer);
    expect(await commitField(count, '12', info, save)).toEqual({ saved: true, error: null, stored: answer.settings });
  });

  it('a field shows the value read back, never what was typed', () => {
    // 007 was typed; the computer saved 7, which is what the settings now say.
    expect(textAfterSave(count, withCount(7), '5', false)).toBe('7');
    expect(fieldText(field('projectsRoot'), info)).toBe('');
    expect(fieldText(count, info)).toBe('5');
  });

  it('a field being typed in again keeps what is typed', () => {
    expect(textAfterSave(count, withCount(7), '5', true)).toBeNull();
  });

  it('without the settings, a field shows the value it had', () => {
    expect(textAfterSave(count, undefined, '5', false)).toBe('5');
  });

  it('"Kept on" comes from the computer\'s answer, not from the settings read before', () => {
    // Every CLI switched off; the computer kept claude on.
    const raw = ['claude', 'codex', 'opencode'];
    expect(noteAfterSave(harnesses, raw, { saved: true, error: null, stored: { disabledHarnesses: ['codex', 'opencode'] } })).toEqual({ error: KEPT_ON });
    expect(noteAfterSave(harnesses, ['codex', 'opencode'], { saved: true, error: null, stored: { disabledHarnesses: ['codex', 'opencode'] } })).toEqual({ saved: true });
  });

  it('a save says Saved, why not, or nothing when nothing was sent', () => {
    expect(noteAfterSave(count, '12', { saved: true, error: null, stored: { visibleSessionCount: 12 } })).toEqual({ saved: true });
    expect(noteAfterSave(count, '0', { saved: false, error: 'Max Visible Sessions must be a whole number from 1 to 100' })).toEqual({ error: 'Max Visible Sessions must be a whole number from 1 to 100' });
    expect(noteAfterSave(count, '5', { saved: false, error: null })).toBeNull();
  });
});
