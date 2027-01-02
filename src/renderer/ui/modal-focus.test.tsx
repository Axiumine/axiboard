// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The focus of a modal dialog: it goes in when the dialog opens, Tab never leaves the dialog on top, and it returns to
// what opened it.
import { act } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { openInBody } from '../views/dialogs/open-in-body';
import { FormDialog } from './FormDialog';
import { holdFocus, keepTab } from './modal-focus';
import { must } from '../../../testing/must';

const byId = (id: string): HTMLElement => must(document.getElementById(id), id);
const focused = (): string => (document.activeElement === document.body ? 'body' : (document.activeElement?.id ?? ''));
function tab(shiftKey = false): boolean {
  const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event.defaultPrevented;
}
function page(inner: string): HTMLElement {
  document.body.innerHTML = '<button id="opener">open</button><div id="dialog"></div>';
  byId('dialog').append(...new DOMParser().parseFromString(inner, 'text/html').body.childNodes);
  return byId('dialog');
}
const releases: (() => void)[] = [];
const hold = (dialog: HTMLElement, opener: Element | null): (() => void) => {
  const release = holdFocus(dialog, opener);
  releases.push(release);
  return release;
};
const release = (): void => releases.pop()?.();

afterEach(() => {
  while (releases.length) release();
  document.body.innerHTML = '';
});

describe('holding the focus in a dialog', () => {
  test('goes to the first field, even after a button, and back to what opened it', () => {
    const dialog = page('<button id="ok">ok</button><input id="field" />');
    byId('opener').focus();
    hold(dialog, byId('opener'));
    expect(focused()).toBe('field');
    release();
    expect(focused()).toBe('opener');
  });

  test('with no field goes to the first button, with neither to the dialog itself', () => {
    hold(page('<button disabled>no</button><button id="ok">ok</button>'), null);
    expect(focused()).toBe('ok');
    release();
    hold(page('<p>Reading…</p>'), null);
    expect(focused()).toBe('dialog');
  });

  test('the title of a closed text is a stop of Tab too, when it comes before every button', () => {
    const dialog = page('<details><summary id="text">a.md</summary></details><button id="cancel">cancel</button><button id="ok">ok</button>');
    hold(dialog, null);
    expect(focused()).toBe('cancel');
    expect(tab(true)).toBe(false);
    byId('ok').focus();
    tab();
    expect(focused()).toBe('text');
    tab(true);
    expect(focused()).toBe('ok');
  });

  test('a focus the dialog already placed is kept, and an opener that is gone is not focused', () => {
    const dialog = page('<input id="first" /><input id="second" />');
    byId('second').focus();
    const opener = byId('opener');
    hold(dialog, opener);
    expect(focused()).toBe('second');
    opener.remove();
    release();
    expect(focused()).toBe('second');
  });

  test('Tab at the last control goes to the first and Shift+Tab the other way; between them the browser moves', () => {
    hold(page('<input id="first" /><input id="middle" /><button id="last">ok</button>'), null);
    expect(tab(true)).toBe(true);
    expect(focused()).toBe('last');
    expect(tab()).toBe(true);
    expect(focused()).toBe('first');
    byId('middle').focus();
    expect(tab()).toBe(false);
    expect(tab(true)).toBe(false);
    byId('opener').focus();
    expect(tab()).toBe(true);
    expect(focused()).toBe('first');
  });

  test('only the dialog on top keeps Tab, and the one under it takes over when that closes', () => {
    document.body.innerHTML = '<div id="under"><input id="a" /></div><div id="over"><input id="b" /></div>';
    hold(byId('under'), null);
    hold(byId('over'), null);
    byId('b').focus();
    tab();
    expect(focused()).toBe('b');
    release();
    byId('b').focus();
    tab();
    expect(focused()).toBe('a');
  });

  test('a dialog with nothing to focus lets Tab be', () => {
    const dialog = page('<p>text</p>');
    let prevented = false;
    keepTab(dialog, {
      preventDefault: () => {
        prevented = true;
      },
    });
    expect(prevented).toBe(false);
  });
});

describe('a dialog put in the body', () => {
  test('that holds the focus takes it and gives it back once, however often it is closed', () => {
    document.body.innerHTML = '<button id="opener">open</button>';
    byId('opener').focus();
    let close = (): void => {};
    act(() => {
      close = openInBody(
        () => (
          <div role="dialog">
            <input id="inside" />
          </div>
        ),
        { holdsFocus: true },
      );
    });
    expect(focused()).toBe('inside');
    act(() => close());
    expect(focused()).toBe('opener');
    act(() => close());
    expect(document.getElementById('inside')).toBeNull();
  });

  test('a dialog that a portal puts beside its container is held too, and gives the focus to the opener it was told of', () => {
    document.body.innerHTML = '<div role="dialog"><button>older</button></div><button id="more">more</button>';
    let close = (): void => {};
    act(() => {
      close = openInBody(() => <FormDialog title="Share" onCancel={() => {}} />, { holdsFocus: true, opener: byId('more') });
    });
    expect(document.activeElement).toHaveTextContent('Cancel');
    tab(true);
    expect(document.activeElement).toHaveTextContent('OK');
    act(() => close());
    expect(focused()).toBe('more');
  });

  test('with no dialog in it, or not asked to, leaves the focus where it is', () => {
    document.body.innerHTML = '<button id="opener">open</button>';
    byId('opener').focus();
    act(() => {
      openInBody(() => <input id="plain" />, { holdsFocus: true });
      openInBody(() => (
        <div role="dialog">
          <input />
        </div>
      ));
    });
    expect(focused()).toBe('opener');
  });
});
