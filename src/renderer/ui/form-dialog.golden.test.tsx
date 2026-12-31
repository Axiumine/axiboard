// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The form dialog scaffold and its confirmation (the former git-graph-dialogs.js:
// gitGraphOpenDialog, gitGraphConfirmDestructive; the capture tests below only
// run while that file exists, it is views/git-graph/dialogs/dialogs.ts now)
// against their typed twins
// (ui/form-dialog.ts: openFormDialog, confirmDestructive) and the React
// <FormDialog>, <ConfirmDestructive>: the same options and keys give the same
// DOM, focus, busy and error states and calls. The legacy outputs are the
// goldens in testing/golden/rf2/__goldens__/form-*.json and confirm-*.json.
// Run: npx vitest run src/renderer/ui/form-dialog.golden
/// <reference types="node" />
import { afterEach, beforeEach, expect, test } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { confirmDestructive, openFormDialog } from './form-dialog';
import type { FormDialogOptions } from './form-dialog';
import { ConfirmDestructive, FormDialog } from './FormDialog';
import { GOLDENS, golden } from './context-menu.scenarios';
import { createRequire } from 'node:module';
import { byId, first } from '../../../testing/must';
import { unchecked } from '../../../testing/stand-in';
import { must } from '../../../testing/must';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const LEGACY_DIR = path.join(import.meta.dirname, '../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };

interface Api {
  open(o: FormDialogOptions): { close(): void };
  confirm(message: string): Promise<boolean>;
  act(fn: () => void): void;
  flush(): Promise<void>;
}

function legacyApi(): Api | null {
  const file = legacyOrClassic(LEGACY_DIR, 'git-graph-dialogs.js');
  const source = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (!source.includes('function gitGraphOpenDialog(') || process.env.RF2_GOLDENS_ONLY === '1') return null;
  window.eval([fs.readFileSync(legacyOrClassic(LEGACY_DIR, 'session-config.js'), 'utf8'), fs.readFileSync(legacyOrClassic(LEGACY_DIR, 'utils.js'), 'utf8'), source, ';window.__legacyForm = { open: gitGraphOpenDialog, confirm: gitGraphConfirmDestructive };'].join('\n'));
  const l = unchecked<{ open: Api['open']; confirm: Api['confirm'] }>(Reflect.get(window, '__legacyForm'));
  return { open: l.open, confirm: l.confirm, act: (fn) => fn(), flush: settle };
}

async function settle() {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

const twinApi: Api = { open: openFormDialog, confirm: confirmDestructive, act: (fn) => fn(), flush: settle };

function reactApi(): Api & { dispose(): void } {
  const host = document.createElement('div');
  const root: Root = createRoot(host);
  let n = 0;
  const hide = () => root.render(null);
  return {
    open(o) {
      n += 1;
      const { onCancel, ...rest } = o;
      act(() =>
        root.render(
          createElement(FormDialog, {
            ...rest,
            key: n,
            onCancel: () => {
              hide();
              onCancel?.();
            },
          }),
        ),
      );
      return {
        close: () => {
          act(() => {
            hide();
          });
        },
      };
    },
    confirm(message) {
      n += 1;
      return new Promise((resolve) => {
        act(() =>
          root.render(
            createElement(ConfirmDestructive, {
              key: n,
              message,
              onResult: (v: boolean) => {
                hide();
                resolve(v);
              },
            }),
          ),
        );
      });
    },
    act: (fn) => {
      act(() => {
        fn();
      });
    },
    flush: async () => {
      await act(async () => {
        await settle();
      });
    },
    dispose: () => act(() => root.unmount()),
  };
}

const html = () => golden.normalizeHtml(document.body, { inner: true, ignoreAttrs: ['data-react-owned'] });
let log: string[] = [];
const rec = (name: string) => () => {
  log.push(name);
};

function key(k: string, init: KeyboardEventInit = {}, target: EventTarget = document.activeElement || document.body) {
  const e = new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e.defaultPrevented;
}

const BODY = '<div class="gg-field"><label class="gg-field-label" for="f-name">Name</label><input type="text" id="f-name" class="gg-field-input" value="feat/x"></div>' + '<div class="gg-field"><textarea id="f-msg" class="gg-field-input">msg</textarea></div><button type="button" class="gg-extra" disabled>Off</button>';

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}

const snap = (note: string, extra: Record<string, unknown> = {}) => ({ note, html: html(), focused: document.activeElement?.id || document.activeElement?.className || null, log: log.splice(0), ...extra });

const SCENARIOS: Record<string, (api: Api) => Promise<unknown[]>> = {
  'form-render': (api) => {
    const out: unknown[] = [];
    let h = api.open({ title: 'Rename <branch>', bodyHtml: BODY, primaryLabel: 'Rename & go', cancelLabel: 'Back <', primaryDanger: true, onCancel: rec('cancel') });
    out.push(snap('full'));
    api.act(() => h.close());
    out.push(snap('closed by the caller'));
    h = api.open({ title: 'Info', bodyHtml: '<p>Done.</p>', singleButton: true });
    out.push(snap('single button, nothing to focus'));
    api.act(() => h.close());
    api.open({ title: 'Focus', bodyHtml: BODY, focusSelector: '#f-msg', onCancel: rec('cancel') });
    out.push(snap('focusSelector'));
    api.act(() => {
      key('Escape');
    });
    out.push(snap('Escape cancels'));
    api.open({ title: 'Cancel', bodyHtml: BODY, onCancel: rec('cancel') });
    api.act(() => first(document, '.gg-dialog-cancel').click());
    out.push(snap('Cancel button'));
    return Promise.resolve(out);
  },
  'form-submit': async (api) => {
    const out: unknown[] = [];
    let pending = deferred();
    const h = api.open({
      title: 'Submit',
      bodyHtml: BODY,
      primaryLabel: 'Go',
      onCancel: rec('cancel'),
      onIdle: rec('idle'),
      onSubmit: () => {
        log.push('submit');
        return pending.promise;
      },
    });
    api.act(() => {
      key('Enter', {}, byId('f-msg'));
    });
    api.act(() => {
      key('Enter', { isComposing: true }, byId('f-name'));
    });
    api.act(() => {
      // eslint-disable-next-line @typescript-eslint/no-deprecated -- a composing Enter of an IME is a keydown with keyCode 229, which the dialog must ignore
      key('Enter', { keyCode: 229 }, byId('f-name'));
    });
    out.push(snap('a textarea Enter and composing Enters do not submit'));
    let prevented = false;
    api.act(() => {
      prevented = key('Enter', {}, byId('f-name'));
    });
    await api.flush();
    out.push(snap('busy', { prevented }));
    api.act(() => {
      key('Escape');
    });
    api.act(() => first(document, '.gg-dialog-cancel').click());
    api.act(() => first(document, '.gg-dialog-primary').click());
    out.push(snap('Escape, Cancel and the button do nothing while busy'));
    api.act(() => pending.reject(new Error('fatal: <no> upstream')));
    await api.flush();
    out.push(snap('the error shows and the dialog is enabled again'));
    pending = deferred();
    api.act(() => {
      key('Enter', { metaKey: true }, byId('f-msg'));
    });
    await api.flush();
    out.push(snap('Cmd+Enter in the textarea submits and hides the error'));
    api.act(() => pending.resolve());
    await api.flush();
    out.push(snap('done: still open until the caller closes it'));
    api.act(() => h.close());
    out.push(snap('closed'));
    return out;
  },
  'form-options': async (api) => {
    const out: unknown[] = [];
    let ok = false;
    api.open({
      title: 'Guarded',
      bodyHtml: BODY,
      modifierEnterOnly: true,
      canSubmit: () => ok,
      onCancel: rec('cancel'),
      onSubmit: () => {
        log.push('submit');
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- the case under test: a thrown string, which the dialog shows as it is
        throw 'plain string';
      },
    });
    api.act(() => {
      key('Enter', {}, byId('f-name'));
    });
    api.act(() => {
      key('Enter', { ctrlKey: true }, byId('f-name'));
    });
    await api.flush();
    out.push(snap('canSubmit false'));
    ok = true;
    api.act(() => {
      key('Enter', {}, byId('f-name'));
    });
    await api.flush();
    out.push(snap('modifierEnterOnly: a plain Enter does not submit'));
    api.act(() => {
      key('Enter', { ctrlKey: true }, byId('f-name'));
    });
    await api.flush();
    out.push(snap('Ctrl+Enter submits; a thrown string shows'));
    api.act(() => {
      key('Escape');
    });
    const pending = deferred();
    api.open({ title: 'Stoppable', bodyHtml: BODY, onBusyCancel: rec('busy-cancel'), onCancel: rec('cancel'), onSubmit: () => pending.promise });
    api.act(() => first(document, '.gg-dialog-primary').click());
    await api.flush();
    out.push(snap('busy, with its Cancel kept'));
    api.act(() => {
      key('Escape');
    });
    api.act(() => first(document, '.gg-dialog-cancel').click());
    out.push(snap('Escape and Cancel stop the action'));
    api.act(() => pending.resolve());
    await api.flush();
    api.act(() => {
      key('Escape');
    });
    out.push(snap('idle again: Escape cancels'));
    api.open({ title: 'No submit', bodyHtml: BODY, onCancel: rec('cancel') });
    api.act(() => first(document, '.gg-dialog-primary').click());
    api.act(() => {
      key('Enter', {}, byId('f-name'));
    });
    out.push(snap('no onSubmit: nothing'));
    api.act(() => {
      key('Escape');
    });
    return out;
  },
  'confirm-destructive': async (api) => {
    const out: unknown[] = [];
    for (const [note, act] of [
      ['Continue', () => first(document, '.add-project-add-btn').click()],
      ['Cancel', () => first(document, '.add-project-cancel-btn').click()],
      [
        'Escape',
        () => {
          key('Escape');
        },
      ],
      [
        'Enter does nothing',
        () => {
          key('Enter');
        },
      ],
    ] as const) {
      let result: unknown = 'pending';
      api.act(() => {
        void api.confirm(`Delete <${note}> & all?`).then((v) => {
          result = v;
        });
      });
      const shown = snap(`${note}: shown`);
      api.act(act);
      await api.flush();
      out.push(shown, { note, result, open: !!document.querySelector('.gg-confirm-overlay') });
      if (document.querySelector('.gg-confirm-overlay')) {
        api.act(() => {
          key('Escape');
        });
        await api.flush();
      }
    }
    return out;
  },
};

const disposers: (() => void)[] = [];
beforeEach(() => {
  document.body.innerHTML = '';
  log = [];
});
afterEach(() => {
  for (const d of disposers.splice(0)) d();
  document.body.innerHTML = '';
});

for (const name of Object.keys(SCENARIOS)) {
  test(`legacy dialog scaffold: ${name} (captures the golden)`, async () => {
    const l = legacyApi();
    if (!l) return;
    const drawn = await must(SCENARIOS[name])(l);
    expect(() => golden.expectGolden(name, drawn, { dir: GOLDENS })).not.toThrow();
  });
  test(`ui/form-dialog equals the legacy scaffold: ${name}`, async () => {
    const drawn = await must(SCENARIOS[name])(twinApi);
    expect(() => golden.matchGolden(name, drawn, { dir: GOLDENS })).not.toThrow();
  });
  test(`<FormDialog> / <ConfirmDestructive> equal the legacy scaffold: ${name}`, async () => {
    const api = reactApi();
    disposers.push(api.dispose);
    const drawn = await must(SCENARIOS[name])(api);
    expect(() => golden.matchGolden(name, drawn, { dir: GOLDENS })).not.toThrow();
  });
}
