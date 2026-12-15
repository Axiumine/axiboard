// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs of the Actions tab when what they hold on to is no longer there: the fields of a dialog that was taken
// off the page, and a dialog whose body is never drawn. React never does this by itself, so the dialog frame is a
// stand-in that keeps the callbacks it was given.
// Run: npx vitest run src/renderer/views/actions/tab/dialogs.stale.coverage.test.tsx
import * as React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { installKit, readyController, REPO_PATH, ciWorkflow } from '../../../../../testing/actions-coverage-kit';
import type { Kit } from '../../../../../testing/actions-coverage-kit';
import { resetActionsTabState } from './controller';

const frame: { onSubmit?: () => unknown; hide: boolean } = { hide: false };
vi.mock('../../../ui/FormDialog', () => ({
  FormDialog: (props: { onSubmit?: () => unknown; children?: React.ReactNode }) => {
    frame.onSubmit = props.onSubmit;
    return <div data-testid="frame">{frame.hide ? null : props.children}</div>;
  },
}));

import { actBadgeDialog, actDispatchDialog } from './dialogs';

let kit: Kit;
beforeEach(() => {
  frame.hide = false;
  frame.onSubmit = undefined;
  kit = installKit({ id: 'p', name: 'p', root: REPO_PATH, folders: [{ path: REPO_PATH }] }, {
    getActionsRefs: { ok: true, branches: [] },
    editActions: { ok: true },
  });
});
afterEach(() => {
  cleanup();
  resetActionsTabState();
  kit.restore();
});

test('the badge fields of a dialog that is gone are not read, and the Markdown it had is empty', async () => {
  const ctl = readyController();
  actBadgeDialog(ctl, ciWorkflow());
  const view = render(<>{ctl.dialog?.node}</>);
  const branch = view.container.querySelector('#act-badge-branch') as HTMLInputElement;
  const key = Object.keys(branch).find((name) => name.startsWith('__reactProps')) as string;
  const onInput = (branch as unknown as Record<string, { onInput: () => void }>)[key].onInput;
  view.unmount();
  onInput();
  const copy = vi.fn();
  (window as unknown as { api: Record<string, unknown> }).api.writeClipboard = copy;
  await frame.onSubmit?.();
  expect(copy).toHaveBeenCalledWith('');
});

test('a "Run workflow" dialog that is never drawn has no box to watch and no values to read', async () => {
  frame.hide = true;
  const ctl = readyController();
  const data = ctl.repoData(REPO_PATH);
  data.dispatch.set('11@', { data: { available: true, ref: 'main', fields: [] }, error: null, errorCode: null, loading: false, loadedAt: 1, request: 0 });
  actDispatchDialog(ctl, ciWorkflow());
  render(<>{ctl.dialog?.node}</>);
  await frame.onSubmit?.();
  expect(kit.api.editActions.mock.calls[0][2]).toMatchObject({ kind: 'dispatch', workflowId: 11, inputs: {} });
});
