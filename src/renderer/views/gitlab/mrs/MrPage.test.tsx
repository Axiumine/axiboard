// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's page: while it is read, when it could not be, the tab on show, and its top line.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { FULL, PATH, commit, file, head, makeCtl, pipeline, renderLive, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { MrsController } from './controller';
import * as controller from './mr-controller';
import { MrPage } from './MrPage';
import { unchecked } from '../../../../../testing/stand-in';

beforeEach(() => {
  setUpWorld();
});
afterEach(() => {
  tearDownWorld();
  vi.restoreAllMocks();
});

const source = { project: { id: 'p1' }, repoPath: PATH, host: 'gitlab.com', fullPath: FULL };

function draw(prepare: (ctl: MrsController) => void = () => {}) {
  const { ctl, data } = makeCtl();
  prepare(ctl);
  const go = vi.spyOn(ctl, 'go').mockImplementation(() => {});
  const refresh = vi.spyOn(ctl, 'refresh').mockImplementation(() => {});
  const view = renderLive(ctl, () => <MrPage ctl={ctl} data={data} source={source} iid={12} />);
  return { ...view, ctl, go, refresh, pick: (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector)) };
}

describe('before there is a page', () => {
  test('says it is reading', () => {
    expect(draw().container.textContent).toContain('Reading the merge request…');
  });

  test('a failure says why, and Try again reads it again', () => {
    const load = vi.spyOn(controller, 'loadMr').mockResolvedValue(undefined);
    const { pick, ctl } = draw((c) => {
      c.detailOf(12).error = 'Gone';
    });
    expect(pick('.git-empty-title').textContent).toBe('Could not read the merge request');
    fireEvent.click(pick('#mr-retry'));
    expect(load).toHaveBeenCalledWith(ctl, 12);
  });
});

describe('with the page read', () => {
  test('draws its head and the overview', () => {
    const { container } = draw((c) => {
      c.detailOf(12).head = head();
    });
    expect(container.querySelector('.iss-header')).not.toBeNull();
    expect(container.querySelector('.pr-tab-body .pr-conv')).not.toBeNull();
    expect(container.querySelector('.is-error')).toBeNull();
  });

  test.each([
    [
      'commits',
      (c: MrsController) => {
        c.detailOf(12).commits.data = [commit('aaaa1111')];
      },
      '.pr-commits',
    ],
    [
      'changes',
      (c: MrsController) => {
        c.detailOf(12).changes.data = [file('a.go')];
      },
      '.pr-files',
    ],
    [
      'pipelines',
      (c: MrsController) => {
        c.detailOf(12).pipelines.data = [pipeline(1)];
      },
      '.pr-checks',
    ],
  ] as const)('the %s tab draws its part', (tab, fill, selector) => {
    const { container } = draw((c) => {
      c.detailOf(12).head = head();
      c.detailOf(12).tab = tab;
      fill(c);
    });
    expect(container.querySelector(`.pr-tab-body ${selector}`)).not.toBeNull();
  });

  test('an error of a later read shows over the tab', () => {
    const { pick } = draw((c) => {
      Object.assign(c.detailOf(12), { head: head(), error: 'Slow' });
    });
    expect(pick('.is-error').textContent).toBe('Slow');
  });
});

describe('the top line', () => {
  test('Back shows the list, Refresh reads again and is off while it reads', () => {
    const { pick, go, refresh } = draw();
    fireEvent.click(pick('#mr-back'));
    expect(go).toHaveBeenCalledWith({ kind: 'list' });
    fireEvent.click(pick('#mr-refresh'));
    expect(refresh).toHaveBeenCalled();
    expect(unchecked<HTMLButtonElement>(pick('#mr-refresh')).disabled).toBe(false);
    expect(
      unchecked<HTMLButtonElement>(
        draw((c) => {
          c.detailOf(12).loading = true;
        }).pick('#mr-refresh'),
      ).disabled,
    ).toBe(true);
  });

  test('the line over the page shows a notice, and Dismiss clears it', () => {
    const { container, ctl } = draw();
    act(() => {
      ctl.notice({ kind: 'ok', text: 'Saved' });
    });
    expect(container.querySelector('.wt-notice--ok')?.textContent).toContain('Saved');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(ctl.data.notice).toBeNull();
  });
});
