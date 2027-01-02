// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hands on a Mac: the program that has the permission for them, which is the
// one that sees too (mac/screen, screen/mac-program.ts). It does each act by
// itself, and holds the limits whatever it is asked: what may never be touched,
// whose the window is right before each thing, and the end at the first sign of
// the user. Here it is only told, and its answers read.

import { fieldsOf, isRecord } from '../../common/unknown-values';
import type { Point } from '../screen/coordinates';
import { DEBUGGED } from '../screen/debugged';
import { missingFor, turnOn } from '../screen/mac-permissions';
import { ANSWER_MS, whyOf, type MacAnswer, type MacCommand, type MacProgram } from '../screen/mac-program';
import { UNLOCK_BY_HAND } from '../screen/not-seen';
import { CANCELLED, refuse } from '../session-control-messages';
import type { HandAct } from './acts';
import type { Hands, Permit, Thing } from './hands';
import type { Target } from './native';
import { NEVER, type Never } from './never';
import { MOST_MS, type Done, type On, type Why } from './performer';

/** An act that is asked for may have to wait for the end of the one before it. */
const ACT_MS = MOST_MS + 2 * ANSWER_MS;

const FAILED = 'Axiboard could not use the mouse and the keyboard.';
const STILL_DOWN = 'A key or the mouse button may still be down. Press and release it, then try again.';
const WHY = new Map<string, string>([
  ['screen-locked', `The screen is locked, so nothing was done. ${UNLOCK_BY_HAND}`],
  ['not-unlocked', 'It was locked again meanwhile, so nothing was done.'],
  ['debugged', DEBUGGED],
  ['not-allowed', 'It is an app that Axiboard never uses, or that you did not let it use.'],
]);

const WHYS: Readonly<Record<Why, true>> = { user: true, other: true, never: true, stopped: true, caps: true, composing: true, silent: true, failed: true };
const isWhy = (value: unknown): value is Why => typeof value === 'string' && Object.hasOwn(WHYS, value);
const isNever = (value: unknown): value is Never => typeof value === 'string' && Object.hasOwn(NEVER, value);

function doneOf(told: unknown): Done {
  const { done, why, did, app, never } = fieldsOf(told);
  if (done === true) return { done };
  return {
    done: false,
    why: isWhy(why) ? why : 'failed',
    did: typeof did === 'number' ? did : null,
    ...(typeof app === 'string' ? { app } : {}),
    ...(isNever(never) ? { never } : {}),
  };
}

/** The program tells no titles: whatever has to be told apart by one, it does itself. */
function targetOf(told: unknown): Target | null {
  const { id, app, pid, bundle, isMenu } = fieldsOf(told);
  if (typeof id !== 'string' || typeof app !== 'string' || typeof pid !== 'number') return null;
  return { id, app, title: '', pid, ...(typeof bundle === 'string' ? { program: bundle } : {}), ...(isMenu === true ? { isMenu } : {}) };
}

const isThing = (told: unknown): told is Thing => isRecord(told) && typeof told.name === 'string' && typeof told.role === 'string' && typeof told.isPassword === 'boolean' && (told.isFolder === undefined || told.isFolder === true);

interface MacHandsDeps {
  program: Pick<MacProgram, 'ask' | 'tell' | 'isAllUp'>;
  /** What the program is called in the settings of macOS. */
  name: string;
}

export class MacHands implements Hands {
  private readonly deps: MacHandsDeps;
  private ends = 0;

  constructor(deps: MacHandsDeps) {
    this.deps = deps;
  }

  /** Has macOS ask the user for the permission, unless it is there. */
  askToAct(): void {
    this.deps.program.ask({ do: 'ask-to-act' }).catch(() => {
      /* The user is told once it is needed. */
    });
  }

  async begin({ apps, seconds }: Permit): Promise<void> {
    const { ends } = this;
    await this.checkUp();
    await this.ask({ do: 'begin', apps, seconds });
    if (this.ends === ends) return;
    // The end was heard before what it was to end.
    this.deps.program.tell({ do: 'end' });
    refuse(CANCELLED);
  }

  /** It does not wait its turn: it ends the act that is going on, too. */
  end(): void {
    this.ends += 1;
    this.deps.program.tell({ do: 'end' });
  }

  stop(): void {
    this.end();
  }

  async under(at: Point): Promise<Target | null> {
    return targetOf((await this.ask({ do: 'under', at })).fields.target);
  }

  async front(): Promise<Target | null> {
    return targetOf((await this.ask({ do: 'front' })).fields.target);
  }

  /** One that is gone is not found right after. */
  async raise(window: string): Promise<void> {
    try {
      await this.deps.program.ask({ do: 'raise', window });
    } catch (err) {
      if (whyOf(err) !== 'gone') this.refuse(err);
    }
  }

  /** Fails when the program is gone, and nobody can say how far it came; with a word for the user when what it had down may still be. */
  async act(act: HandAct, { id, app }: On): Promise<Done> {
    try {
      const { fields } = await this.deps.program.ask({ do: 'act', act, on: { id, app } }, ACT_MS);
      return doneOf(fields.act);
    } catch (err) {
      await this.checkUp();
      throw err;
    }
  }

  async whatIs(at: Point | null): Promise<Thing | null> {
    const {
      fields: { thing },
    } = await this.ask({ do: 'what-is', ...(at ? { at } : {}) });
    return isThing(thing) ? thing : null;
  }

  async clipboardCount(): Promise<number | null> {
    const {
      fields: { copies },
    } = await this.ask({ do: 'copies' });
    return typeof copies === 'number' ? copies : null;
  }

  private async checkUp(): Promise<void> {
    if (!(await this.deps.program.isAllUp())) refuse(STILL_DOWN);
  }

  private async ask(command: MacCommand): Promise<MacAnswer> {
    try {
      return await this.deps.program.ask(command);
    } catch (err) {
      return this.refuse(err);
    }
  }

  private refuse(err: unknown): never {
    const why = whyOf(err);
    const missing = missingFor(why);
    if (!missing) return refuse(WHY.get(why) ?? FAILED);
    this.askToAct();
    return refuse(turnOn(missing, this.deps.name));
  }
}
