// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { DraftPlace, FileDraft, FileDraftAnswer, FileDraftKept } from '@axiboard/shared/remote/dto-drafts';

import { chooseDraft, type Restored } from './choose';
import { dropCopy, readCopy, writeCopy } from './device-copy';
import { sameText } from './place';

/** How long after the last edit the text is kept, and the longest it waits while the typing goes on: the desktop's. */
export const KEEP_DELAY_MS = 300;
export const KEEP_MAX_WAIT_MS = 2000;

/** The computer's side: null when it cannot be asked (not connected, an older one, a file of this device). */
export type DraftLink = {
  read(place: DraftPlace): Promise<FileDraftAnswer>;
  save(place: DraftPlace, draft: { content: string; base: string; seen: string | null }): Promise<FileDraftKept>;
  drop(place: DraftPlace, seen: string | null): Promise<FileDraftKept>;
};

type KeeperDeps = { key: string; place: DraftPlace | null; link: () => DraftLink | null };

/** The editor of the file, and what it is told. */
export type KeeperHost = {
  /** The text as it is in the editor now. */
  getText(): Promise<string>;
  /** The computer has another unsaved text of this file, written since: nothing is kept there until `settle`. */
  onOther(draft: FileDraft): void;
  /** The unsaved text went elsewhere: the file was saved, or the edits given up, and nothing else was typed here. */
  onGone(): void;
  /** The unsaved text was changed elsewhere, and nothing else was typed here. */
  onFollow(draft: FileDraft): void;
  /** Neither this device nor the computer could keep the text, or (null) one of them has it again. */
  onKept(problem: string | null): void;
};

/**
 * Keeps the unsaved text of one open file: first on this device, then in the computer's draft, where the other editors
 * find it. What it does goes in turn, so an answer that comes late never overtakes what was typed after it.
 */
export class DraftKeeper {
  /** The unsaved text as it was kept last; null with none. */
  latest: string | null = null;
  /** The text the computer's draft has, as far as this device knows. */
  private stored: string | null = null;
  /** The file's text the edits begin from. */
  private base = '';
  private seen: string | null = null;
  /** Typed here and not in the computer's draft yet. */
  private isAhead = false;
  /** Another draft waits for the user to choose. */
  private isHeld = false;
  /** What the computer calls the file when it says that its draft changed. */
  private id: string | null = null;
  private isToHear = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private due = 0;
  private turn: Promise<unknown> = Promise.resolve();

  private host: KeeperHost | null = null;

  constructor(private readonly deps: KeeperDeps) {}

  /** The editor whose text this keeps: before anything else. */
  serve(host: KeeperHost): void {
    this.host = host;
  }

  private inTurn<T>(run: () => Promise<T>): Promise<T> {
    const next = this.turn.then(run);
    this.turn = next.catch(() => {});
    return next;
  }

  /** The unsaved text this file was left with, here or on the computer; null with none. */
  restore(disk: string): Promise<Restored | null> {
    return this.inTurn(async () => {
      this.base = disk;
      const { key, place } = this.deps;
      const link = this.deps.link();
      const answer = link && place ? await link.read(place).catch(() => null) : null;
      if (answer?.ok) this.id = answer.id;
      const { restored, giveUp } = chooseDraft(readCopy(key), answer?.ok ? answer.draft : undefined);
      if (giveUp !== null && link && place) await link.drop(place, giveUp).catch(() => {});
      if (!restored) {
        if (answer?.ok) dropCopy(key);
        return null;
      }
      this.latest = restored.content;
      this.base = restored.base;
      this.seen = restored.seen;
      this.isHeld = restored.other !== null;
      this.isAhead = readCopy(key) !== null;
      this.stored = this.isAhead ? null : restored.content;
      return restored;
    });
  }

  /** The file's text the edits are kept against is this one now (read again, saved, or chosen over). */
  startFrom(base: string): void {
    this.base = base;
  }

  /** After an edit: kept once the typing stops, or now and then while it goes on. */
  edited(): void {
    this.isAhead = true;
    if (this.timer) clearTimeout(this.timer);
    this.due ||= Date.now() + KEEP_MAX_WAIT_MS;
    this.timer = setTimeout(() => void this.keep(), Math.max(0, Math.min(KEEP_DELAY_MS, this.due - Date.now())));
  }

  /** Keeps what is in the editor now. */
  keep(): Promise<void> {
    this.stop();
    return this.inTurn(async () => {
      let text: string;
      try {
        text = await this.host!.getText();
      } catch {
        // The editor is gone, or does not answer: what was kept last stays.
        return;
      }
      if (sameText(text, this.base)) return this.forget();
      if (this.stored !== null && sameText(text, this.stored)) return this.isKept(text);
      await this.write(text);
    });
  }

  /** The computer has this text. */
  private isKept(content: string): void {
    this.latest = content;
    this.stored = content;
    this.isAhead = this.timer !== null;
    dropCopy(this.deps.key);
  }

  private async write(content: string): Promise<void> {
    const { key, place } = this.deps;
    this.latest = content;
    // While another draft waits for a choice this one does not go on from it, and says so if it is found again.
    const isHere = await writeCopy({ key, content, base: this.base, seen: this.isHeld ? null : this.seen });
    const link = this.deps.link();
    const answer = link && place && !this.isHeld ? await link.save(place, { content, base: this.base, seen: this.seen }).catch(() => null) : null;
    if (answer?.ok) {
      this.seen = answer.stamp;
      this.isKept(content);
    } else if (answer?.code === 'CHANGED') await this.meet(content);
    this.host?.onKept(isHere || answer?.ok ? null : (answer?.error ?? 'no room on this device'));
  }

  /** The computer's draft is not the one this text goes on from. */
  private async meet(content: string): Promise<void> {
    const { place } = this.deps;
    const answer = await this.deps
      .link()
      ?.read(place!)
      .catch(() => null);
    if (!answer?.ok) return;
    this.seen = answer.draft?.stamp ?? null;
    // Saved or given up elsewhere while this was typed: it is the only unsaved text again.
    if (!answer.draft) return this.write(content);
    if (sameText(answer.draft.content, content)) return this.isKept(content);
    this.isHeld = true;
    // On this device too: that the computer's is another one is found again if the app ends before the choice.
    await writeCopy({ key: this.deps.key, content, base: this.base, seen: null });
    this.host?.onOther(answer.draft);
  }

  /** The user chose between the two: this device's text, or `other`, which the editor shows now. */
  settle(other: FileDraft | null): Promise<void> {
    return this.inTurn(async () => {
      this.isHeld = false;
      if (!other) {
        if (this.latest !== null) await this.write(this.latest);
        return;
      }
      this.base = other.base;
      this.seen = other.stamp;
      this.isKept(other.content);
    });
  }

  /** The computer says that the draft of this file changed (file-draft-changed), or is connected again. */
  hear(id?: string): Promise<void> {
    // One that waits for its turn reads what came meanwhile too.
    if (this.isToHear || (id !== undefined && id !== this.id)) return Promise.resolve();
    this.isToHear = true;
    return this.inTurn(async () => {
      this.isToHear = false;
      const { place } = this.deps;
      const link = this.deps.link();
      if (!link || !place || this.isHeld) return;
      if (this.isAhead && this.latest !== null) return this.write(this.latest);
      const answer = await link.read(place).catch(() => null);
      if (answer?.ok) this.id = answer.id;
      if (!answer?.ok || this.isAhead || (answer.draft?.stamp ?? null) === this.seen) return;
      const before = this.latest;
      this.seen = answer.draft?.stamp ?? null;
      this.latest = answer.draft?.content ?? null;
      this.stored = this.latest;
      if (!answer.draft) return before === null ? undefined : this.host?.onGone();
      this.base = answer.draft.base;
      if (before === null || !sameText(before, answer.draft.content)) this.host?.onFollow(answer.draft);
    });
  }

  /** Nothing is unsaved any more: saved, or given up. */
  drop(): Promise<void> {
    this.stop();
    return this.inTurn(() => this.forget());
  }

  private async forget(): Promise<void> {
    const { key, place } = this.deps;
    // Another draft that waits for a choice is not this text: it stays.
    const seen = this.isHeld ? null : this.seen;
    this.latest = null;
    this.stored = null;
    this.isAhead = this.timer !== null;
    this.isHeld = false;
    this.seen = null;
    this.host?.onKept(null);
    const link = this.deps.link();
    if (seen === null || !place) return dropCopy(key);
    const answer = link ? await link.drop(place, seen).catch(() => null) : null;
    if (answer) dropCopy(key);
    else await writeCopy({ key, content: null, base: this.base, seen });
  }

  /** The timer alone: the file closes, or is asked about. */
  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.due = 0;
  }
}
