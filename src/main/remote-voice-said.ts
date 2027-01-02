// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired device says to the voice of this computer: typed there, or
// dictated with its own microphone (remote-dictation.ts). A command does what it
// does here; words from a device answer no question (voice/levels.ts, BY_DEVICE).
//
// A device is told of what it said itself, and of nothing that was said here or
// on another: what the microphone of this computer hears goes to no device. It
// is in memory alone, as all that is said. Each field that goes is named here.
import type { VoiceCard, VoiceTurn } from '../common/ipc/voice-api';
import type { VoiceTurnDto } from '../../shared/src/remote/dto-voice';
import { emit, type Sink } from './broadcast';
import { allow } from './remote-api';
import { isInt, isString } from './remote-checks';
import type { ClientHandle } from './remote-server-client';
import type { Immediate } from './voice/immediate';

export interface SaidFromDevicesDeps {
  immediate: Pick<Immediate, 'turns' | 'said' | 'pick' | 'stopThinking'>;
  addSink: (sink: Sink) => unknown;
  log: { error(...args: unknown[]): void };
}

/** As many as the window of the voice takes (ipc/voice.ts). */
const MAX_CHARS = 4000;

/** What a line opens is left out: a path of this computer. */
const cardOf = ({ title, isChoice, rows }: VoiceCard): NonNullable<VoiceTurnDto['card']> => ({ title, isChoice, rows: rows.map(({ text, name, detail, at }) => ({ text, ...(name !== undefined && { name }), ...(detail !== undefined && { detail }), ...(at !== undefined && { at }) })) });
const turnOf = ({ id, said, action, name, outcome, state, isThinking, card }: VoiceTurn): VoiceTurnDto => ({ id, said, action, name, outcome, state, isThinking: isThinking === true, card: card && cardOf(card) });

/** Only a change of something a device said is told: the devices read theirs again. `from`: by turn, the device that said it. */
function tellDevices(from: Map<number, string>, immediate: Pick<Immediate, 'turns'>, addSink: SaidFromDevicesDeps['addSink']): void {
  let told = JSON.stringify([]);
  addSink((channel) => {
    if (channel !== 'voice-turns-changed') return;
    const kept = immediate.turns();
    const ids = new Set(kept.map(({ id }) => id));
    for (const id of from.keys()) if (!ids.has(id)) from.delete(id);
    const next = JSON.stringify(kept.filter(({ id }) => from.has(id)));
    if (next === told) return;
    told = next;
    emit('voice-changed');
  });
}

/** Let the paired devices speak to the voice. */
export function offerSaying({ immediate, addSink, log }: SaidFromDevicesDeps): void {
  /** By turn, the device that said it. */
  const from = new Map<number, string>();
  const turnsOf = (device: string): VoiceTurnDto[] =>
    immediate
      .turns()
      .filter(({ id }) => from.get(id) === device)
      .map(turnOf);

  tellDevices(from, immediate, addSink);

  /** It goes on without the device: what comes of it is in its turn. */
  const begun = (doing: Promise<unknown>): void => {
    doing.catch((err: unknown) => {
      log.error('[voice] from a device:', err);
    });
  };

  allow('get-voice-turns', [], { local: true, run: ({ device }: ClientHandle) => turnsOf(device.id) });
  allow('say-to-voice', [isString(MAX_CHARS)], {
    local: true,
    run: ({ device }: ClientHandle, text: string): VoiceTurnDto[] => {
      const said = text.trim();
      if (!said) return turnsOf(device.id);
      begun(immediate.said(said, Date.now(), 'device'));
      // A turn begins at once, before anything is looked up.
      const turn = immediate.turns().at(-1);
      if (turn) from.set(turn.id, device.id);
      return turnsOf(device.id);
    },
  });
  allow('pick-for-voice', [isInt(1, Number.MAX_SAFE_INTEGER), isInt(1, 99)], {
    local: true,
    run: async ({ device }: ClientHandle, turn: number, place: number): Promise<{ ok: boolean }> => ({ ok: from.get(turn) === device.id && (await immediate.pick(turn, place, 'device')) }),
  });
  // What is being done is stopped from any device, as a plan is.
  allow('stop-voice-thinking', [], {
    local: true,
    run: (): { ok: true } => {
      immediate.stopThinking();
      return { ok: true };
    },
  });
}
