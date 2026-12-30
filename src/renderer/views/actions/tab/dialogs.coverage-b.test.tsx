// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Run workflow": the fields as GitHub draws them for each type, the form read at a ref, the refs offered, the
// refusals of the form and of GitHub, and the run that was started.
// Run: npx vitest run src/renderer/views/actions/tab/dialogs.coverage-b.test.tsx
import { callArg, callsOf, must } from '../../../../../testing/must';
import { queryOf } from '../../../../../testing/test-dom';
import { unchecked } from '../../../../../testing/stand-in';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { installKit, readyController, REPO_PATH, ciWorkflow } from '../../../../../testing/actions-coverage-kit';
import type { Kit } from '../../../../../testing/actions-coverage-kit';
import type { ActionsTabController } from './controller';
import { resetActionsTabState } from './controller';
import { DispatchField, DispatchFields, actDispatchDialog } from './dialogs';
import type { DispatchField as Field } from '../../../../../shared/src/actions-model';
import type { DispatchForm } from './types';
import { wireProjectPage } from '../../../app/wire/project-page';

wireProjectPage();

let kit: Kit;
const field = (extra: Partial<Field> = {}): Field => ({ name: 'note', type: 'string', description: '', required: false, default: '', options: [], ...extra });
const form = (extra: Partial<DispatchForm> = {}): DispatchForm => ({ ok: true, available: true, ref: 'main', fields: [], ...extra });
const settle = () =>
  act(async () => {
    for (let i = 0; i < 5; i++)
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
  });

beforeEach(() => {
  kit = installKit(
    { id: 'p', name: 'p', root: REPO_PATH, folders: [{ path: REPO_PATH }] },
    {
      getActionsRefs: { ok: true, branches: ['main', 'dev'], tags: ['v1'] },
      getActionsDispatchForm: form({ ref: 'dev', fields: [field({ name: 'level', type: 'choice', options: ['info', 'debug'], default: 'info' })] }),
      editActions: { ok: true, message: 'Requested.', runId: 77 },
    },
  );
});
afterEach(() => {
  cleanup();
  resetActionsTabState();
  kit.restore();
  vi.useRealTimers();
});

describe('DispatchField', () => {
  const draw = (spec: Field, extra: { environments?: string[]; error?: string } = {}) => render(<DispatchField field={spec} {...extra} />).container;

  test('a boolean is a checkbox, checked by a default of true', () => {
    const box = queryOf(draw(field({ type: 'boolean', default: 'true', description: 'Dry run', required: true })), 'input', HTMLInputElement);
    expect(box.type).toBe('checkbox');
    expect(box.checked).toBe(true);
    expect(screen.getByText('*')).toHaveAttribute('title', 'Required');
    cleanup();
    expect(queryOf(draw(field({ type: 'boolean' })), 'input', HTMLInputElement).checked).toBe(false);
  });

  test('a choice without options is an empty list, and a text field without a default starts empty', () => {
    const choice = queryOf(draw(unchecked<Field>({ name: 'level', type: 'choice' })), 'select', HTMLSelectElement);
    expect(choice.options).toHaveLength(0);
    const text = queryOf(draw(unchecked<Field>({ name: 'note', type: 'string' })), 'input', HTMLInputElement);
    expect(text.value).toBe('');
  });

  test('a choice is a list of its options, on its default', () => {
    const select = queryOf(draw(field({ type: 'choice', options: ['a', 'b'], default: 'b' })), 'select', HTMLSelectElement);
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['a', 'b']);
    expect(select.value).toBe('b');
    cleanup();
    expect(draw(field({ type: 'choice' })).querySelectorAll('option')).toHaveLength(0);
  });

  test('an environment is a list of the environments, with an empty choice unless it is required', () => {
    const select = queryOf(draw(field({ type: 'environment', default: 'prod' }), { environments: ['dev', 'prod'] }), 'select', HTMLSelectElement);
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['', 'dev', 'prod']);
    expect(select.value).toBe('prod');
    cleanup();
    const required = queryOf(draw(field({ type: 'environment', required: true }), { environments: ['dev'] }), 'select', HTMLSelectElement);
    expect(Array.from(required.options).map((o) => o.value)).toEqual(['dev']);
  });

  test('an environment with no environments to offer is a text box', () => {
    expect(queryOf(draw(field({ type: 'environment' })), 'input', HTMLInputElement).type).toBe('text');
  });

  test('a number takes any step, a string has its default, and the error is shown under it', () => {
    const number = queryOf(draw(field({ type: 'number', default: '3' })), 'input', HTMLInputElement);
    expect(number.type).toBe('number');
    expect(number.getAttribute('step')).toBe('any');
    expect(number.value).toBe('3');
    cleanup();
    const text = draw(field({ default: 'hello', description: 'A note' }), { error: 'Required' });
    expect(queryOf(text, 'input', HTMLInputElement).value).toBe('hello');
    expect(text.querySelector('input')?.hasAttribute('step')).toBe(false);
    expect(screen.getByText('A note')).toBeInTheDocument();
    expect(text.querySelector('.act-field-error')?.textContent).toBe('Required');
    expect(queryOf(text, '.act-field-error', HTMLElement).hidden).toBe(false);
    cleanup();
    const plain = draw(field());
    expect(queryOf(plain, 'input', HTMLInputElement).value).toBe('');
    expect(queryOf(plain, '.act-field-error', HTMLElement).hidden).toBe(true);
  });
});

describe('DispatchFields', () => {
  test('says it is reading, shows an error, a reason, or that there are no inputs', () => {
    const { container, rerender } = render(<DispatchFields form={null} />);
    expect(container.textContent).toContain("Reading the workflow's inputs…");
    rerender(<DispatchFields form={form({ error: 'Cannot read it' })} />);
    expect(container.textContent).toBe('Cannot read it');
    rerender(<DispatchFields form={form({ available: false, reason: 'No trigger here.' })} />);
    expect(container.textContent).toBe('No trigger here.');
    rerender(<DispatchFields form={form({ available: false })} />);
    expect(container.textContent).toBe('This workflow cannot be run from here.');
    rerender(<DispatchFields form={form()} />);
    expect(container.textContent).toBe('This workflow takes no inputs.');
  });

  test('draws every field, with the environments and the errors by name', () => {
    const { container } = render(<DispatchFields form={form({ fields: [field({ name: 'a' }), field({ name: 'env', type: 'environment' })], environments: ['prod'] })} errors={{ a: 'Required' }} />);
    expect(container.querySelectorAll('[data-input]')).toHaveLength(2);
    expect(container.querySelector('[data-error-for="a"]')?.textContent).toBe('Required');
    expect(container.querySelector('select')).not.toBeNull();
    cleanup();
    const bare = render(<DispatchFields form={{ available: true, fields: [field()] }} />).container;
    expect(bare.querySelectorAll('[data-input]')).toHaveLength(1);
  });
});

describe('actDispatchDialog', () => {
  /** The controller with the form of the CI workflow read, and the dialog open on it. */
  function open(options: { form?: DispatchForm | null; defaultBranch?: string; workflow?: ReturnType<typeof ciWorkflow> | null } = {}): ActionsTabController {
    const ctl = readyController();
    const data = ctl.repoData(REPO_PATH);
    if (options.defaultBranch !== undefined && data.repo) data.repo.defaultBranch = options.defaultBranch;
    const spec = options.form === undefined ? form({ fields: [field({ name: 'note', required: true }), field({ name: 'dry', type: 'boolean' })] }) : options.form;
    if (spec) data.dispatch.set('11@', { data: spec, error: null, errorCode: null, loading: false, loadedAt: 1, request: 0 });
    actDispatchDialog(ctl, options.workflow === undefined ? ciWorkflow() : options.workflow);
    render(<>{ctl.dialog?.node}</>);
    return ctl;
  }
  const run = () => fireEvent.click(screen.getByRole('button', { name: 'Run workflow' }));
  const refBox = () => screen.getByLabelText<HTMLInputElement>('Use workflow from');

  test('does nothing for no workflow, or without a repository', () => {
    const ctl = readyController();
    actDispatchDialog(ctl, null);
    ctl.state.repositories = [];
    actDispatchDialog(ctl, ciWorkflow());
    expect(ctl.dialog).toBeNull();
  });

  test('opens on the form that was read, and offers the branches and tags', async () => {
    const ctl = open();
    expect(ctl.state.dialogOpen).toBe(true);
    expect(refBox().value).toBe('main');
    expect(screen.getByLabelText(/note/)).toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll('#act-dispatch-refs option')).toHaveLength(3));
    expect(kit.api.getActionsRefs).toHaveBeenCalledWith(ctl.project.id, REPO_PATH, { query: null });
    expect(kit.api.getActionsDispatchForm).not.toHaveBeenCalled();
  });

  test('opens on the default branch and reads the form when none was read yet', async () => {
    const ctl = open({ form: null });
    expect(refBox().value).toBe('main');
    expect(screen.getByText("Reading the workflow's inputs…")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('level')).toBeInTheDocument());
    expect(kit.api.getActionsDispatchForm).toHaveBeenCalledWith(ctl.project.id, REPO_PATH, { workflowId: 11, ref: 'main' });
    cleanup();
    const bare = open({ form: null, defaultBranch: '' });
    expect(refBox().value).toBe('');
    await waitFor(() => expect(kit.api.getActionsDispatchForm).toHaveBeenLastCalledWith(bare.project.id, REPO_PATH, { workflowId: 11, ref: null }));
    await settle();
  });

  test('a form that could not be read shows why, with our words when GitHub gave none', async () => {
    kit.api.getActionsDispatchForm.mockResolvedValueOnce({ ok: false, error: 'No such ref' }).mockResolvedValueOnce({ ok: false });
    open({ form: null });
    expect(await screen.findByText('No such ref')).toBeInTheDocument();
    fireEvent.change(refBox(), { target: { value: 'dev' } });
    expect(await screen.findByText("The workflow's inputs could not be read.")).toBeInTheDocument();
  });

  test('a new ref reads the form again, an empty or unchanged one does not, and the fields are drawn afresh', async () => {
    open();
    fireEvent.change(screen.getByLabelText(/note/), { target: { value: 'typed' } });
    fireEvent.change(refBox(), { target: { value: ' ' } });
    fireEvent.change(refBox(), { target: { value: 'main' } });
    expect(kit.api.getActionsDispatchForm).not.toHaveBeenCalled();
    fireEvent.change(refBox(), { target: { value: 'dev' } });
    await waitFor(() => expect(screen.getByLabelText('level')).toBeInTheDocument());
    expect(callArg(kit.api.getActionsDispatchForm, 0, 2)).toEqual({ workflowId: 11, ref: 'dev' });
    expect(screen.queryByLabelText(/note/)).toBeNull();
  });

  test('an answer for a ref that was left, or for a dialog that was closed, is dropped', async () => {
    const answers: ((value: unknown) => void)[] = [];
    kit.api.getActionsDispatchForm.mockImplementation(
      () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    );
    const ctl = open();
    fireEvent.change(refBox(), { target: { value: 'dev' } });
    fireEvent.change(refBox(), { target: { value: 'feature' } });
    await settle();
    must(answers[0])(form({ fields: [field({ name: 'stale' })] }));
    must(answers[1])(form({ fields: [field({ name: 'fresh' })] }));
    await settle();
    expect(screen.queryByLabelText('stale')).toBeNull();
    expect(screen.getByLabelText('fresh')).toBeInTheDocument();
    fireEvent.change(refBox(), { target: { value: 'closing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(ctl.dialog).toBeNull();
    must(answers[2])(form());
    await settle();
  });

  test('typing in the ref box offers the refs that match, after a pause', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open();
    await vi.advanceTimersByTimeAsync(10);
    kit.api.getActionsRefs.mockClear();
    fireEvent.input(refBox(), { target: { value: ' fe' } });
    fireEvent.input(refBox(), { target: { value: ' fea ' } });
    await vi.advanceTimersByTimeAsync(300);
    expect(kit.api.getActionsRefs).toHaveBeenCalledTimes(1);
    expect(callArg(kit.api.getActionsRefs, 0, 2)).toEqual({ query: 'fea' });
    fireEvent.input(refBox(), { target: { value: '' } });
    await vi.advanceTimersByTimeAsync(300);
    expect(callArg(kit.api.getActionsRefs, 1, 2)).toEqual({ query: null });
  });

  test('refs that could not be read, or that came after the dialog closed, change nothing', async () => {
    kit.api.getActionsRefs.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
    const ctl = open();
    await settle();
    expect(document.querySelectorAll('#act-dispatch-refs option')).toHaveLength(0);
    fireEvent.input(refBox(), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(ctl.dialog).toBeNull();
  });

  test('the refs of a repository with only branches, or only tags, are offered', async () => {
    kit.api.getActionsRefs.mockResolvedValueOnce({ ok: true, branches: ['main'] });
    open();
    await waitFor(() => expect(document.querySelectorAll('#act-dispatch-refs option')).toHaveLength(1));
    cleanup();
    kit.api.getActionsRefs.mockResolvedValueOnce({ ok: true, tags: ['v1', 'v2'] });
    open();
    await waitFor(() => expect(document.querySelectorAll('#act-dispatch-refs option')).toHaveLength(2));
  });

  test('typing is dropped when the box leaves with a timer pending', () => {
    vi.useFakeTimers();
    open();
    fireEvent.input(refBox(), { target: { value: 'x' } });
    cleanup();
    vi.advanceTimersByTime(500);
    expect(callsOf(kit.api.getActionsRefs)).toHaveLength(1);
  });

  test('a form with a missing input or a wrong one stops the run and marks the field', async () => {
    const ctl = open();
    run();
    expect(await screen.findByText('Some inputs need a look.')).toBeInTheDocument();
    expect(screen.getByText('Required')).toBeInTheDocument();
    expect(kit.api.editActions).not.toHaveBeenCalled();
    expect(ctl.dialog).not.toBeNull();
  });

  test('a run is requested with the values of the form, and the run it started is opened', async () => {
    const ctl = open();
    fireEvent.change(screen.getByLabelText(/note/), { target: { value: 'hello' } });
    fireEvent.click(screen.getByLabelText('dry'));
    run();
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(kit.api.editActions).toHaveBeenCalledWith(ctl.project.id, REPO_PATH, { kind: 'dispatch', workflowId: 11, ref: 'main', inputs: { note: 'hello', dry: 'true' } });
    expect(ctl.state.notice).toEqual({ kind: 'ok', text: 'Requested.' });
    expect(ctl.repoData(REPO_PATH).page).toMatchObject({ kind: 'run', runId: 77 });
    expect(ctl.state.dialogOpen).toBe(false);
  });

  test('a request that started no run, or said nothing, reads the list again soon', async () => {
    kit.api.editActions.mockResolvedValue({ ok: true });
    const ctl = open({ form: form() });
    const soon = vi.spyOn(ctl, 'refreshSoon').mockImplementation(() => {});
    run();
    await waitFor(() => expect(ctl.dialog).toBeNull());
    expect(ctl.state.notice).toEqual({ kind: 'ok', text: 'Workflow run was successfully requested.' });
    expect(ctl.repoData(REPO_PATH).page.kind).toBe('runs');
    expect(soon).toHaveBeenCalledTimes(1);
  });

  test("GitHub's refusal stays in the dialog, with our words when it gave none", async () => {
    kit.api.editActions.mockResolvedValueOnce({ ok: false, error: 'Workflow does not exist' }).mockResolvedValueOnce({ ok: false });
    const ctl = open({ form: form() });
    run();
    expect(await screen.findByText('Workflow does not exist')).toBeInTheDocument();
    run();
    expect(await screen.findByText('GitHub did not run it.')).toBeInTheDocument();
    expect(ctl.dialog).not.toBeNull();
  });

  test('a workflow that cannot be run at this ref says why', async () => {
    open({ form: form({ available: false, reason: 'No workflow_dispatch trigger.' }) });
    run();
    await waitFor(() => expect(document.querySelector('.gg-dialog-error')?.textContent).toBe('No workflow_dispatch trigger.'));
    expect(kit.api.editActions).not.toHaveBeenCalled();
  });

  test('a form that is still being read, or has no reason, is refused with our words', async () => {
    open({ form: form({ available: false }) });
    run();
    await waitFor(() => expect(document.querySelector('.gg-dialog-error')?.textContent).toBe('This workflow cannot be run at that branch or tag.'));
    cleanup();
    kit.api.getActionsDispatchForm.mockImplementation(() => new Promise(() => {}));
    open({ form: null });
    run();
    await waitFor(() => expect(document.querySelector('.gg-dialog-error')?.textContent).toBe('This workflow cannot be run at that branch or tag.'));
  });

  test('Cancel closes it and the polling goes on', () => {
    const ctl = open();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(ctl.dialog).toBeNull();
    expect(ctl.state.dialogOpen).toBe(false);
  });
});
