// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opening the Settings draws every tab, and only the one the user looks at asks
// for what costs: the speech engines start a process, the models ask Ollama.
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { stubView, type View } from '../../../../testing/in-view';
import { must } from '../../../../testing/must';
import { fakeVoiceApi } from '../../../../testing/voice-api';
import { FieldState } from './field-state';
import { useTabSeen } from './first-view';
import { ImproverStore, KnowledgeStore } from './sections';
import { dropPage, resetPage } from './settings.scenarios';
import { SettingsForm } from './SettingsForm';

let voice: ReturnType<typeof fakeVoiceApi>;
let view: View;
const enumerateDevices = vi.fn(() => Promise.resolve<MediaDeviceInfo[]>([]));

beforeEach(() => {
  resetPage();
  voice = fakeVoiceApi();
  Object.assign(window.api, voice.api);
  view = stubView(false);
  enumerateDevices.mockClear();
  vi.stubGlobal('navigator', { platform: 'Linux x86_64', userAgent: 'Linux', mediaDevices: Object.assign(new EventTarget(), { enumerateDevices }) });
});
afterEach(() => {
  cleanup();
  dropPage();
  vi.unstubAllGlobals();
});

const settle = (run: () => void = () => {}): Promise<void> =>
  act(async () => {
    run();
    for (let turn = 0; turn < 5; turn++) await Promise.resolve();
  });
async function open(isProject = false): Promise<void> {
  const data = { isProject, current: {}, globalSettings: {}, appDefaults: {}, harnesses: [], shellProfiles: [], accent: null };
  render(<SettingsForm data={data} repositoryUrl="https://example.com/repo" stores={{ knowledge: new KnowledgeStore(), improver: new ImproverStore() }} fields={new FieldState()} />);
  await settle();
}
const pane = (tab: string): Element => must(document.querySelector(`.settings-pane[data-tab="${tab}"]`));
const asked = (): { speech: number; model: number; microphones: number } => ({
  speech: voice.api.getSpeech.mock.calls.length,
  model: voice.api.getLocalModel.mock.calls.length,
  microphones: enumerateDevices.mock.calls.length,
});

test('with another tab in view neither the speech engines, nor Ollama, nor the microphones are asked for, whatever happens meanwhile', async () => {
  await open();
  await settle(() => {
    voice.speech.tell(undefined);
    window.dispatchEvent(new Event('focus'));
  });
  expect(asked()).toEqual({ speech: 0, model: 0, microphones: 0 });
});

test('the tab of the voice is filled the first time it is looked at, and kept up to date from then on', async () => {
  await open();
  await view.look(pane('voice'));
  expect(asked()).toEqual({ speech: 1, model: 1, microphones: 1 });
  await settle(() => {
    voice.speech.tell(undefined);
    window.dispatchEvent(new Event('focus'));
  });
  expect(asked()).toEqual({ speech: 2, model: 2, microphones: 1 });
});

test('a page that may ask for neither draws the tab without them', async () => {
  Reflect.deleteProperty(window.api, 'getSpeech');
  Reflect.deleteProperty(window.api, 'getLocalModel');
  await open();
  await view.look(pane('voice'));
  expect(pane('voice').querySelector('.voice-engine')).toBeNull();
  expect(pane('voice').querySelector('#sv-voice-engine .settings-label')).toHaveTextContent('Engine');
});

test('the models that may reason are read when the tab of the agents is looked at', async () => {
  await open();
  await view.look(pane('agents'));
  expect(asked()).toEqual({ speech: 0, model: 1, microphones: 0 });
});

test('a section in no tab is watched itself, and one that is not drawn is never seen', async () => {
  const section = document.createElement('div');
  const alone = renderHook(() => useTabSeen({ current: section }));
  expect(alone.result.current).toBe(false);
  await view.look(section);
  expect(alone.result.current).toBe(true);
  expect(renderHook(() => useTabSeen({ current: null })).result.current).toBe(false);
});
