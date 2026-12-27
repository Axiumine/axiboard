// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A command of Settings › Shortcuts: its keys, recorded as they are pressed,
// removed, or put back to the first ones. Keys that cannot be used say why;
// those that a terminal's program or another command uses are asked about.
import * as React from 'react';
import { COMMANDS, firstKeys, holderOf } from '../../../common/shortcuts/commands';
import type { CommandId, ShortcutChanges, ShortcutCommand } from '../../../common/shortcuts/commands';
import { keysOf, refusal, showKeys, usedByTerminal } from '../../../common/shortcuts/keys';
import { useKeyBinding } from '../../app/keymap/react';
import { keysNow, pauseShortcuts } from '../../app/shortcuts/bindings';
import { platformIsMac } from '../../terminal/platform';
import { listenOnThisWindow } from '../sidebar/owner-document';

/** Keys waiting for a yes: undefined, the command's first ones. */
interface Question {
  keys: string | undefined;
  why: string;
}

const BUTTON = 'settings-check-updates-btn';

function questionFor(keys: string, holder: CommandId | null): string {
  const shown = showKeys(keys, platformIsMac());
  const other = COMMANDS.find(({ id }) => id === holder);
  return [usedByTerminal(keys) ? `In a terminal ${shown} goes to the program: Claude Code, Codex, OpenCode or the shell would no longer get it.` : '', other ? `${shown} is the shortcut of “${other.label}”.` : ''].filter(Boolean).join(' ');
}

/** Reads the next combination. No shortcut runs meanwhile, and leaving the window ends it. */
export function Recorder({ pressed, cancel }: Readonly<{ pressed: (keys: string) => void; cancel: () => void }>): React.ReactElement {
  useKeyBinding({
    id: 'shortcut-recorder',
    target: 'window',
    phase: 'capture',
    windows: 'both',
    priority: -1,
    handler: (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === 'Escape') cancel();
      const keys = event.key === 'Escape' || event.repeat ? null : keysOf(event);
      if (keys) pressed(keys);
      return true;
    },
  });
  const leave = React.useRef(cancel);
  leave.current = cancel;
  React.useEffect(() => {
    pauseShortcuts(true);
    const stop = listenOnThisWindow('window', 'blur', () => {
      leave.current();
    });
    return () => {
      stop();
      pauseShortcuts(false);
    };
  }, []);
  return (
    <>
      <span className="shortcut-keys recording" role="status">
        Press the keys…
      </span>
      <button type="button" className={BUTTON} onClick={cancel}>
        Cancel
      </button>
    </>
  );
}

/** The keys, and what can be done with them. */
function Keys({ id, record, save }: Readonly<{ id: CommandId; record: () => void; save: (keys: string | null | undefined) => void }>): React.ReactElement {
  const mac = platformIsMac();
  const keys = keysNow(id);
  return (
    <>
      <kbd className={keys ? 'shortcut-keys' : 'shortcut-keys none'}>{keys ? showKeys(keys, mac) : 'Not set'}</kbd>
      <button type="button" className={BUTTON} onClick={record}>
        {keys ? 'Change' : 'Set'}
      </button>
      {keys ? (
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            save(null);
          }}
        >
          Remove
        </button>
      ) : null}
      {keys === firstKeys(id, mac) ? null : (
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            save(undefined);
          }}
        >
          Reset
        </button>
      )}
    </>
  );
}

export interface ShortcutRowProps {
  command: ShortcutCommand & { id: CommandId };
  changes: ShortcutChanges;
  /** This command is the one that records. */
  isRecording: boolean;
  record: (id: CommandId | null) => void;
}

/** What changing a command's keys holds: the question that waits, why the last keys were refused, and the ways to go on. */
function useShortcutChange(id: CommandId, changes: ShortcutChanges, record: (id: CommandId | null) => void) {
  const [question, setQuestion] = React.useState<Question | null>(null);
  const [error, setError] = React.useState('');
  const start = (): void => {
    setQuestion(null);
    setError('');
    record(id);
  };

  async function save(keys: string | null | undefined, take = false): Promise<void> {
    const saved = await window.api.setShortcut(id, keys, take);
    setError('error' in saved ? saved.error : '');
    // Only its first keys can be another's here: the ones pressed were looked up as they came.
    setQuestion('usedBy' in saved ? { keys: undefined, why: questionFor(String(firstKeys(id, platformIsMac())), saved.usedBy) } : null);
  }

  function pressed(keys: string): void {
    const mac = platformIsMac();
    const refused = keys === firstKeys(id, mac) ? null : refusal(keys, mac);
    setError(refused ?? '');
    if (refused) return;
    record(null);
    if (keys === keysNow(id)) return;
    const why = questionFor(keys, holderOf(keys, changes, mac));
    if (why) setQuestion({ keys, why });
    else void save(keys);
  }

  const cancelRecording = (): void => {
    setError('');
    record(null);
  };
  const dismiss = (): void => {
    setQuestion(null);
  };
  return { question, error, start, save, pressed, cancelRecording, dismiss };
}

/** The yes and the no to a question. A function, not a component: React keeps the nodes as they were. */
function answers(use: () => void, cancel: () => void): React.ReactElement {
  return (
    <>
      <button type="button" className={BUTTON} onClick={use}>
        Use here
      </button>
      <button type="button" className={BUTTON} onClick={cancel}>
        Cancel
      </button>
    </>
  );
}

export function ShortcutRow({ command: { id, label, help }, changes, isRecording, record }: Readonly<ShortcutRowProps>): React.ReactElement {
  const { question, error, start, save, pressed, cancelRecording, dismiss } = useShortcutChange(id, changes, record);
  const said = question?.why ?? error;
  const control = isRecording ? (
    <Recorder pressed={pressed} cancel={cancelRecording} />
  ) : (
    <Keys
      id={id}
      record={start}
      save={(keys) => {
        void save(keys);
      }}
    />
  );
  return (
    <div className="settings-field shortcut-row">
      <div className="settings-field-info">
        <span className="settings-label">{label}</span>
        {help ? <div className="settings-description">{help}</div> : null}
        {said ? (
          <div className={question ? 'settings-notice' : 'settings-field-note error'} role="alert">
            {said}
          </div>
        ) : null}
      </div>
      <div className="settings-field-control shortcut-control">
        {question
          ? answers(() => {
              void save(question.keys, true);
            }, dismiss)
          : control}
      </div>
    </div>
  );
}
