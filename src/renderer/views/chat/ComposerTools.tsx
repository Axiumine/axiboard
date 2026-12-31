// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Commands and the Prompt Improver beside the composer: in the Chat they are
// where the text is written (in the Terminal they stay in the session's bar).
import { showKeys } from '../../../common/shortcuts/keys';
import { keysNow, shortcutChanges } from '../../app/shortcuts/bindings';
import { useValue } from '../../state/useStore';
import { platformIsMac } from '../../terminal/platform';
import { Icon } from '../../ui/Icon';
import { ICONS } from '../../ui/icons';
import { commandsMain, currentCommandPalette } from '../commands/CommandPalette';
import { improverMain } from '../prompt-improver/PromptImproverMain';

/** The name of a button, with its keys as the user has them. */
function titled(name: string, command: 'commands' | 'improve-prompt'): string {
  const keys = keysNow(command);
  return keys ? `${name} (${showKeys(keys, platformIsMac())})` : name;
}

/** A second click closes the palette the first one opened. */
function toggleCommands(anchor: HTMLElement): void {
  if (currentCommandPalette()) commandsMain()?.closeCommandPalette();
  else void commandsMain()?.openCommandPalette({ anchor });
}

export function ComposerTools({ disabled }: Readonly<{ disabled: boolean }>) {
  useValue(shortcutChanges);
  const session = commandsMain()?.commandCatalogTarget()?.session;
  if (!session) return null;
  return (
    <>
      {commandsMain()?.sessionHasCommandCatalog(session) ? (
        <button type="button" className="chat-attach chat-commands" aria-label="Commands" aria-haspopup="dialog" title={titled('Commands', 'commands')} disabled={disabled} onClick={(event) => toggleCommands(event.currentTarget)}>
          <Icon svg={ICONS.commands(16)} />
        </button>
      ) : null}
      {improverMain()?.sessionCanImprove(session) ? (
        <button type="button" className="chat-attach chat-improve" aria-label="Improve prompt" aria-haspopup="dialog" title={titled('Improve prompt', 'improve-prompt')} disabled={disabled} onClick={() => improverMain()?.openPromptImprover()}>
          <Icon svg={ICONS.sparkle(16)} />
        </button>
      ) : null}
    </>
  );
}
