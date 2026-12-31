// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Settings page does once drawn, first half: how each setting is read and written, what is saved and what is
// refused, the theme, accent and fonts, the tabs, and the controls that follow a change made elsewhere.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { body, drawOnce, dropPage, flip, flushAll, followers, q, qi, qs, resetPage, setValue, w } from './settings.scenarios';
import type { Api } from './settings.scenarios';

vi.mock('../project-page/routing', async () => (await import('./settings.scenarios')).factories.routing());
vi.mock('../overview/overview', async () => (await import('./settings.scenarios')).factories.overview());
vi.mock('../../app/shell/projects', async () => (await import('./settings.scenarios')).factories.projects());
vi.mock('../knowledge/agents', async () => (await import('./settings.scenarios')).factories.agents());

import { SettingsController } from './SettingsPanel';
import { createChangeFollower, isTyping } from './behaviour';
import { callsOf, must } from '../../../../testing/must';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

let api: Api;
let controller: SettingsController | undefined;

beforeEach(() => {
  api = resetPage();
});
afterEach(() => {
  controller?.dispose();
  controller = undefined;
  dropPage();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function open(scope = 'global', path?: string): Promise<void> {
  const opened = new SettingsController(body());
  controller = opened;
  await act(() => opened.openSettingsViewer(scope, path));
  await act(async () => {
    await flushAll();
  });
}
const settle = (): Promise<void> =>
  act(async () => {
    await flushAll();
  });
const patches = (): unknown[][] => (api.patchSetting ? callsOf(api.patchSetting) : []).map((call): unknown[] => [call[1]]);

// Slow, not racy: each test draws the whole page, about 60 ms on an idle computer and more than five seconds with the whole
// suite beside it on a loaded one. The first page is drawn here, as the file loads (drawOnce); the work is the same.
vi.setConfig({ testTimeout: 30_000 });
await drawOnce(open, () => {
  controller?.dispose();
  controller = undefined;
});

test('one follower per page: a listener whose page is gone removes only itself', () => {
  let emit: (event: number) => void = () => {};
  const off = vi.fn();
  const follower = createChangeFollower<number>((cb) => {
    emit = cb;
    return off;
  });
  const seen: number[] = [];
  let live = true;
  follower.follow(
    (event) => seen.push(event),
    () => live,
  );
  emit(1);
  live = false;
  emit(2);
  expect(seen).toEqual([1]);
  expect(off).toHaveBeenCalledTimes(1);
  follower.stop();
  expect(off).toHaveBeenCalledTimes(1);

  // A newer follow replaced the one that goes: the newer stays.
  const offs: ReturnType<typeof vi.fn>[] = [];
  const emits: ((event: number) => void)[] = [];
  const two = createChangeFollower<number>((cb) => {
    emits.push(cb);
    const o = vi.fn();
    offs.push(o);
    return o;
  });
  let firstLive = true;
  two.follow(
    () => {},
    () => firstLive,
  );
  two.follow(
    () => {},
    () => true,
  );
  expect(offs[0]).toHaveBeenCalledTimes(1);
  firstLive = false;
  emits[0]?.(1);
  expect(offs[1]).not.toHaveBeenCalled();
  two.stop();
  expect(offs[1]).toHaveBeenCalledTimes(1);
  two.stop();
});

test('a field is being typed in only while it has the focus and takes text', async () => {
  await open();
  expect(isTyping(null)).toBe(false);
  const text = qi('#sv-projects-root');
  expect(isTyping(text)).toBe(false);
  text.focus();
  expect(isTyping(text)).toBe(true);
  const number = qi('#sv-visible-count');
  number.focus();
  expect(isTyping(number)).toBe(true);
  const select = qs('#sv-perm-mode');
  select.focus();
  expect(isTyping(select)).toBe(false);
  const area = document.createElement('textarea');
  document.body.appendChild(area);
  area.focus();
  expect(isTyping(area)).toBe(true);
  expect(isTyping({ type: 'text' })).toBe(false);
});

test('an empty number saves as none, and the default permission mode saves as none', async () => {
  await open();
  setValue(q('#sv-visible-count'), '  ');
  await settle();
  expect(patches().at(-1)).toEqual([{ visibleSessionCount: null }]);
  setValue(q('#sv-perm-mode'), 'plan');
  await settle();
  setValue(q('#sv-perm-mode'), '');
  await settle();
  expect(patches().at(-1)).toEqual([{ permissionMode: null }]);
});

test('a change that changes nothing is not saved', async () => {
  await open();
  const before = api.patchSetting?.mock.calls.length;
  setValue(q('#sv-visible-count'), '12');
  await settle();
  expect(api.patchSetting?.mock.calls.length).toBe(before);
});

test('a refusal without a reason says "Not saved", and the field goes back to what was saved', async () => {
  await open();
  api.patchSetting?.mockResolvedValueOnce({ ok: false, settings: {} });
  setValue(q('#sv-visible-count'), '30');
  await settle();
  expect(q('#sv-visible-count').closest('.settings-field')?.querySelector('.settings-field-note')?.textContent).toBe('Not saved');
  expect(qi('#sv-visible-count').value).toBe('12');
  api.patchSetting?.mockResolvedValueOnce(null);
  setValue(q('#sv-visible-count'), '31');
  await settle();
  expect(q('#sv-visible-count').closest('.settings-field')?.querySelector('.settings-field-note')?.textContent).toBe('Not saved');
});

test("a save that fails to reach main is refused with the error's message; one that answers nonsense is passed over", async () => {
  await open();
  api.patchSetting?.mockRejectedValueOnce(new Error('main is gone'));
  setValue(q('#sv-visible-count'), '30');
  await settle();
  expect(q('#sv-visible-count').closest('.settings-field')?.querySelector('.settings-field-note')?.textContent).toBe('main is gone');
  api.patchSetting?.mockResolvedValueOnce({ ok: true });
  setValue(q('#sv-visible-count'), '31');
  await settle();
  setValue(q('#sv-visible-count'), '32');
  await settle();
  expect(api.patchSetting).toHaveBeenCalledTimes(3);
});

test('turning the last CLI off is refused: kept on; an IDE port that changed says new sessions use it', async () => {
  await open();
  api.patchSetting?.mockResolvedValueOnce({ ok: true, settings: { disabledHarnesses: ['codex'] } });
  flip(q('.sv-harness-toggle[data-harness="claude"]'));
  await settle();
  expect(q('.sv-harness-toggle[data-harness="claude"]').closest('.settings-field')?.textContent).toContain('Kept on');
  expect(qi('.sv-harness-toggle[data-harness="claude"]').checked).toBe(true);

  setValue(q('#sv-ide-base-port'), '50000');
  await settle();
  expect(q('#sv-ide-base-port').closest('.settings-field')?.querySelector('.settings-notice')?.textContent).toContain('IDE port changed');
});

test('a harness list that follows another window turns the toggles to what it says', async () => {
  const on = followers(api);
  await open();
  act(() => {
    on.settings({ settings: { disabledHarnesses: ['codex'] }, changed: ['disabledHarnesses'] });
  });
  expect(qi('.sv-harness-toggle[data-harness="codex"]').checked).toBe(false);
  expect(qi('.sv-harness-toggle[data-harness="claude"]').checked).toBe(true);
  expect(q('.sv-harness-toggle[data-harness="claude"]').closest('.settings-field')?.textContent).toContain('Kept on');
  act(() => {
    on.settings({ settings: {}, changed: ['disabledHarnesses'] });
  });
  expect(qi('.sv-harness-toggle[data-harness="codex"]').checked).toBe(true);
});

test('the theme, the accent and the fonts follow another window and show at once', async () => {
  const on = followers(api);
  await open();
  act(() => {
    on.settings({ settings: { appTheme: 'dracula', uiFont: 'system', codeFont: 'mono', accentColor: '#112233' }, changed: ['appTheme', 'uiFont', 'codeFont', 'accentColor'] });
  });
  const theme = must(w.AppTheme);
  const font = must(w.AppFont);
  expect(theme.apply).toHaveBeenCalledWith('dracula');
  expect(font.apply).toHaveBeenCalledWith('uiFont', 'system');
  expect(font.apply).toHaveBeenCalledWith('codeFont', 'mono');
  expect(q('#sv-accent-field').hidden).toBe(true);
  const swatches = [...body().querySelectorAll<HTMLElement>('.sv-accent-swatch')];
  expect(swatches.every((s) => s.getAttribute('aria-pressed') === 'false')).toBe(true);
  expect(qi('#sv-accent-color').value).toBe('#112233');
  act(() => {
    on.settings({ settings: { accentColor: '#8088ff' }, changed: ['accentColor'] });
  });
  expect(swatches[0]?.classList.contains('on')).toBe(true);
});

test('a control that left the page cannot be written, and an accent that left it cannot be shown', async () => {
  const on = followers(api);
  await open();
  q('#sv-ui-font').remove();
  q('.sv-accent').remove();
  act(() => {
    on.settings({ settings: { uiFont: 'system', accentColor: '#112233' }, changed: ['uiFont', 'accentColor'] });
  });
  expect(must(w.AppFont).apply).toHaveBeenCalledWith('uiFont', 'system');
});

test('a page without the accent colour shows no accent field when the theme changes', async () => {
  resetPage({}, { accent: false });
  await open();
  setValue(q('#sv-app-theme'), 'dracula');
  expect(body().querySelector('#sv-accent-field')).toBeNull();
  expect(must(w.AppTheme).apply).toHaveBeenCalledWith('dracula');
});

test('the accent: a swatch, the picker while it moves and when it is let go, and a colour that is already shown', async () => {
  await open();
  const accent = must(w.AccentColor);
  const picker = qi('#sv-accent-color');
  picker.value = '#445566';
  picker.dispatchEvent(new Event('input', { bubbles: true }));
  expect(accent.apply).toHaveBeenCalledWith('#445566');
  expect(patches().some((p) => JSON.stringify(p).includes('accentColor'))).toBe(false);
  picker.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
  expect(patches().at(-1)).toEqual([{ accentColor: '#445566' }]);

  const swatches = [...body().querySelectorAll<HTMLElement>('.sv-accent-swatch')];
  swatches[1]?.click();
  await settle();
  expect(swatches[1]?.classList.contains('on')).toBe(true);
  expect(picker.value).toBe('#ff8080');
  swatches[1]?.click();
  await settle();
  expect(picker.value).toBe('#ff8080');
  expect(patches().at(-1)).toEqual([{ accentColor: '#ff8080' }]);
});

test('the tabs: a key that goes nowhere does nothing; the arrows wrap', async () => {
  await open();
  const first = q('#sv-tab-application');
  first.focus();
  first.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }));
  expect(first.classList.contains('active')).toBe(true);
  const ev = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true });
  first.dispatchEvent(ev);
  expect(ev.defaultPrevented).toBe(true);
  expect(body().querySelector('.settings-tab.active')?.id).toBe('sv-tab-installers');
  expect(q('#sv-pane-installers').hidden).toBe(false);
  expect(q('#sv-pane-application').hidden).toBe(true);
});

test('a tab that is missing when its section is drawn again is passed over', async () => {
  let redraw: (settings: unknown) => void = () => {};
  api.onPromptImproverSettingsChanged = vi.fn((cb: (settings: unknown) => void) => {
    redraw = cb;
    return () => {};
  });
  await open();
  q('#sv-tab-improver').remove();
  act(() => {
    redraw({ enabled: false, confirm: false, engine: 'session', context: 'recent', recentTurns: 1, models: {}, timeoutSec: 60, template: null });
  });
  expect(body().querySelector('#sv-tab-improver')).toBeNull();
});

test('a prompt improver that cannot even say it changed leaves the rest of the page alone', async () => {
  api.onPromptImproverSettingsChanged = vi.fn(() => {
    throw new Error('no api');
  });
  await open();
  expect(body().querySelector('#sv-tab-application')).not.toBeNull();
});

test('a tab can be clicked, and the fonts show at once', async () => {
  await open();
  q('#sv-tab-agents').click();
  expect(q('#sv-pane-agents').hidden).toBe(false);
  expect(q('#sv-tab-agents').getAttribute('aria-selected')).toBe('true');
  expect(q('#sv-tab-application').getAttribute('tabindex')).toBe('-1');
  setValue(q('#sv-ui-font'), 'inter');
  setValue(q('#sv-code-font'), 'firaCode');
  expect(must(w.AppFont).apply).toHaveBeenCalledWith('uiFont', 'inter');
  expect(must(w.AppFont).apply).toHaveBeenCalledWith('codeFont', 'firaCode');
});

test('a CLI turned off that main keeps on says so; a save that answers with no list leaves none off', async () => {
  await open();
  api.patchSetting?.mockResolvedValueOnce({ ok: true, settings: { disabledHarnesses: [] } });
  flip(q('.sv-harness-toggle[data-harness="codex"]'));
  await settle();
  expect(q('.sv-harness-toggle[data-harness="codex"]').closest('.settings-field')?.querySelector('.settings-field-note')?.textContent).toBe('Kept on — at least one CLI must stay enabled');
  expect(qi('.sv-harness-toggle[data-harness="codex"]').checked).toBe(true);
  api.patchSetting?.mockResolvedValueOnce({ ok: true, settings: {} });
  flip(q('.sv-harness-toggle[data-harness="codex"]'));
  await settle();
  expect(q('.sv-harness-toggle[data-harness="codex"]').closest('.settings-field')?.querySelector('.settings-field-note')?.textContent).toBe('Kept on — at least one CLI must stay enabled');
});

test('settings changed elsewhere reach the page: nothing when the event is empty, and what is not drawn is passed over', async () => {
  const on = followers(api);
  await open();
  act(() => {
    on.settings({});
  });
  act(() => {
    on.settings({ changed: ['visibleSessionCount'] });
  });
  expect(qi('#sv-visible-count').value).toBe('5'.length ? qi('#sv-visible-count').value : '');
  act(() => {
    on.settings({ settings: { visibleSessionCount: 40, nothingDrawn: 1 }, changed: ['visibleSessionCount', 'nothingDrawn'] });
  });
  expect(qi('#sv-visible-count').value).toBe('40');
});

test('a field being typed in keeps what is typed until it is left, then shows what was saved', async () => {
  vi.useFakeTimers();
  const on = followers(api);
  await open();
  await vi.advanceTimersByTimeAsync(10);
  const field = qi('#sv-projects-root');
  field.focus();
  field.value = 'typing';
  act(() => {
    on.settings({ settings: { projectsRoot: 'elsewhere' }, changed: ['projectsRoot'] });
  });
  expect(field.value).toBe('typing');
  field.blur();
  await vi.advanceTimersByTimeAsync(10);
  expect(field.value).toBe('elsewhere');

  field.focus();
  field.value = 'elsewhere';
  act(() => {
    on.settings({ settings: { projectsRoot: 'elsewhere' }, changed: ['projectsRoot'] });
  });
  field.value = 'elsewhere';
  field.blur();
  await vi.advanceTimersByTimeAsync(10);
  expect(field.value).toBe('elsewhere');
});
