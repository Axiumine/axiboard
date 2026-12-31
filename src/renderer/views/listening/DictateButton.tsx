// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone of a session's Chat and terminal: a click opens it until
// another ends it. It is there with an engine, and for who chose none: the first
// click downloads the suggested one (first-engine.ts). Settings › Voice hides it.
import type * as React from 'react';
import type { ListeningNow } from '../../../common/ipc/listening-api';
import { showKeys } from '../../../common/shortcuts/keys';
import { sizeText } from '../../../common/size-text';
import { keysNow, shortcutChanges } from '../../app/shortcuts/bindings';
import { useValue } from '../../state/useStore';
import { platformIsMac } from '../../terminal/platform';
import { Icon } from '../../ui/Icon';
import { holding } from './dictate';
import { dictation, toggleDictation } from './until-stop';
import { useListening } from './use-listening';

/** Whether the pages show the microphones that dictate. */
export const hasButtons = (listening: ListeningNow | null): listening is ListeningNow => !!listening && listening.dictation.hasButton && (listening.hasEngine || listening.toDownload !== null);

/** What the first click does when there is no engine yet, or ''. */
export const firstClick = ({ toDownload }: ListeningNow): string => (toDownload ? `Dictate (first it downloads ${toDownload.name}, ${sizeText(toDownload.bytes)})` : '');

/** What a click does now, and the keys that do it for as long as they are held. */
function titleOf(isOpen: boolean, listening: ListeningNow): string {
  if (isOpen) return 'Stop dictating';
  const keys = keysNow('dictate');
  return firstClick(listening) || (keys ? `Dictate (or hold ${showKeys(keys, platformIsMac())})` : 'Dictate');
}

/** The microphone is open, by a click on any button or by the keys held in this session. */
function useIsOpen(sessionId: string): boolean {
  const byButton = useValue(dictation);
  const byKeys = useValue(holding);
  return (byButton !== null && byButton.phase !== 'over') || (byKeys !== null && 'sessionId' in byKeys && byKeys.sessionId === sessionId);
}

export function DictateButton({ sessionId, className = 'chat-attach' }: Readonly<{ sessionId: string; className?: string }>): React.ReactElement | null {
  const listening = useListening();
  const isOpen = useIsOpen(sessionId);
  useValue(shortcutChanges);
  if (!hasButtons(listening)) return null;
  return (
    <button
      type="button"
      className={`${className} dictate-btn`}
      aria-label="Dictate"
      aria-pressed={isOpen}
      title={titleOf(isOpen, listening)}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={(event) => {
        toggleDictation(event.currentTarget, sessionId);
      }}
    >
      <Icon name="mic" size={16} />
    </button>
  );
}
