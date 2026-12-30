// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Settings page shows beside a setting while it is being saved, as
// state of the form (the legacy page created and removed nodes for these):
// the note after the label ("Saved" for a moment, or why the change was
// refused), the notice under the description, and which CLI toggle is the last
// one on (kept on, with its description replaced). The form's components read
// it with useSyncExternalStore; behaviour.ts sets it.
import { flushSync } from 'react-dom';

/** The note after a label: its text (empty once "Saved" has timed out, the element stays) and whether it is an error. */
export type FieldNote = { text: string; error: boolean };

/** How long "Saved" stays beside a setting. */
export const SAVED_NOTE_MS = 1500;
/** How long a notice stays under a setting's description. */
export const NOTICE_MS = 8000;

export class FieldState {
  private notes = new Map<string, FieldNote>();
  private notices = new Map<string, string>();
  private noteTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private noticeTokens = new Map<string, number>();
  private locked: ReadonlySet<string> = new Set();
  private listeners = new Set<() => void>();
  private noticeCount = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The page shows each change at once, as the legacy DOM edits did. */
  private emit(): void {
    flushSync(() => {
      for (const l of [...this.listeners]) l();
    });
  }

  noteOf = (slot: string): FieldNote | undefined => this.notes.get(slot);
  noticeOf = (slot: string): string | undefined => this.notices.get(slot);
  isLocked = (harness: string): boolean => this.locked.has(harness);

  private setNote(slot: string, note: FieldNote): void {
    clearTimeout(this.noteTimers.get(slot));
    this.noteTimers.delete(slot);
    this.notes.set(slot, note);
  }

  noteSaved(slot: string): void {
    this.setNote(slot, { text: 'Saved', error: false });
    this.noteTimers.set(
      slot,
      setTimeout(() => {
        this.noteTimers.delete(slot);
        const note = this.notes.get(slot);
        if (note) {
          this.notes.set(slot, { ...note, text: '' });
          this.emit();
        }
      }, SAVED_NOTE_MS),
    );
    this.emit();
  }

  noteError(slot: string, message: string): void {
    this.setNote(slot, { text: message, error: true });
    this.emit();
  }

  /** A notice replaces the one before it; each goes by itself after NOTICE_MS. */
  notice(slot: string, text: string): void {
    const token = ++this.noticeCount;
    this.noticeTokens.set(slot, token);
    this.notices.set(slot, text);
    setTimeout(() => {
      // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a count of the notices shown, which is no secret
      if (this.noticeTokens.get(slot) !== token) return;
      this.notices.delete(slot);
      this.emit();
    }, NOTICE_MS);
    this.emit();
  }

  /** The CLI toggles that are the last one on. */
  setLocked(harnesses: ReadonlySet<string>): void {
    const same = harnesses.size === this.locked.size && [...harnesses].every((h) => this.locked.has(h));
    if (same) return;
    this.locked = harnesses;
    this.emit();
  }
}
