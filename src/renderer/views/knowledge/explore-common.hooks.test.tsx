// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page hooks of the Node Knowledge views (explore-common.tsx): what is made while the page is drawn is let go
// when it goes, and stays when React only mounts the page twice.
import { cleanup, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { useWhileDrawn } from './explore-common';

afterEach(cleanup);

/** A page that makes one thing while it is drawn: `made` counts them, `undone` what was let go. */
function pageOf(made: () => (() => void) | undefined) {
  return function Page({ tick }: Readonly<{ tick: number }>) {
    useWhileDrawn(made);
    return <p>{tick}</p>;
  };
}

describe('useWhileDrawn', () => {
  test('makes once, however often the page is drawn, and lets go of it when the page goes', async () => {
    const undone = vi.fn<() => void>();
    const made = vi.fn(() => undone);
    const Page = pageOf(made);
    const view = render(<Page tick={1} />);
    view.rerender(<Page tick={2} />);
    expect(made).toHaveBeenCalledTimes(1);
    view.unmount();
    await Promise.resolve();
    expect(undone).toHaveBeenCalledTimes(1);
  });

  test('keeps what it made when React mounts the page twice, and lets it go when the page goes', async () => {
    const undone = vi.fn<() => void>();
    const made = vi.fn(() => undone);
    const Page = pageOf(made);
    const view = render(
      <StrictMode>
        <Page tick={1} />
      </StrictMode>,
    );
    await Promise.resolve();
    expect([made.mock.calls.length, undone.mock.calls.length]).toEqual([1, 0]);
    view.unmount();
    await Promise.resolve();
    expect(undone).toHaveBeenCalledTimes(1);
  });

  test('takes nothing from a page that made nothing to let go', async () => {
    const view = render(<StrictMode>{createPage()}</StrictMode>);
    view.unmount();
    await Promise.resolve();
    expect(view.container.textContent).toBe('');
  });
});

function createPage() {
  const Page = pageOf(() => undefined);
  return <Page tick={0} />;
}
