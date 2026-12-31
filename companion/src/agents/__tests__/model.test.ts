// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { agentColor, agentIcon, agentOptions, defaultAgentOf } from '@/agents/model';
import { scheduleAgentName, scheduleAgentNote } from '@/agents/schedules';
import { colors } from '@/theme';
import type { Schedule } from '@axiboard/shared/remote/dto';

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));

const task = (over: object) => over as unknown as Schedule;

describe("an agent's mark on the phone", () => {
  it("draws the desktop's icon names, and a person for one it does not know", () => {
    expect(agentIcon('merge')).toBe('git-merge-outline');
    expect(agentIcon('rocket')).toBe('person-circle-outline');
  });

  it('takes a plain colour from its variable, and the accent for the accent or an unknown name', () => {
    expect(agentColor('blue')).toMatch(/^#[0-9a-f]{3,8}$/i);
    expect(agentColor('blue')).not.toBe(colors.accent);
    expect(agentColor('accent')).toBe(colors.accent);
    expect(agentColor('no-such-colour')).toBe(colors.accent);
  });
});

describe('the default agent of a place', () => {
  const defaults = { project: 'p-agent', tracks: { t1: 't-agent' } };

  it("is the track's, else the project's", () => {
    expect(defaultAgentOf(defaults, 't1')).toBe('t-agent');
    expect(defaultAgentOf(defaults, 't2')).toBe('p-agent');
    expect(defaultAgentOf(defaults, undefined)).toBe('p-agent');
  });

  it('is none before the defaults are read', () => {
    expect(defaultAgentOf(undefined, 't1')).toBeNull();
  });
});

describe('the options of a start with an agent', () => {
  it('name the agent, and say read only only when it was asked', () => {
    expect(agentOptions('a1', false)).toEqual({ agentProfileId: 'a1' });
    expect(agentOptions('a1', true)).toEqual({ agentProfileId: 'a1', agentReadOnly: true });
  });
});

describe('what a scheduled task says of its agent', () => {
  it('is its name, that it was removed, or nothing without one', () => {
    expect(scheduleAgentName(task({ agentProfileId: 'a1', agentName: 'Night triage' }))).toBe('agent Night triage');
    expect(scheduleAgentName(task({ agentProfileId: 'a1' }))).toBe('its agent was removed');
    expect(scheduleAgentName(task({}))).toBeNull();
  });

  it('warns when a session wrote it or the agent may do more now, and says nothing otherwise', () => {
    expect(scheduleAgentNote(task({ agentNote: 'session' }))).toContain('runs with the folder’s permissions');
    expect(scheduleAgentNote(task({ agentNote: 'wider' }))).toContain('keeps what was approved');
    expect(scheduleAgentNote(task({ agentNote: 'other' }))).toBeNull();
    expect(scheduleAgentNote(task({}))).toBeNull();
  });
});
