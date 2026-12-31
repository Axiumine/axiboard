// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Need } from '@axiboard/shared/overview/needs';
import { describe, expect, it } from '@jest/globals';

import { asksText, kindOf, permissionOf } from '../need-words';

const need = (key: string, more: Partial<Need['row']> = {}): Need => ({ place: 1, at: null, from: 'Sessions', row: { key, text: 'Fix the cart', ...more } as Need['row'] });

const permission = need('permission:s1:c1', {
  detail: 'Bash: npm test -- cart\n--coverage',
  buttons: [{ label: 'Deny', action: { op: 'answer-permission', sessionId: 's1', callId: 'c1', yes: false } }],
});

describe('what waits, in words', () => {
  it('reads a permission with the whole of what it runs', () => {
    expect(permissionOf(permission)).toEqual({ sessionId: 's1', callId: 'c1', tool: 'Bash', text: 'npm test -- cart\n--coverage' });
    expect(asksText(permission, 'Claude', false)).toBe('Claude wants to run');
    expect(asksText(permission, 'Claude', true)).toBe('Claude wanted to run');
  });

  it('says what a session asks where it is answered in the terminal', () => {
    expect(permissionOf(need('permission:s1:'))).toBeNull();
    expect(asksText(need('permission:s1:'), 'Codex', false)).toBe('Codex asks for a permission');
    expect(asksText(need('question:s1:q'), 'Codex', false)).toBe('Codex asks');
    expect(asksText(need('plan:s1:'), 'Claude', false)).toBe('Claude wants you to approve its plan');
    expect(kindOf(need('factory-job-1'))).toBe('other');
  });
});
