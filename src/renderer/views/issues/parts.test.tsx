// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces of the Issues view: icons, labels, the three states, the empty and reading lines, and the line over the view.
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { domHtml } from '../../../../testing/issues-kit';
import { PICONS } from '../../ui/icons';
import { Empty, Icon, Label, NoticeLine, Reading, StateBadge, Svg, stateMark } from './parts';
import { instance } from '../../../../testing/must';

describe('Svg and Icon', () => {
  test('Svg puts the markup in a hidden span of the given class', () => {
    const { container } = render(<Svg className="iss-icon x" html="<svg data-t='1'></svg>" />);
    const span = instance(container.firstElementChild, HTMLElement);
    expect(span.className).toBe('iss-icon x');
    expect(span.getAttribute('aria-hidden')).toBe('true');
    expect(span.querySelector('svg[data-t="1"]')).not.toBeNull();
  });

  test('Icon draws a pictogram at 13 pixels unless told another size', () => {
    const { container, rerender } = render(<Icon name="gear" />);
    expect(container.firstElementChild?.innerHTML).toBe(domHtml(PICONS.gear(13)));
    rerender(<Icon name="gear" size={9} />);
    expect(container.firstElementChild?.innerHTML).toBe(domHtml(PICONS.gear(9)));
  });
});

describe('Label', () => {
  test('wears its own colours and shows its description as the title', () => {
    render(<Label label={{ name: 'bug', color: 'd73a4a', description: 'Something is broken' }} />);
    const label = screen.getByText('bug');
    expect(label.className).toBe('pr-label');
    expect(label.title).toBe('Something is broken');
  });

  test('without a colour or a description it takes the grey and its name as the title', () => {
    render(<Label label={{ name: 'plain', color: null }} />);
    expect(screen.getByText('plain').title).toBe('plain');
  });
});

describe('the state of an issue', () => {
  test.each([
    [{ state: 'OPEN', stateReason: null }, 'open', 'Open'],
    [{ state: 'CLOSED', stateReason: 'COMPLETED' }, 'merged', 'Closed'],
    [{ state: 'CLOSED', stateReason: null }, 'merged', 'Closed'],
    [{ state: 'CLOSED', stateReason: 'NOT_PLANNED' }, 'draft', 'Closed as not planned'],
  ])('%j is %s, in words "%s"', (issue, tone, words) => {
    const mark = stateMark(issue);
    expect(mark.tone).toBe(tone);
    expect(mark.words).toBe(words);
    expect(mark.icon).toContain('<svg');
    const { container } = render(<StateBadge issue={issue} />);
    expect(container.firstElementChild?.className).toBe(`iss-state iss-state--${tone}`);
    expect(container.textContent).toBe(words);
    expect(container.querySelector('svg')).not.toBeNull();
  });
});

describe('Empty and Reading', () => {
  test('Empty has a title and what goes under it', () => {
    const { container } = render(
      <Empty title="Nothing here">
        Some <b>words</b>
      </Empty>,
    );
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('Nothing here');
    expect(container.textContent).toBe('Nothing hereSome words');
  });

  test('Empty may have nothing under its title', () => {
    const { container } = render(<Empty title="Alone" />);
    expect(container.textContent).toBe('Alone');
  });

  test('Reading says what is being read', () => {
    render(<Reading what="the issue" />);
    expect(screen.getByText('Reading the issue…')).toBeInTheDocument();
  });
});

describe('NoticeLine', () => {
  test('is nothing without a notice', () => {
    const { container } = render(<NoticeLine notice={null} onClose={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  test('a change on its way shows a spinner and cannot be dismissed', () => {
    const { container } = render(<NoticeLine notice={{ kind: 'busy', text: 'Saving…' }} onClose={() => {}} />);
    expect(container.querySelector('.wt-notice--busy')).not.toBeNull();
    expect(container.querySelector('.git-loading-dot')).not.toBeNull();
    expect(screen.getByText('Saving…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
  });

  test.each(['ok', 'error'] as const)('%s has Dismiss, which closes it', (kind) => {
    const onClose = vi.fn();
    const { container } = render(<NoticeLine notice={{ kind, text: 'Done' }} onClose={onClose} />);
    expect(container.querySelector(`.wt-notice--${kind}`)).not.toBeNull();
    expect(container.querySelector('.git-loading-dot')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
