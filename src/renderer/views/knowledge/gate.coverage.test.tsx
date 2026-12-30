// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the Node Knowledge tab is not usable yet (gate.tsx) for the answers its golden does not draw: a status with no
// binary section, a download at a step nobody named, an engine that stopped without saying why, a status with no
// settings.
import { render } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { knGate } from './gate';
import { knState } from './state';
import type { KnStatus } from './state';
import { BIN, knowledgeHarness, project, ready } from './knowledge.scenarios';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

knowledgeHarness();

/** The gate page for a status, as markup under a container. */
function gate(status: KnStatus | null, folder: string | null = '/work/api'): HTMLElement | null {
  const proj = project();
  const s = knState(proj);
  s.status = status;
  const page = knGate(proj, s, folder, document.createElement('div'));
  return page ? render(page).container : null;
}

describe('the gate', () => {
  test('a status that has no binary section is a program that was not found', () => {
    const page = gate({});
    expect(page?.querySelector('.kn-notice-title')?.textContent).toBe('Node Knowledge needs codebase-memory-mcp');
    expect(page?.querySelector('[data-kn-act="download"]')).toBeNull();
    expect(page?.querySelector('[data-kn-act="pick-binary"]')).not.toBeNull();
  });

  test('a download at a step nobody named says it is working', () => {
    const page = gate({ binary: { canDownload: true, pinned: '0.12.1', installDir: '/h/bin', download: { step: 'unpack' } } });
    expect(page?.querySelector('.kn-notice-step')?.textContent).toBe('Working…');
    expect(page?.querySelector('[data-kn-act="download"]')).toBeNull();
    const known = gate({ binary: { canDownload: true, pinned: '0.12.1', download: { step: 'verify' } } });
    expect(known?.querySelector('.kn-notice-step')?.textContent).toBe('Checking the download…');
  });

  test('an engine that keeps stopping, with or without a reason', () => {
    const withReason = gate({ binary: BIN, client: { halted: true, error: 'exit 1' } });
    expect(withReason?.querySelector('.kn-notice-text')?.textContent).toBe('exit 1');
    expect(gate({ binary: BIN, client: { halted: true } })?.querySelector('.kn-notice-text')).toBeNull();
  });

  test('a folder with no graph offers the full mode when the settings do not say another', () => {
    const page = gate({ binary: BIN, folders: [{ path: '/work/api', indexed: false }] });
    expect(page?.querySelector<HTMLSelectElement>('[data-kn-field="mode"]')?.value).toBe('full');
    const moderate = gate({ binary: BIN, settings: { mode: 'fast' }, folders: [{ path: '/work/api', indexed: false }] });
    expect(moderate?.querySelector<HTMLSelectElement>('[data-kn-field="mode"]')?.value).toBe('fast');
  });

  test("an indexed folder is the view's to draw", () => {
    expect(gate({ binary: BIN, folders: [ready('/work/api', 'api')] })).toBeNull();
  });
});
