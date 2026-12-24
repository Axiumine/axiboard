// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a tool of the voice gives the model: OwnWords, with nothing in it that
// others wrote, or OthersText, after which a spoken yes answers nothing more in
// that conversation (conversation.ts). Every tool has to say which it gives, and
// the compiler holds it to that: a text goes into OwnWords only when it is one
// of a closed list, a reference, or marked as the user's own.

/** A text the user wrote, such as the name of a project. Never the title of a session, which its agent may have written. */
export class UserText {
  readonly #text: string;

  constructor(text: string) {
    this.#text = text;
  }

  toJSON(): string {
    return this.#text;
  }
}

/** `T` with every text of unknown words turned into `never`, however deep. */
type WithoutText<T> = T extends UserText ? T : string extends T ? never : T extends object ? { [Key in keyof T]: WithoutText<T[Key]> } : T;

export class OwnWords {
  readonly #value: unknown;

  private constructor(value: unknown) {
    this.#value = value;
  }

  static of<const T>(value: T & WithoutText<T>): OwnWords {
    return new OwnWords(value);
  }

  get value(): unknown {
    return this.#value;
  }
}

/** Anything a session, a file, a page or the screen says, their titles and names too. */
export class OthersText {
  readonly #value: unknown;

  constructor(value: unknown) {
    this.#value = value;
  }

  get value(): unknown {
    return this.#value;
  }
}

export type VoiceAnswer = OwnWords | OthersText;
