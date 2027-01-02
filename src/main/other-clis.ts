// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CLIs the user added in Settings › CLIs › Other CLIs. A command kept here is run when a window asks for its id, so
// it has one way in, the settings of this computer: it has a key of its own, out of the global settings a paired phone
// reads and changes, and no session, phone or repository gives one.

import { randomUUID } from 'node:crypto';
import type { OtherCli } from '../../shared/src/other-cli';
import { COMMAND_MAX, NAME_MAX, type CliSpec, type SavedAnswer, type SavedCli } from '../common/other-clis';
import { fieldsOf, isList } from '../common/unknown-values';

const SETTING = 'otherClis';

export interface OtherClisDeps {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
}

const textIn = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A command is one line: a line break would be a second command, and a control character cannot be seen in the field. */
const hasControl = (text: string): boolean => /\p{Cc}/u.test(text);

/**
 * A name that is not what it looks like: characters that do not show, or that turn the direction of the text, would make
 * two look the same. The joiners are taken: emoji and some scripts need them.
 */
const hasHidden = (text: string): boolean => /[\p{Cc}\p{Bidi_Control}\u200b\u2060\ufeff]/u.test(text);

/** What the user wrote of a CLI, checked, or why it cannot be kept. `others` are the names it may not have. */
function specOf(asked: unknown, others: readonly SavedCli[]): CliSpec | { error: string } {
  const given = fieldsOf(asked);
  const name = textIn(given.name).replace(/\s+/g, ' ').trim();
  const command = textIn(given.command).trim();
  if (!name) return { error: 'Give the CLI a name.' };
  if (name.length > NAME_MAX) return { error: `The name can have ${NAME_MAX} characters at most.` };
  if (hasHidden(name)) return { error: 'The name has characters that do not show. Type it again.' };
  if (others.some((other) => other.name.toLowerCase() === name.toLowerCase())) return { error: 'Another CLI has this name.' };
  if (!command) return { error: 'Write the command that starts it.' };
  if (command.length > COMMAND_MAX) return { error: `The command can have ${COMMAND_MAX} characters at most.` };
  if (hasControl(command)) return { error: 'The command must be one line, with no tabs or other control characters.' };
  return { name, command };
}

/** The ones kept, without an entry that is not whole or would not be taken now. */
function savedIn(value: unknown): SavedCli[] {
  const saved: SavedCli[] = [];
  for (const entry of isList(value) ? value : []) {
    const id = textIn(fieldsOf(entry).id);
    const spec = specOf(entry, saved);
    if (id && !('error' in spec) && !saved.some((other) => other.id === id)) saved.push({ id, ...spec });
  }
  return saved;
}

export function createOtherClis({ getSetting, setSetting }: OtherClisDeps) {
  const list = (): SavedCli[] => savedIn(getSetting(SETTING));
  return {
    list,
    /** The one with this id: undefined when it was removed, or never was. */
    get: (id: unknown): SavedCli | undefined => list().find((cli) => cli.id === id),
    /** Adds one (`id` null), or changes the one with this id. */
    save(id: unknown, asked: unknown): SavedAnswer {
      const clis = list();
      const before = clis.find((cli) => cli.id === id);
      if (id !== null && !before) return { error: 'This CLI is not in the list any more.' };
      const spec = specOf(
        asked,
        clis.filter((cli) => cli !== before),
      );
      if ('error' in spec) return spec;
      const saved: SavedCli = { id: before?.id ?? randomUUID(), ...spec };
      setSetting(SETTING, before ? clis.map((cli) => (cli === before ? saved : cli)) : [...clis, saved]);
      return { id: saved.id };
    },
    remove(id: unknown): void {
      setSetting(
        SETTING,
        list().filter((cli) => cli.id !== id),
      );
    },
  };
}

/** What herdr-core keeps of it with a terminal: who it is, and never its command. */
export const labelsOf = ({ id, name }: OtherCli): Record<'otherCli' | 'otherCliName', string> => ({ otherCli: id, otherCliName: name });

/** The other CLI a terminal's labels name; undefined for a shell, and when one of the two is missing. */
export const labelledCli = ({ otherCli: id, otherCliName: name }: Partial<Record<string, string>>): OtherCli | undefined => (id && name ? { id, name } : undefined);
