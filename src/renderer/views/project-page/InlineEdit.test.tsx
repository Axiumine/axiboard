// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of a plan line and its in-place edit: the double-click opens the field, Enter saves (by id through the plan ops,
// by line through edit-plan-item), Escape or leaving the field puts the text back, an error keeps the field, and the
// "What needs doing?" field of a new todo.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';

const h = vi.hoisted(() => ({
  alerts: [] as unknown[],
  changePlan: vi.fn<(project: unknown, ops: unknown[]) => Promise<string | null>>(),
}));

vi.mock('./plan-model', () => ({ changePlan: h.changePlan }));
vi.mock('../../ui/overlay-target', () => ({
  alertOnTarget: (message: unknown) => {
    h.alerts.push(message);
  },
}));
vi.mock('./tabs-calls', async () => {
  const { editItemInline } = await import('./InlineEdit');
  return { own: { editItemInline: (...args: Parameters<typeof editItemInline>) => editItemInline(...args) } };
});

import { EditableText, TodoInput, editItemInline } from './InlineEdit';
import type { PlanItem } from './plan-model';
import type { ShellProject } from './shell-state';
import { must, pick, pickOf } from '../../../../testing/dom-query';
import { partly } from '../../../../testing/stand-in';

const project = partly<ShellProject>({ id: 'p1', name: 'Alpha' });
const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

let api: { editPlanItem: Mock };
beforeEach(() => {
  h.alerts = [];
  h.changePlan.mockReset();
  api = { editPlanItem: vi.fn() };
  window.api = partly<typeof window.api>(api);
});
afterEach(() => {
  Reflect.deleteProperty(window, 'api');
});

function open(item: PlanItem, afterSave?: () => unknown): { view: ReturnType<typeof render>; field(): HTMLInputElement } {
  const view = render(
    <div id="row">
      <EditableText project={project} kind="todos" item={item} {...(afterSave ? { afterSave } : {})} />
    </div>,
  );
  fireEvent.doubleClick(pick(view.container, '.ws-todo-text'));
  return { view, field: () => pickOf(view.container, '.ws-todo-edit', HTMLInputElement) };
}

describe('EditableText', () => {
  test('a span with the text and a hint, which a double-click turns into a selected field with the text', () => {
    const item: PlanItem = { id: 'e1', line: 3, text: 'Write tests', done: false };
    const { view, field } = open(item);
    expect(view.container.querySelector('.ws-todo-text')).toBeNull();
    expect(field().value).toBe('Write tests');
    expect(document.activeElement).toBe(field());
  });

  test('the span has the title, the class it is given, and a read only one has neither the title nor the edit', () => {
    const item: PlanItem = { line: 1, text: 'Plain', done: false };
    const view = render(<EditableText project={project} kind="plan" item={item} className="mine" noDoubleClick />);
    const span = pick(view.container, 'span');
    expect(span.className).toBe('mine');
    expect(span.hasAttribute('title')).toBe(false);
    fireEvent.doubleClick(span);
    expect(view.container.querySelector('input')).toBeNull();
    view.rerender(<EditableText project={project} kind="plan" item={item} />);
    expect(pick(view.container, 'span').title).toBe('Double-click to edit');
  });

  test('editItemInline opens the field of a span React drew, and does nothing for a row that has one', () => {
    const item: PlanItem = { id: 'e1', line: 3, text: 'Write tests', done: false };
    const view = render(
      <div>
        <EditableText project={project} kind="todos" item={item} />
      </div>,
    );
    const span = pick(view.container, '.ws-todo-text');
    editItemInline({ project, kind: 'todos', item }, span);
    expect(view.container.querySelector('.ws-todo-edit')).not.toBeNull();
    // A stray span with the field beside it: nothing happens.
    const wrap = document.createElement('div');
    wrap.innerHTML = '<span class="ws-todo-text"></span><input class="ws-todo-edit">';
    expect(() => editItemInline({ project, kind: 'todos', item }, must(wrap.firstElementChild))).not.toThrow();
    // A span React did not draw has no editor.
    const stray = document.createElement('span');
    expect(() => editItemInline({ project, kind: 'todos', item }, stray)).not.toThrow();
  });

  test('Enter saves an entry with an id through the plan ops, keeps the new text and runs afterSave', async () => {
    h.changePlan.mockResolvedValue(null);
    const after = vi.fn();
    const item: PlanItem = { id: 'e1', line: 3, text: 'Write tests', done: false };
    const { view, field } = open(item, after);
    field().value = '  Write more tests  ';
    fireEvent.keyDown(field(), { key: 'Enter' });
    await flush();
    expect(h.changePlan).toHaveBeenCalledWith(project, [{ op: 'set_text', id: 'e1', text: 'Write more tests' }]);
    expect(item.text).toBe('Write more tests');
    expect(after).toHaveBeenCalledTimes(1);
    expect(view.container.querySelector('.ws-todo-edit')).toBeNull();
    expect(view.container.querySelector('.ws-todo-text')?.textContent).toBe('Write more tests');
  });

  test('an entry without an id is saved by its line through edit-plan-item', async () => {
    api.editPlanItem.mockResolvedValue({});
    const item: PlanItem = { line: 7, text: 'Old', done: false };
    const { field } = open(item);
    field().value = 'New';
    fireEvent.keyDown(field(), { key: 'Enter' });
    await flush();
    expect(api.editPlanItem).toHaveBeenCalledWith('p1', 'todos', 7, 'New');
    expect(item.text).toBe('New');
  });

  test('edit-plan-item answering nothing is a save too', async () => {
    api.editPlanItem.mockResolvedValue(undefined);
    const item: PlanItem = { line: 7, text: 'Old', done: false };
    const { field } = open(item);
    field().value = 'New';
    fireEvent.keyDown(field(), { key: 'Enter' });
    await flush();
    expect(item.text).toBe('New');
  });

  test('an error is shown, the field stays, takes the focus again and can be edited', async () => {
    h.changePlan.mockResolvedValue('The plan changed.');
    const item: PlanItem = { id: 'e1', line: 3, text: 'Write tests', done: false };
    const { field } = open(item);
    field().value = 'Other';
    fireEvent.keyDown(field(), { key: 'Enter' });
    await flush();
    expect(h.alerts).toEqual(['The plan changed.']);
    expect(item.text).toBe('Write tests');
    expect(field()).not.toBeNull();
    expect(field().disabled).toBe(false);
    expect(document.activeElement).toBe(field());
  });

  test('an empty text or the same text puts the span back without a call', () => {
    const item: PlanItem = { id: 'e1', line: 3, text: 'Same', done: false };
    const first = open(item);
    first.field().value = '   ';
    fireEvent.keyDown(first.field(), { key: 'Enter' });
    expect(first.view.container.querySelector('.ws-todo-text')?.textContent).toBe('Same');
    first.view.unmount();
    const second = open(item);
    second.field().value = 'Same';
    fireEvent.keyDown(second.field(), { key: 'Enter' });
    expect(second.view.container.querySelector('.ws-todo-text')).not.toBeNull();
    expect(h.changePlan).not.toHaveBeenCalled();
    expect(api.editPlanItem).not.toHaveBeenCalled();
  });

  test('Escape puts the text back; another key does nothing; a blur puts it back once', () => {
    const item: PlanItem = { id: 'e1', line: 3, text: 'Keep', done: false };
    const first = open(item);
    fireEvent.keyDown(first.field(), { key: 'a' });
    expect(first.field()).not.toBeNull();
    fireEvent.keyDown(first.field(), { key: 'Escape' });
    expect(first.view.container.querySelector('.ws-todo-text')?.textContent).toBe('Keep');
    first.view.unmount();
    const second = open(item);
    fireEvent.click(second.field());
    expect(second.field()).not.toBeNull();
    second.field().blur();
    expect(second.view.container.querySelector('.ws-todo-text')?.textContent).toBe('Keep');
  });

  test('a blur that still reaches the field after the text is back changes nothing', () => {
    const listeners: Array<{ node: EventTarget; listener: EventListenerOrEventListenerObject }> = [];
    const add = HTMLInputElement.prototype.addEventListener;
    const spy = vi.spyOn(HTMLInputElement.prototype, 'addEventListener').mockImplementation(function (this: HTMLInputElement, type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) {
      if (type === 'blur') listeners.push({ node: this, listener });
      add.call(this, type, listener, options);
    });
    try {
      const item: PlanItem = { id: 'e1', line: 3, text: 'Keep', done: false };
      const { view, field } = open(item);
      const input = field();
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(view.container.querySelector('.ws-todo-text')?.textContent).toBe('Keep');
      const heard = must(listeners.find((entry) => entry.node === input));
      input.addEventListener('blur', heard.listener);
      input.dispatchEvent(new FocusEvent('blur'));
      expect(view.container.querySelector('.ws-todo-text')?.textContent).toBe('Keep');
      expect(view.container.querySelector('.ws-todo-edit')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  test('a blur while the save is under way keeps the field', async () => {
    const gate: { finish(value: string | null): void } = { finish: () => undefined };
    h.changePlan.mockImplementation(
      () =>
        new Promise<string | null>((resolve) => {
          gate.finish = resolve;
        }),
    );
    const item: PlanItem = { id: 'e1', line: 3, text: 'Old', done: false };
    const { view, field } = open(item);
    field().value = 'New';
    fireEvent.keyDown(field(), { key: 'Enter' });
    await flush();
    expect(field().disabled).toBe(true);
    field().dispatchEvent(new FocusEvent('blur'));
    expect(field()).not.toBeNull();
    gate.finish(null);
    await flush();
    expect(view.container.querySelector('.ws-todo-text')?.textContent).toBe('New');
  });
});

describe('TodoInput', () => {
  test('Enter on a text submits it, disables the field until released; an empty text and other keys do nothing', () => {
    const submit = vi.fn<(text: string, release: () => void) => void>();
    const cancel = vi.fn();
    const view = render(<TodoInput onSubmit={submit} onCancel={cancel} />);
    const input = pickOf(view.container, 'input', HTMLInputElement);
    expect(input.placeholder).toBe('What needs doing?');
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'x' });
    expect(submit).not.toHaveBeenCalled();
    input.value = '  Ship it ';
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(must(submit.mock.calls.at(0))[0]).toBe('Ship it');
    expect(input.disabled).toBe(true);
    act(() => {
      must(submit.mock.calls.at(0))[1]();
    });
    expect(input.disabled).toBe(false);
    expect(cancel).not.toHaveBeenCalled();
  });

  test('Escape cancels; a placeholder can be given', () => {
    const cancel = vi.fn();
    const view = render(<TodoInput onSubmit={() => undefined} onCancel={cancel} placeholder="Next step" />);
    const input = pickOf(view.container, 'input', HTMLInputElement);
    expect(input.placeholder).toBe('Next step');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
