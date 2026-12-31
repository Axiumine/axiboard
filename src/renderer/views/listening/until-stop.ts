// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A dictation that goes on until the user stops it, wherever they go meanwhile:
// what was said goes where the focus is at the stop, or in the clipboard when it
// is in no field. With "Write while I speak" each sentence goes where the focus
// is as it is said, and those said with the focus nowhere wait for the next one,
// or for the stop. Nothing that is dictated is a command, whatever it says.
//
// One that is cut short, as nobody is in front of the computer any more, writes
// nothing: its words stay on the page to be copied (DictationNotice.tsx).
import { asOneLine } from '../../../common/one-line';
import type { ListeningNow } from '../../../common/ipc/listening-api';
import { ObservableValue } from '../../state/observable';
import { openDictation } from './dictation';
import type { OpenDictation } from './dictation';
import { tellNews } from './dictation-news';
import { sessionInView, targetOfFocus } from './dictation-target';
import type { DictationTarget } from './dictation-target';
import { fetchFirstEngine } from './first-engine';
import type { ComingEngine } from './first-engine';
import { elementInFocus } from './focused-field';
import { barPlace, frameOf, viewOf } from './floating-place';
import { writeInField } from './write-in-field';

/** Where the bar of a dictation is: at a corner of a window. */
export interface BarPlace {
  view: Window;
  left: number;
  top: number;
}

/** 'coming': its engine is being downloaded. 'over': only `told` is left to read. */
type Phase = 'coming' | 'open' | 'writing' | 'over';

export interface ShownDictation {
  at: BarPlace;
  phase: Phase;
  /** What was said and is written nowhere yet. */
  words: string;
  coming: ComingEngine | null;
  /** How it ended, when its words are not where the user looks. */
  told: string;
}

const NO_FIELD = 'No field was selected.';
const IN_CLIPBOARD = 'What you said is in the clipboard.';
const NO_VOICE = 'No voice was heard.';
/** For how long the bar says how it ended. */
const TOLD_MS = 5000;

/** The dictation of this page, for its bar. */
export const dictation = new ObservableValue<ShownDictation | null>(null);

const joined = (before: string, text: string): string => asOneLine(`${before} ${text}`);

/** Why the words are not there, or null. */
async function put(target: DictationTarget, words: string): Promise<string | null> {
  if ('field' in target) return writeInField(target.field, words) ? null : 'The field takes no text now.';
  return (await window.api.putDictated(target.sessionId, words)).error;
}

/** Beside what the dictation was opened from, or low in the window with nothing. */
function placeOf(from: Element | null): BarPlace {
  const view = viewOf(from);
  return { view, ...barPlace(from && frameOf(from).getBoundingClientRect(), view) };
}

class UntilStop {
  private readonly at: BarPlace;
  /** The session whose own button opened it, or ended it. */
  private session: string | null;
  /** What had the focus at the stop: the button that was pressed may have taken it, and be gone. */
  private atStop: Element | null = null;
  private phase: Phase = 'open';
  private words = '';
  private coming: ComingEngine | null = null;
  private microphone: OpenDictation | null = null;
  private hasHeard = false;
  private isLive = false;
  private cutBy: string | null = null;
  /** The sentences go in one after the other. */
  private written = Promise.resolve();
  private readonly stopFollowing: () => void;

  constructor(from: Element | null, session: string | null) {
    this.at = placeOf(from);
    this.session = session;
    this.stopFollowing = window.api.onListeningChanged((now) => {
      this.follow(now);
    });
  }

  start(): void {
    void window.api.getListening().then((now) => {
      this.follow(now);
    });
    this.listen();
  }

  /** The settings, as they are now. */
  private follow(now: ListeningNow | null): void {
    const wasLive = this.isLive;
    this.isLive = now?.dictation.isLive ?? false;
    // Not at every news of the microphone: what waits must not fall in the first field that is clicked.
    if (this.isLive && !wasLive) this.writeNow();
  }

  isOver(): boolean {
    return this.phase === 'over';
  }

  get isComing(): boolean {
    return this.phase === 'coming';
  }

  private listen(): void {
    this.phase = 'open';
    this.microphone = openDictation(
      { isUntilStop: true },
      {
        onText: (text) => {
          this.hear(text);
        },
        onKept: (text, why) => {
          this.cutBy = why;
          this.hear(text);
        },
        onEnd: (problem) => {
          void this.end(problem);
        },
        onNoEngine: () => {
          void this.fetchEngine();
        },
      },
    );
    this.show();
  }

  /** No more audio: the last words still come. `session`: the one whose button was clicked. */
  stop(session: string | null): void {
    if (this.phase !== 'open') return;
    this.session = session ?? this.session;
    this.atStop = elementInFocus();
    this.phase = 'writing';
    this.microphone?.finish();
    this.show();
  }

  /** Throws away what is not written yet. */
  cancel(): void {
    if (this.isComing && this.coming) void window.api.cancelSpeechDownload(this.coming.id);
    this.microphone?.finish();
    this.close();
  }

  private hear(text: string): void {
    if (this.isOver()) return;
    this.hasHeard ||= text !== '';
    this.words = joined(this.words, text);
    if (this.isLive) this.writeNow();
    this.show();
  }

  /** Where words go now: where the focus is, or was at the stop, else in the session whose button was clicked, as long as it is in view. */
  private target(): DictationTarget | null {
    const target = targetOfFocus(elementInFocus()) ?? targetOfFocus(this.atStop);
    if (target) return target;
    return this.session !== null && sessionInView() === this.session ? { sessionId: this.session } : null;
  }

  /** Writes what waits, if there is where. */
  private writeNow(): void {
    const target = this.words === '' || this.cutBy !== null ? null : this.target();
    if (!target) return;
    const { words } = this;
    this.words = '';
    this.written = this.written.then(async () => {
      // What was not taken waits for another place.
      if ((await put(target, words)) !== null) this.words = joined(words, this.words);
      this.show();
    });
  }

  /** The bar is where the user is: a microphone that opens by itself behind their back is not what they asked for. */
  private isInSight(): boolean {
    const { document: page } = this.at.view;
    return page.visibilityState === 'visible' && page.hasFocus();
  }

  private async fetchEngine(): Promise<void> {
    this.microphone = null;
    this.phase = 'coming';
    this.show();
    const { isHere, news } = await fetchFirstEngine((engine) => {
      this.coming = engine;
      this.show();
    });
    this.coming = null;
    if (this.isOver()) return;
    if (isHere && this.isInSight()) this.listen();
    else this.close(news);
  }

  private async end(problem: string | null): Promise<void> {
    if (this.isOver()) return;
    this.phase = 'writing';
    this.show();
    await this.written;
    // It was cancelled while its last sentence went in.
    if (this.isOver()) return;
    const { words, cutBy } = this;
    if (cutBy !== null) {
      tellNews(cutBy, words);
      this.close();
    } else if (words !== '') this.close(await this.deliver(words));
    // What goes wrong with the microphone is said by its sign.
    else this.close(this.hasHeard || problem !== null ? '' : NO_VOICE);
  }

  /** The words of the end, and what to tell of them: '' when they are where the user is. */
  private async deliver(words: string): Promise<string> {
    const target = this.target();
    const why = target ? await put(target, words) : NO_FIELD;
    if (why === null || this.isOver()) return '';
    await window.api.writeClipboard(words);
    return `${why} ${IN_CLIPBOARD}`;
  }

  private close(told = ''): void {
    this.phase = 'over';
    this.stopFollowing();
    if (now !== this) return;
    now = null;
    const last = told === '' ? null : this.shown(told);
    dictation.set(last);
    if (last)
      setTimeout(() => {
        if (dictation.get() === last) dictation.set(null);
      }, TOLD_MS);
  }

  private shown(told: string): ShownDictation {
    const { at, phase, words, coming } = this;
    return { at, phase, words, coming, told };
  }

  private show(): void {
    if (now === this) dictation.set(this.shown(''));
  }
}

let now: UntilStop | null = null;

/** A click on a microphone: open, or end the one that is open. `from`: the field it is on, or the button of `session`. */
export function toggleDictation(from: Element | null, session: string | null): void {
  if (now) {
    // The same click takes back the download that the first one started.
    if (now.isComing) now.cancel();
    else now.stop(session);
    return;
  }
  now = new UntilStop(from, session);
  now.start();
}

/** Ends the one that is open; false when there is none. A download goes on. */
export function stopDictation(): boolean {
  now?.stop(null);
  return now !== null;
}

export function cancelDictation(): void {
  now?.cancel();
}

/** The bar that only says how it ended goes away. */
export function closeBar(): void {
  if (!now) dictation.set(null);
}
