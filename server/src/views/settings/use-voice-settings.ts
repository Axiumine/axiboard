// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Voice tab and Who does the work read of the voice. The speech engines and the local models are read once
// their tab was looked at: to read the engines starts the process of the dictation.
import { withLocalModels, type CliChoices } from '@axiboard/shared/cli-choices';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LocalModelState } from '../../../../src/common/ipc/local-model-api';
import type { Link, LinkEvent } from '../../link/link';
import { messageOf, useEngineEvent, useLoaded, useShell } from '../../ui/hooks';
import { isList, isRecord } from './guards';
import type { SettingsTabKey } from './sections';
import { SETTINGS_EVENTS } from './store';

/** A setting of the voice saved anywhere changes which engine is used. */
const SPEECH_EVENTS: readonly LinkEvent['event'][] = ['speech-changed', 'global-settings-changed'];
const THINKER_EVENTS: readonly LinkEvent['event'][] = ['voice-thinkers-changed'];

/** True from the first time `isNow` is. */
function useSeen(isNow: boolean): boolean {
  const [seen, setSeen] = useState(isNow);
  if (isNow && !seen) setSeen(true);
  return seen || isNow;
}

const isState = (value: unknown): value is LocalModelState => isRecord(value) && isList(value.models);

interface ModelRead {
  readonly data: LocalModelState | null | undefined;
  readonly error: string | null;
  readonly reload: () => void;
}

/**
 * The local models: read when their tab is seen and when a setting changes, and as 'local-model-changed' tells them,
 * which a download does many times a second. An older read that answers later is dropped.
 */
function useLocalModel(isSeen: boolean): ModelRead {
  const { link } = useShell();
  const [read, setRead] = useState<Omit<ModelRead, 'reload'>>({ data: undefined, error: null });
  const last = useRef(0);
  const reload = useCallback(() => {
    if (!isSeen) return;
    const turn = ++last.current;
    link.computer('get-local-model').then(
      (data) => turn === last.current && setRead({ data, error: null }),
      (error: unknown) => turn === last.current && setRead((was) => ({ data: was.data, error: messageOf(error) })),
    );
  }, [link, isSeen]);
  useEffect(reload, [reload]);
  useEngineEvent(({ event, args }) => {
    if (event === 'global-settings-changed') reload();
    const [state] = args;
    if (event !== 'local-model-changed' || !isState(state)) return;
    last.current += 1;
    setRead({ data: state, error: null });
  });
  return { ...read, reload };
}

const isUnread = (data: unknown, error: string | null): boolean => data === undefined && error === null;

/** The Voice tab's: the engines and the models. */
export function useVoiceSources(tab: SettingsTabKey) {
  const isSeen = useSeen(tab === 'voice');
  const speech = useLoaded(isSeen ? 'settings:speech' : 'settings:speech:unseen', (link) => (isSeen ? link.computer('get-speech') : Promise.resolve(null)), SPEECH_EVENTS);
  const model = useLocalModel(isSeen);
  const reload = (): void => {
    speech.reload();
    model.reload();
  };
  return { speech: speech.data, localModel: model.data, error: speech.error ?? model.error, reading: isUnread(speech.data, speech.error) || isUnread(model.data, model.error), reload };
}

/** The names of the models Ollama has; without them a name can still be written. */
async function localNames(link: Link): Promise<string[]> {
  if (!link.has('get-local-model')) return [];
  const state: unknown = await link.request('get-local-model').catch(() => null);
  const models = isRecord(state) && isList(state.models) ? state.models : [];
  return models.flatMap((model) => (isRecord(model) && typeof model.name === 'string' ? [model.name] : []));
}

/** Who does the work: who may think, and the local models Reasoning is picked from. */
export function useWorkSources(tab: SettingsTabKey) {
  const isSeen = useSeen(tab === 'agents');
  const thinkers = useLoaded('settings:thinkers', (link) => link.computer('get-voice-thinkers'), THINKER_EVENTS);
  const names = useLoaded(isSeen ? 'settings:local-names' : 'settings:local-names:unseen', (link) => (isSeen ? localNames(link) : Promise.resolve([])), SETTINGS_EVENTS);
  const withLocal = (clis: readonly CliChoices[]): CliChoices[] => withLocalModels(clis, names.data ?? []);
  const reload = (): void => {
    thinkers.reload();
    names.reload();
  };
  return { thinkers: thinkers.data, error: thinkers.error, withLocal, reload };
}
