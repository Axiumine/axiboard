// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { DraftPlace, FileDraft } from '@axiboard/shared/remote/dto-drafts';

/** The draft of one file on a computer, for the tests: what src/main/remote-drafts.ts answers, without the computer. */
export class ComputerDraft {
  draft: FileDraft | null = null;
  calls: string[] = [];
  private count = 0;

  /** An editor of the computer writes it. */
  type(content: string, base: string): void {
    this.draft = { content, base, stamp: `s${++this.count}` };
  }

  readonly link = {
    read: async (_place: DraftPlace) => {
      this.calls.push('read');
      return { ok: true as const, id: 'id', draft: this.draft && { ...this.draft } };
    },
    save: async (_place: DraftPlace, { content, base, seen = null }: { content: string; base: string; seen?: string | null }) => {
      this.calls.push('save');
      if ((this.draft?.stamp ?? null) !== seen) return { ok: false as const, code: 'CHANGED' as const, error: 'newer' };
      this.type(content, base);
      return { ok: true as const, stamp: this.draft!.stamp };
    },
    drop: async (_place: DraftPlace, seen: string | null = null) => {
      this.calls.push('drop');
      if (this.draft && this.draft.stamp !== seen) return { ok: false as const, code: 'CHANGED' as const, error: 'newer' };
      this.draft = null;
      return { ok: true as const, stamp: null };
    },
  };
}
