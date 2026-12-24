// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys that open the microphone from any app. They are written as the
// other shortcuts are (common/shortcuts/keys.ts) and kept by the system, which
// may refuse them: another app has them. On Linux with Wayland it is the
// desktop that decides, through a window of its own, and it does not say when
// the user refused.
import { isKeys } from '../../common/shortcuts/keys';

/** Electron's globalShortcut, as far as this uses it. */
export interface SystemShortcuts {
  register(accelerator: string, pressed: () => void): boolean;
  unregister(accelerator: string): void;
}

export interface ShortcutState {
  /** As the setting has them, '' for none. */
  keys: string;
  /** The system took them. */
  isOn: boolean;
  /** Why they do not work, or may not. */
  problem: string | null;
}

const MODIFIERS: Readonly<Record<string, string>> = { Cmd: 'Super', Ctrl: 'Control', Alt: 'Alt', Shift: 'Shift' };
const SIGNS: Readonly<Record<string, string>> = {
  BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: '\'', Backquote: '`',
};

function keyOf(code: string): string | undefined {
  const named = /^(?:Key(?=[A-Z]$)|Digit(?=\d$)|(?=F\d{1,2}$))(.+)$/.exec(code)?.[1];
  if (named) return named;
  const onPad = /^Numpad(\d)$/.exec(code)?.[1];
  return onPad ? `num${onPad}` : SIGNS[code];
}

/** The keys as the system takes them, or null for keys it does not. */
export function acceleratorOf(keys: string): string | null {
  if (!isKeys(keys)) return null;
  const held = keys.split('+');
  const key = keyOf(String(held.pop()));
  return key === undefined ? null : [...held.map((name) => MODIFIERS[name]), key].join('+');
}

const TAKEN = 'The system refused these keys: another app may have them. Choose others.';
const UNUSABLE = 'These keys cannot be used from other apps. Choose others.';
const ON_WAYLAND = 'On Wayland your desktop decides on these keys. If they do nothing, look for Axiboard in its settings for global shortcuts.';

export interface VoiceShortcutDeps { system: SystemShortcuts; isWayland: boolean; onPress: () => void }

export class VoiceShortcut {
  state: ShortcutState = { keys: '', isOn: false, problem: null };
  private readonly deps: VoiceShortcutDeps;
  private held: string | null = null;

  constructor(deps: VoiceShortcutDeps) {
    this.deps = deps;
  }

  /** Take these keys and give back the ones there were; '' for none. */
  set(keys: string): void {
    const { system, isWayland, onPress } = this.deps;
    if (this.held !== null) system.unregister(this.held);
    this.held = null;
    const wanted = acceleratorOf(keys);
    if (wanted === null) {
      this.state = { keys, isOn: false, problem: keys === '' ? null : UNUSABLE };
      return;
    }
    const isOn = system.register(wanted, onPress);
    if (isOn) this.held = wanted;
    this.state = { keys, isOn, problem: isOn ? (isWayland && ON_WAYLAND) || null : TAKEN };
  }
}
