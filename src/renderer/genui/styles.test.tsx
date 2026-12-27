// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// OpenUI's stylesheet link: linked once, and the UI never waits for it for long.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nth } from '../../../testing/nth';
import { instance } from '../../../testing/must';

const LINK = 'genui-openui-styles';

/** A fresh copy of the module: its `pending` promise is module state. */
async function freshStyles(): Promise<typeof import('./styles')> {
  vi.resetModules();
  return import('./styles');
}

const links = () => document.head.querySelectorAll(`link#${LINK}`);

beforeEach(() => {
  document.getElementById(LINK)?.remove();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.getElementById(LINK)?.remove();
});

describe('loadOpenUiStyles', () => {
  it('links openui.css beside the page and resolves when it has loaded; one call, one link', async () => {
    const { loadOpenUiStyles } = await freshStyles();
    const first = loadOpenUiStyles();
    expect(loadOpenUiStyles()).toBe(first);
    expect(links()).toHaveLength(1);
    const link = instance(links()[0], HTMLLinkElement);
    expect(link.rel).toBe('stylesheet');
    expect(link.href).toBe(new URL('openui.css', document.baseURI).href);
    link.dispatchEvent(new Event('load'));
    await expect(first).resolves.toBeUndefined();
  });

  it('resolves, with a warning, when the sheet fails to load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { loadOpenUiStyles } = await freshStyles();
    const done = loadOpenUiStyles();
    nth(links(), 0).dispatchEvent(new Event('error'));
    await expect(done).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith('[genui] openui.css did not load');
  });

  it('stops waiting after 1.5 s for a sheet that neither loads nor fails', async () => {
    vi.useFakeTimers();
    const { loadOpenUiStyles } = await freshStyles();
    let settled = false;
    void loadOpenUiStyles().then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(1499);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
  });

  it('adds no second link when the page already has one', async () => {
    const existing = document.createElement('link');
    existing.id = LINK;
    document.head.appendChild(existing);
    const { loadOpenUiStyles } = await freshStyles();
    await expect(loadOpenUiStyles()).resolves.toBeUndefined();
    expect(links()).toHaveLength(1);
    expect(links()[0]).toBe(existing);
  });

  it('resolves, with a warning, when the link cannot be added', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const boom = new Error('no head');
    vi.spyOn(document.head, 'appendChild').mockImplementation(() => {
      throw boom;
    });
    vi.useFakeTimers();
    const { loadOpenUiStyles } = await freshStyles();
    await expect(loadOpenUiStyles()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith('[genui] openui.css not linked', boom);
  });
});
