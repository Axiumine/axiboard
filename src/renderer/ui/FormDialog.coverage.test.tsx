// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// <FormDialog> and <ConfirmDestructive> where the golden test stops: Escape and Cancel while busy, a dialog that was already
// cancelled, errors that carry no message, and an answer given twice.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ConfirmDestructive, FormDialog } from './FormDialog';

afterEach(() => {
  cleanup();
});

const primary = () => screen.getByRole('button', { name: 'OK' });
const cancelButton = () => screen.getByRole('button', { name: 'Cancel' });

/** Runs `fn` and lets the promises it started finish. */
async function settled(fn: () => void): Promise<void> {
  await act(async () => {
    fn();
    await Promise.resolve();
  });
}

describe('<FormDialog>', () => {
  test('Cancel and Escape cancel it once, and a dialog already cancelled hears nothing more', () => {
    const onCancel = vi.fn();
    render(
      <FormDialog title="T" onCancel={onCancel}>
        <input />
      </FormDialog>,
    );
    fireEvent.click(cancelButton());
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.keyDown(document, { key: 'Enter' });
    fireEvent.click(cancelButton());
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  test('while the action runs Escape and Cancel do nothing, unless there is a busy cancel', async () => {
    let finish!: () => void;
    const onCancel = vi.fn();
    render(
      <FormDialog
        title="T"
        onCancel={onCancel}
        onSubmit={() =>
          new Promise<void>((resolve) => {
            finish = resolve;
          })
        }
      >
        <input />
      </FormDialog>,
    );
    await settled(() => fireEvent.click(primary()));
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true');
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.keyDown(document, { key: 'a' });
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(cancelButton()).toBeDisabled();
    expect(onCancel).not.toHaveBeenCalled();
    await settled(() => finish());
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'false');
  });

  test('a busy cancel keeps the Cancel button on and answers Escape and a click', async () => {
    let finish!: () => void;
    const onBusyCancel = vi.fn();
    render(
      <FormDialog
        title="T"
        onCancel={() => {}}
        onBusyCancel={onBusyCancel}
        onSubmit={() =>
          new Promise<void>((resolve) => {
            finish = resolve;
          })
        }
      >
        <input />
      </FormDialog>,
    );
    await settled(() => fireEvent.click(primary()));
    expect(cancelButton()).not.toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(cancelButton());
    expect(onBusyCancel).toHaveBeenCalledTimes(2);
    await settled(() => finish());
  });

  test.each([
    ['a message', new Error('Nope'), 'Nope'],
    ['no message', new Error(''), 'Error'],
    ['a string', 'plain', 'plain'],
    ['nothing', null, 'null'],
  ])('a submit that throws %s shows %s and enables the dialog again', async (_name, thrown, shown) => {
    const onIdle = vi.fn();
    const onSubmit = () => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- the dialog must cope with whatever a caller throws
      throw thrown;
    };
    render(
      <FormDialog title="T" onCancel={() => {}} onSubmit={onSubmit} onIdle={onIdle}>
        <input />
      </FormDialog>,
    );
    await settled(() => fireEvent.click(primary()));
    expect(screen.getByRole('alert')).toHaveTextContent(shown);
    expect(screen.getByRole('alert')).not.toHaveAttribute('hidden');
    expect(primary()).not.toBeDisabled();
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  test('a dialog closed while its action runs shows no error and does not go idle', async () => {
    let fail!: (error: Error) => void;
    const onIdle = vi.fn();
    const view = render(
      <FormDialog
        title="T"
        onCancel={() => {}}
        onIdle={onIdle}
        onSubmit={() =>
          new Promise<void>((_resolve, reject) => {
            fail = reject;
          })
        }
      >
        <input />
      </FormDialog>,
    );
    await settled(() => fireEvent.click(primary()));
    view.unmount();
    await settled(() => fail(new Error('late')));
    expect(onIdle).not.toHaveBeenCalled();
  });

  test('Enter submits, and canSubmit or a missing onSubmit stops it; a modifier is needed when asked', async () => {
    const onSubmit = vi.fn();
    let allowed = false;
    const view = render(
      <FormDialog title="T" onCancel={() => {}} onSubmit={onSubmit} canSubmit={() => allowed} modifierEnterOnly>
        <input />
      </FormDialog>,
    );
    await settled(() => fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true }));
    expect(onSubmit).not.toHaveBeenCalled();
    allowed = true;
    await settled(() => fireEvent.keyDown(document, { key: 'Enter' }));
    expect(onSubmit).not.toHaveBeenCalled();
    await settled(() => fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    view.unmount();
    render(
      <FormDialog title="T" onCancel={() => {}}>
        <input />
      </FormDialog>,
    );
    await settled(() => fireEvent.click(primary()));
    expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-busy');
  });

  test('a primary button that is off says so and stays where Tab finds it', () => {
    const { rerender } = render(<FormDialog title="T" onCancel={() => {}} isPrimaryOff />);
    expect(primary()).toHaveAttribute('aria-disabled', 'true');
    expect(primary()).toBeEnabled();
    rerender(<FormDialog title="T" onCancel={() => {}} isPrimaryOff={false} />);
    expect(primary()).not.toHaveAttribute('aria-disabled');
  });

  test('the focus that a busy dialog takes from its button comes back when the action is refused', async () => {
    // A browser moves the focus to the page when the button that has it goes off; here a field that goes away does.
    const refused = vi.fn(() => {
      const field = document.body.appendChild(document.createElement('input'));
      field.focus();
      field.remove();
      return Promise.reject(new Error('No'));
    });
    render(<FormDialog title="T" onCancel={() => {}} onSubmit={refused} />);
    primary().focus();
    await settled(() => fireEvent.click(primary()));
    expect(screen.getByRole('alert')).toHaveTextContent('No');
    expect(primary()).toHaveFocus();
  });

  test('a focus that went somewhere else in the dialog meanwhile stays there', async () => {
    render(
      <FormDialog title="T" onCancel={() => {}} onSubmit={() => screen.getByRole('link').focus()}>
        <a href="#there">there</a>
      </FormDialog>,
    );
    primary().focus();
    await settled(() => fireEvent.click(primary()));
    expect(screen.getByRole('link')).toHaveFocus();
  });

  test('a body of HTML, a class, a single button and a danger primary', () => {
    render(<FormDialog title="T" bodyHtml="<p id='raw'>raw</p>" className="pr-dialog" onCancel={() => {}} singleButton primaryDanger primaryLabel="Delete" cancelLabel="No" />);
    expect(document.getElementById('raw')).not.toBeNull();
    expect(screen.getByRole('dialog')).toHaveClass('add-project-dialog', 'gg-dialog', 'pr-dialog');
    expect(screen.queryByRole('button', { name: 'No' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass('gg-dialog-primary-danger');
  });

  test('takes the focus on what the selector names', () => {
    render(
      <FormDialog title="T" onCancel={() => {}} focusSelector="#second">
        <input id="first" />
        <input id="second" defaultValue="abc" />
      </FormDialog>,
    );
    expect(document.activeElement).toBe(document.getElementById('second'));
  });

  test('a body with nothing to focus takes no focus', () => {
    render(
      <FormDialog title="T" onCancel={() => {}} focusSelector="#nothing">
        <span>text</span>
      </FormDialog>,
    );
    expect(document.activeElement).toBe(document.body);
  });
});

describe('<ConfirmDestructive>', () => {
  test('Cancel, Continue and Escape answer, and the first answer is the only one', () => {
    const onResult = vi.fn();
    render(<ConfirmDestructive message="Remove it?" onResult={onResult} />);
    expect(screen.getByText('Remove it?')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.keyDown(document, { key: 'x' });
    expect(onResult).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith(false);
  });

  test('Continue answers true, Escape answers false', () => {
    const onResult = vi.fn();
    const view = render(<ConfirmDestructive message="Go?" onResult={onResult} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onResult).toHaveBeenLastCalledWith(true);
    view.unmount();
    const again = vi.fn();
    render(<ConfirmDestructive message="Go?" onResult={again} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(again).toHaveBeenCalledWith(false);
  });
});
