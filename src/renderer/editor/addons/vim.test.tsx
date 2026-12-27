// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Vim add-on: its :w saves the way the editor's Cmd/Ctrl+S does (the panel around the editor hears cm-save).
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { EditorView } from '@codemirror/view';
import { Vim } from '@replit/codemirror-vim';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

const defineEx = vi.spyOn(Vim, 'defineEx');
type Write = Parameters<typeof Vim.defineEx>[2];
type Cm = Parameters<Write>[0];
type Params = Parameters<Write>[1];
type WriteCommand = (cm: Partial<Cm>) => void;
let addon: typeof import('./vim');
let writeCommand: WriteCommand;

beforeAll(async () => {
  addon = await import('./vim');
  // The call is read at once: the mocks are cleared between a hook and a test.
  const call = defineEx.mock.calls.find(([name]) => name === 'write');
  expect(call?.[1]).toBe('w');
  const write = must(call?.[2]);
  writeCommand = (cm) => {
    write(partly<Cm>(cm), partly<Params>({}));
  };
});
afterEach(() => {
  document.body.replaceChildren();
});

describe('the :w command', () => {
  test('tells the panel around the editor to save', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const view = new EditorView({ doc: 'text', extensions: [addon.vim()], parent: host });
    const saved = vi.fn();
    host.addEventListener('cm-save', saved);
    writeCommand({ cm6: view });
    expect(saved).toHaveBeenCalledTimes(1);
    view.destroy();
  });

  test('does nothing for an editor that has no view', () => {
    const view = new EditorView({ doc: 'text' });
    const saved = vi.fn();
    view.dom.addEventListener('cm-save', saved);
    expect(() => writeCommand({})).not.toThrow();
    expect(saved).not.toHaveBeenCalled();
    view.destroy();
  });

  test('re-exports the Vim API and the way to reach the Vim state of an editor', () => {
    const cm = addon.getCM(new EditorView({ doc: 'text', extensions: [addon.vim()] }));
    expect(cm).not.toBeNull();
    expect(addon.Vim).toBe(Vim);
  });
});
