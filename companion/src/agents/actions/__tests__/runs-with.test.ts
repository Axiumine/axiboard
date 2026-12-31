// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, describe, expect, it } from '@jest/globals';

import { changedBy, formOptions, shownValues, type Source } from '@/agents/actions/runs-with';
import { currentSelection } from '@/agents/actions/selection.web';

const profile = { cli: 'claude' as const, model: 'opus', effort: '', permissions: { permissionMode: 'plan' as const }, claudeConfigDir: '/demo/claude-agent' };
const folder = { dangerouslySkipPermissions: true, model: 'sonnet', codexModel: 'm', unknown: 1 };
const source = (over: Partial<Source> = {}): Source => ({ profile, cli: 'claude', folder, ...over });

describe('what "Runs with" shows', () => {
  it("is the folder's settings, the agent's over them, the hand's over both, only what the CLI has", () => {
    expect(shownValues(source(), { model: 'haiku' })).toEqual({ model: 'haiku', permissionMode: 'plan', dangerouslySkipPermissions: false, claudeConfigDir: '/demo/claude-agent' });
  });

  it("puts the project's account before the agent's", () => {
    expect(shownValues(source({ projectAccount: '/demo/claude-shop' }), {}).claudeConfigDir).toBe('/demo/claude-shop');
  });

  it("keeps the folder's skip on a CLI the agent asks nothing of", () => {
    expect(shownValues(source({ cli: 'codex' }), {}).dangerouslySkipPermissions).toBe(true);
  });

  it("keeps the folder's skip for an agent that asks for no permission, and the agent's own answer on skip", () => {
    expect(shownValues(source({ profile: { ...profile, permissions: {} } }), {}).dangerouslySkipPermissions).toBe(true);
    expect(shownValues(source({ profile: { ...profile, permissions: { dangerouslySkipPermissions: true } } }), {}).dangerouslySkipPermissions).toBe(true);
  });

  it('asks to change nothing when read only, over what was picked by hand', () => {
    expect(shownValues(source({ readOnly: true }), { permissionMode: 'acceptEdits' })).toMatchObject({ permissionMode: 'plan', dangerouslySkipPermissions: false });
  });

  it('names as changed only what differs, and a mode picked drops the skip', () => {
    expect(changedBy({}, { a: 1, permissionMode: null }, { a: 1, permissionMode: 'auto' })).toEqual({ permissionMode: 'auto', dangerouslySkipPermissions: false });
    expect(changedBy({ x: 1 }, { dangerouslySkipPermissions: false }, { dangerouslySkipPermissions: true, permissionMode: null })).toEqual({ x: 1, dangerouslySkipPermissions: true, permissionMode: null });
  });

  it('sends no permission picked before read only was switched on', () => {
    const sent = formOptions('a1', 'claude', { permissionMode: 'plan' }, { permissionMode: 'acceptEdits', dangerouslySkipPermissions: true, model: 'haiku' }, true);
    expect(sent.agentReadOnly).toBe(true);
    expect(sent.agentOverrides).toEqual({ model: 'haiku' });
    expect(sent.permissionMode).toBe('plan');
    expect(formOptions('a1', 'claude', {}, { permissionMode: 'auto' }, false)).toEqual({ permissionMode: 'auto', runtime: 'claude', agentProfileId: 'a1', agentOverrides: { permissionMode: 'auto' } });
  });
});

describe('the selection in Axiboard Remote', () => {
  const real = window.getSelection;
  afterEach(() => {
    window.getSelection = real;
  });

  it('is what the page has selected, or nothing', () => {
    window.getSelection = (() => ({ toString: () => 'picked' })) as never;
    expect(currentSelection()).toBe('picked');
    window.getSelection = (() => null) as never;
    expect(currentSelection()).toBe('');
  });
});
