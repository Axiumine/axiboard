// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice's panel in the main window, over the page and never in its way: the
// page goes on working under it. Its command opens it and goes to its field;
// from inside it, the command, Escape or the cross close it, and the keyboard
// goes back to where it was.
import { useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { mountIsland } from '../../app/mount';
import { useValue } from '../../state/useStore';
import { appendToPageBody } from '../../ui/overlay-target';
import { revealFromSidebar } from '../sidebar/reveal';
import { isVoicePanelOpen } from './open-state';
import { VoicePanel } from './VoicePanel';

function OpenDock(): ReactElement {
  const dock = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = dock.current;
    const before = document.activeElement;
    element?.querySelector('input')?.focus();
    return () => {
      // The user may be somewhere else by now: only what the panel had is given back.
      const { activeElement } = document;
      if (before instanceof HTMLElement && (activeElement === document.body || element?.contains(activeElement))) before.focus();
    };
  }, []);
  const close = (): void => { isVoicePanelOpen.set(false); };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    close();
  };
  return (
    <section ref={dock} className="voice-dock" aria-label="Voice" onKeyDown={onKeyDown}>
      <header className="voice-dock-head">
        <h2 className="voice-dock-title">Voice</h2>
        <button type="button" className="voice-dock-close" aria-label="Close" title="Close (Esc)" onClick={close}>×</button>
      </header>
      <VoicePanel />
    </section>
  );
}

function VoiceDock(): ReactElement | null {
  return useValue(isVoicePanelOpen) ? <OpenDock /> : null;
}

const fieldOnScreen = (): HTMLInputElement | null => document.querySelector('.voice-dock .voice-say input');

/** The command: open, or to its field; from inside, closed. Its keys pressed in the sidebar's own window bring this one forward. */
export function toggleVoicePanel(): void {
  const field = fieldOnScreen();
  if (field && document.hasFocus() && field.closest('.voice-dock')?.contains(document.activeElement)) {
    isVoicePanelOpen.set(false);
    return;
  }
  revealFromSidebar(true);
  isVoicePanelOpen.set(true);
  field?.focus();
}

/** Called by islands/index.tsx. */
export function installVoice(): void {
  const host = document.createElement('div');
  appendToPageBody(host);
  mountIsland(host, <VoiceDock />, { sync: true });
}
