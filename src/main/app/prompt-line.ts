// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stands in the prompt of each session's terminal, as far as what was written to it tells: what Axiboard put there
// (app/draft-into.ts) and nobody sent yet, and whether a message is on its way, its Enter still to come. Everything that
// types writes through pty-guard.ts, which tells this. So a draft waits for a message to be wholly out, and a message
// that comes finds the draft: nothing is sent that nobody saw. In memory alone.
import { fieldsOf } from '../../common/unknown-values';
import { typedText } from '../squad-delivery';

/** A message whose Enter has not come within this is given up: as long as a phone far away may take. */
const MESSAGE_MS = 10_000;
/** How long after a phone was told of a draft what it sends goes with it. */
const TOLD_MS = 60_000;
/** As much of a draft as a phone's alert shows. */
const SHOWN = 300;

const PASTE_START = '\u001b[200~';
const PASTE_END = '\u001b[201~';
const NEW_LINE = '\u001b\r';
/** A paste too long for one write comes in pieces, each about as long as the computer takes. */
const PIECE = 65_535;
/** A terminal says that its window has the focus, or not: nobody typed. */
const FOCUS: ReadonlySet<string> = new Set(['\u001b[I', '\u001b[O']);

interface Line {
  /** What Axiboard put in the prompt and was not sent; '' for nothing. */
  draft: string;
  /** The prompt holds that and nothing else, so it can be taken out. */
  isAlone: boolean;
  /** Something was written since the last Enter, or none was seen: the prompt may hold it. */
  isTouched: boolean;
  /** The last write was a piece of a paste that goes on. */
  isPasting: boolean;
  /** When a message began whose Enter has not come; -Infinity for none. */
  messageAt: number;
  /** When each phone was told of the draft. */
  told: Map<string, number>;
}

const lines = new WeakMap<object, Line>();

function lineOf(session: object): Line {
  let line = lines.get(session);
  if (!line) {
    line = { draft: '', isAlone: false, isTouched: true, isPasting: false, messageAt: -Infinity, told: new Map() };
    lines.set(session, line);
  }
  return line;
}

/** What was written but its pastes, whose new lines send nothing. */
function outsidePastes(data: string): string {
  const [first = '', ...pasted] = data.split(PASTE_START);
  const after = pasted.map((part) => {
    const end = part.indexOf(PASTE_END);
    return end < 0 ? '' : part.slice(end + PASTE_END.length);
  });
  return first + after.join('');
}

/** The CLI asks something in its terminal: a key answers that, and what stands at the prompt stays there. */
export function isAsking(session: object): boolean {
  const { _titleAttention, _needsAttention } = fieldsOf(session);
  return !!_titleAttention || !!_needsAttention;
}

/** Enter sends what the prompt holds, and Ctrl+C clears it. */
function isSent(data: string): boolean {
  const typed = outsidePastes(data).replaceAll(NEW_LINE, '');
  return typed.includes('\r') || typed.includes('\u0003');
}

/** More than one key's worth at once, as a message or a paste: a terminal's own answers start with Escape. */
function isMessage(data: string): boolean {
  if (data.includes(PASTE_START)) return true;
  return !data.startsWith('\u001b') && Array.from(typedText(data)).filter((char) => char >= ' ' && char !== '\u007f').length > 1;
}

/** Something was written to the session's terminal, whoever wrote it. */
export function noteWrite(session: object, data: string): void {
  if (FOCUS.has(data)) return;
  const line = lineOf(session);
  const typed = line.isPasting ? PASTE_START + data : data;
  line.isPasting = data.length >= PIECE && typed.lastIndexOf(PASTE_START) > typed.lastIndexOf(PASTE_END);
  if (isSent(typed) && !isAsking(session)) {
    Object.assign(line, { draft: '', isAlone: false, isTouched: false, messageAt: -Infinity });
    return;
  }
  line.isAlone = false;
  line.isTouched = true;
  if (data === '\u0015') line.messageAt = -Infinity;
  else if (isMessage(typed)) line.messageAt = performance.now();
}

export const isMessageComing = (session: object): boolean => performance.now() - lineOf(session).messageAt < MESSAGE_MS;

/** Whether a draft put now would be all the prompt holds, with any put before it. */
export function wouldBeAlone(session: object): boolean {
  const { draft, isAlone, isTouched } = lineOf(session);
  return draft ? isAlone : !isTouched;
}

/** A draft went in the prompt; `isAlone` as wouldBeAlone said just before. */
export function holdDraft(session: object, text: string, isAlone: boolean): void {
  const line = lineOf(session);
  line.draft = line.draft ? `${line.draft}\n${text}` : text;
  line.isAlone = isAlone;
  line.messageAt = -Infinity;
  line.told.clear();
}

/** What waits in a prompt, and whether it is all that is there. */
export interface Waiting {
  text: string;
  canDrop: boolean;
}

type Claim = { waiting: Waiting } | { waiting: null; draft: string };

/**
 * A message is about to be typed. With a draft that `seen` is not, that draft is the answer and nothing changes; else the
 * message has its turn, drafts wait for its Enter, and the draft there was is given back. `drop`: it is to be taken out,
 * which is answered with the draft too where it is not alone.
 */
export function claimPrompt(session: object, seen: string | null, drop: boolean): Claim {
  const line = lineOf(session);
  const { draft } = line;
  // No key that takes the draft out goes into a question.
  const isAlone = line.isAlone && !isAsking(session);
  if (draft && (draft !== seen || (drop && !isAlone))) return { waiting: { text: draft, canDrop: isAlone } };
  if (drop) line.draft = '';
  line.messageAt = performance.now();
  return { waiting: null, draft };
}

/**
 * Why what a phone types does not reach a prompt that holds a draft: a phone's Chat does not show it. The phone is told
 * once what is there, and what it sends after that goes with it.
 */
export function unseenByPhone(session: object, data: string, phone: unknown): string | null {
  const line = lineOf(session);
  if (!line.draft || isAsking(session) || (data !== '\r' && !isMessage(data))) return null;
  const device = String(fieldsOf(fieldsOf(phone).device).id);
  if (performance.now() - (line.told.get(device) ?? -Infinity) < TOLD_MS) return null;
  line.told.set(device, performance.now());
  const shown = line.draft.length > SHOWN ? `${line.draft.slice(0, SHOWN)}…` : line.draft;
  return `Not typed: the prompt of this session holds text that was not sent: “${shown.replaceAll('\n', ' ')}”. Look at the terminal. Send again and what you send goes after it.`;
}
