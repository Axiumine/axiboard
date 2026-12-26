// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// installPageVendors (install-page-vendors.ts): the editor, marked and DOMPurify go into the page's registry, with the project
// switch when the main window has one. The registry and the editor's factory are stand-ins.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { callArg } from '../../../testing/must';

const mocks = vi.hoisted(() => ({
  set: vi.fn(),
  editor: { cmGetText: () => 'text' },
}));

vi.mock('./page-vendors', () => ({ setPageVendors: mocks.set }));
vi.mock('../editor/codemirror-setup', () => ({ createEditorApi: () => mocks.editor }));

import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { installPageVendors } from './install-page-vendors';

beforeEach(() => {
  mocks.set.mockClear();
});

describe('installPageVendors', () => {
  test('gives the page the editor, the Markdown parser and the sanitizer', () => {
    installPageVendors();
    expect(mocks.set).toHaveBeenCalledTimes(1);
    expect(callArg(mocks.set, 0, 0)).toEqual({ editor: mocks.editor, marked, domPurify: DOMPurify });
  });

  test("the main window also gives its project switch, a file window does not", () => {
    const selectProject = () => {};
    installPageVendors({ selectProject });
    expect(callArg(mocks.set, 0, 0)).toEqual({ editor: mocks.editor, marked, domPurify: DOMPurify, selectProject });
    installPageVendors({});
    expect(callArg(mocks.set, 1, 0)).not.toHaveProperty('selectProject');
  });
});
