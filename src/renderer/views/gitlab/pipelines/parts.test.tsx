// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces the pages share: states, the failure block, the head of a page, the pager, links that open on GitLab.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ann, nth, setUpApi, tearDownApi } from '../../../../../testing/pipelines-kit';
import type { Api } from '../../../../../testing/pipelines-kit';
import { Dotted, ErrorBlock, Loading, OpenOnGitlab, PageHead, Pager, Status, Who, openOutside } from './parts';

let api: Api;
beforeEach(() => {
  api = setUpApi();
});
afterEach(tearDownApi);

describe('what a read shows', () => {
  test('a state has its icon and words, and the loading line says what is read', () => {
    const { container } = render(
      <>
        <Status status="failed" />
        <Status status="failed" allowFailure />
        <Loading text="Reading x…" />
      </>,
    );
    const icons = container.querySelectorAll('.act-state');
    expect([nth([...icons], 0).getAttribute('aria-label'), nth([...icons], 1).getAttribute('aria-label')]).toEqual(['failed', 'failed, and allowed to fail']);
    expect(container.querySelector('.git-loading')?.textContent).toBe('Reading x…');
  });

  test('a failure has the title of its code, or says what could not be read, and tries again', () => {
    const retry = vi.fn();
    const { container, rerender } = render(<ErrorBlock error="Sign in first." code="glab-auth" what="The pipelines" onRetry={retry} />);
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('Sign in to GitLab');
    fireEvent.click(screen.getByText('Try again'));
    expect(retry).toHaveBeenCalledTimes(1);
    rerender(<ErrorBlock error="Odd." code="weird" what="The pipelines" onRetry={retry} />);
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('The pipelines could not be read');
    rerender(<ErrorBlock error="Odd." code={null} what="The job" onRetry={retry} />);
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('The job could not be read');
  });
});

describe('links and heads', () => {
  test('an address opens in the browser, and nothing opens for none', () => {
    openOutside('https://gitlab.com/x');
    openOutside(null);
    expect(api.openExternal).toHaveBeenCalledTimes(1);
    const { container, rerender } = render(<OpenOnGitlab url="https://gitlab.com/y" />);
    fireEvent.click(screen.getByLabelText('Open on GitLab'));
    expect(api.openExternal).toHaveBeenLastCalledWith('https://gitlab.com/y');
    rerender(<OpenOnGitlab url={null} />);
    expect(container.innerHTML).toBe('');
  });

  test('a head has what it is given and nothing else', () => {
    const back = vi.fn();
    const { container, rerender } = render(
      <PageHead title="Pipeline" sub="running" icon={<b>icon</b>} onBack={back}>
        <button type="button">Act</button>
      </PageHead>,
    );
    expect(container.textContent).toBe('iconPipelinerunningAct');
    fireEvent.click(screen.getByLabelText('Back'));
    expect(back).toHaveBeenCalledTimes(1);
    rerender(<PageHead title="Pipeline" />);
    expect(container.querySelector('.act-back')).toBeNull();
    expect(container.querySelector('.act-subtle')).toBeNull();
  });

  test('the person who started something, and the parts of a line', () => {
    const { container, rerender } = render(<Who person={ann} />);
    expect(container.querySelector('span')?.getAttribute('title')).toBe('@ann');
    rerender(<Who person={null} />);
    expect(container.innerHTML).toBe('');
    rerender(<Dotted parts={['a', null, false, undefined, '', 'b']} />);
    expect(container.textContent).toBe('a · b');
  });
});

describe('the pager', () => {
  test('a single page has none; the first page of several only goes on; a middle page goes both ways; the last only back', () => {
    const go = vi.fn();
    const { container, rerender } = render(<Pager page={1} nextPage={null} onPage={go} />);
    expect(container.innerHTML).toBe('');
    rerender(<Pager page={1} nextPage={2} onPage={go} />);
    expect(screen.getByText('Previous')).toBeDisabled();
    fireEvent.click(screen.getByText('Next'));
    expect(go).toHaveBeenLastCalledWith(2);
    rerender(<Pager page={3} nextPage={4} onPage={go} />);
    fireEvent.click(screen.getByText('Previous'));
    expect(go).toHaveBeenLastCalledWith(2);
    rerender(<Pager page={4} nextPage={null} onPage={go} />);
    expect(screen.getByText('Next')).toBeDisabled();
    expect(screen.getByText('Page 4')).toBeTruthy();
  });
});
