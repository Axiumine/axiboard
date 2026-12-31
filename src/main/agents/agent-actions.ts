// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the agents: a prompt with a name and where it opens, which the user writes, orders and can give a
// shortcut of the computer's.

import type Database from 'better-sqlite3';
import { AGENT_ACTION_PROMPT_MAX, type AgentAction } from '../../../shared/src/agent-knowledge';
import { holderOf, type ShortcutChanges } from '../../common/shortcuts/commands';
import { isKeys, refusal } from '../../common/shortcuts/keys';
import { fieldsOf } from '../../common/unknown-values';
import { Refusal } from '../session-control-messages';
import { manyLines, oneLine, textOf } from './knowledge-text';

export const AGENT_ACTION_NAME_MAX = 60;
const NO_ACTION = 'There is no such action.';
const SELECT = 'SELECT id, profileId, name, prompt, opens, shortcut, sortOrder FROM agent_profile_actions';

export interface ActionDeps {
  db: Database.Database;
  /** What the user changed of the app's shortcuts, and whether this is a Mac. */
  shortcutChanges: () => ShortcutChanges;
  mac: boolean;
  newId(): string;
}

function opensOf(value: unknown): AgentAction['opens'] {
  if (value !== 'ask' && value !== 'session') throw new Refusal('An action opens a question or a session.');
  return value;
}

export class AgentActionBook {
  readonly #deps: ActionDeps;

  constructor(deps: ActionDeps) {
    this.#deps = deps;
  }

  /** One agent's in their order, or everyone's with null. */
  list(profileId: string | null): AgentAction[] {
    const { db } = this.#deps;
    if (profileId === null) return db.prepare<[], AgentAction>(`${SELECT} ORDER BY profileId, sortOrder, name`).all();
    return db.prepare<[string], AgentAction>(`${SELECT} WHERE profileId = ? ORDER BY sortOrder, name`).all(profileId);
  }

  get(id: string): AgentAction {
    const action = this.#deps.db.prepare<[string], AgentAction>(`${SELECT} WHERE id = ?`).get(id);
    if (!action) throw new Refusal(NO_ACTION);
    return action;
  }

  /** A new action, last of the agent's; with an id, a change of that one. */
  save(profileId: string, input: unknown): AgentAction {
    const fields = fieldsOf(input);
    const before = typeof fields.id === 'string' && fields.id ? this.get(fields.id) : null;
    if (before && before.profileId !== profileId) throw new Refusal(NO_ACTION);
    const action = this.#read(fields, before ?? this.#blank(profileId), before);
    this.#deps.db.prepare<[AgentAction]>('INSERT OR REPLACE INTO agent_profile_actions (id, profileId, name, prompt, opens, shortcut, sortOrder) VALUES (@id, @profileId, @name, @prompt, @opens, @shortcut, @sortOrder)').run(action);
    return action;
  }

  #blank(profileId: string): AgentAction {
    const sortOrder = this.list(profileId).reduce((next, one) => Math.max(next, one.sortOrder + 1), 0);
    return { id: this.#deps.newId(), profileId, name: '', prompt: '', opens: 'ask', shortcut: '', sortOrder };
  }

  /** `base` with what is given; what is left out keeps its value. */
  #read({ name, prompt, opens, shortcut }: Record<string, unknown>, base: AgentAction, before: AgentAction | null): AgentAction {
    return {
      ...base,
      name: textOf(name, 'name of an action', { max: AGENT_ACTION_NAME_MAX, clean: oneLine }),
      prompt: textOf(prompt, 'prompt of an action', { max: AGENT_ACTION_PROMPT_MAX, clean: manyLines }),
      opens: opensOf(opens ?? base.opens),
      shortcut: this.#shortcutOf(shortcut ?? base.shortcut, before),
    };
  }

  remove(id: string): AgentAction {
    const action = this.get(id);
    this.#deps.db.prepare<[string]>('DELETE FROM agent_profile_actions WHERE id = ?').run(id);
    return action;
  }

  move(id: string, toIndex: number): AgentAction {
    const action = this.get(id);
    const ids = this.list(action.profileId)
      .map((one) => one.id)
      .filter((other) => other !== id);
    ids.splice(toIndex, 0, id);
    const place = this.#deps.db.prepare<[number, string]>('UPDATE agent_profile_actions SET sortOrder = ? WHERE id = ?');
    this.#deps.db.transaction(() => {
      ids.forEach((one, index) => place.run(index, one));
    })();
    return action;
  }

  /** Whether an action may have these keys now; '' is no shortcut. */
  isFree(shortcut: string): boolean {
    try {
      this.#shortcutOf(shortcut, null);
      return true;
    } catch {
      return false;
    }
  }

  /** '' for none. One that is kept is not checked again: the app's shortcuts may have changed since. */
  #shortcutOf(value: unknown, before: AgentAction | null): string {
    if (value === '' || value === before?.shortcut) return String(value);
    if (!isKeys(value)) throw new Refusal('This is not a combination of keys.');
    const { mac } = this.#deps;
    const why = refusal(value, mac);
    if (why) throw new Refusal(why);
    if (holderOf(value, this.#deps.shortcutChanges(), mac)) throw new Refusal('A command of Axiboard has these keys. Change it in Settings › Shortcuts first.');
    if (this.list(null).some((other) => other.shortcut === value && other.id !== before?.id)) throw new Refusal('Another action has these keys.');
    return value;
  }
}
