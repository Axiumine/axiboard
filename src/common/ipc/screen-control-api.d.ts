// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard at the mouse and the keyboard, for the frame that says so
// (src/main/screen-control, src/renderer/views/screen-control).

import type { Unsubscribe } from './types';

/**
 * Why a control waits. 'user': somebody is at the mouse or the keyboard; 'asked': they said so, or clicked; 'screen': it was
 * locked, or everything on it was stopped; 'sure': it asks for a click on what it is about to do; 'still': it waited, and
 * nothing changed in the window.
 */
export type ControlPause = 'asked' | 'user' | 'caps' | 'composing' | 'unseen' | 'screen' | 'sure' | 'still';
export type ControlDoing = 'asking' | 'looking' | 'thinking' | 'waiting' | 'acting';
export type ControlAct = 'click' | 'double-click' | 'right-click' | 'drag' | 'scroll' | 'type' | 'keys';

/**
 * What there is to know before a yes. 'opens': it may open a file, and so start a program; 'again': it was pressed, or
 * typed there, before in this step; 'same': it was done three times in a row, and nothing changed; 'still': it was scrolled
 * three times, and nothing moved; 'twice': one click is enough for it; 'no-field': the system says that nothing is written
 * there; 'unnamed': it is a field without a name, and the yes is for all of those of its window, until the step ends.
 */
export type ControlWarning = 'opens' | 'again' | 'same' | 'still' | 'twice' | 'no-field' | 'unnamed';

/** What it does once the user clicks on it. The names are to be put between quotes: they have none. */
export interface ControlQuestion {
  name: ControlAct;
  target: string;
  /** The name the system gives what it is on; '' when it gives none. */
  isCalled: string;
  keys: string;
  /** What it types, all of it. */
  text: string;
  /** What it may lead to, as far as its names say. */
  may: ('deletes' | 'moves' | 'overwrites' | 'publishes')[];
  warns: ControlWarning[];
  /** The picture where it goes, or of the whole window: as wide as `width`, with the place as a part of its sides, from 0 to 1. */
  seen: { image: string; width: number; at: { x: number; y: number } | null }[];
  /** Where that is: the program and the title of the window and, when `seen` is only a part of it, all of it in small with the same places. */
  where: { app: string; title: string; whole: { image: string; width: number; places: { x: number; y: number }[] } | null };
}

/** A control as the user sees it. */
export interface ControlNow {
  /** By its name in the plan. */
  app: string;
  /** The place of the step, from 1, and what it says. */
  place: number;
  text: string;
  doing: ControlDoing | 'paused';
  why: ControlPause | null;
  /** What it does now, or did last; `target` is what whoever thinks calls it. */
  act: { name: ControlAct; target: string } | null;
  asks: ControlQuestion | null;
  /** Null until it has the user's yes. */
  leftMs: number | null;
  /** Who gets the pictures, and how many went; null when they stay on this computer. */
  sent: { to: string; pictures: number } | null;
}

/** 'do-it': the user's yes to what it asks about. */
export type ControlAsk = 'pause' | 'resume' | 'stop' | 'do-it';

export interface ScreenControlApi {
  /** Null when nothing is controlled, and for any page but the frame. */
  getScreenControl(): Promise<ControlNow | null>;
  onScreenControlChanged: (callback: (now: ControlNow | null) => void) => Unsubscribe;
  askScreenControl(what: ControlAsk): Promise<void>;
  /** The phones that may say yes to the screen of this Mac (src/main/screen/signed-yes.ts). `isHere` is false on a computer that takes no such yes. */
  getScreenPhones(): Promise<{ isHere: boolean; phones: { id: string; name: string }[] }>;
  /** The system asks an administrator first. */
  removeScreenPhone(id: string): Promise<{ ok: true } | { ok: false; why: string }>;
}
