// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard at the mouse and the keyboard, for the frame that says so
// (src/main/screen-control, src/renderer/views/screen-control).

import type { Unsubscribe } from './types';

/**
 * Why a control waits. 'user': somebody is at the mouse or the keyboard; 'asked': they said so, or clicked; 'screen': it was
 * locked, or everything on it was stopped; 'sure': it asks for a click on what it is about to do.
 */
export type ControlPause = 'asked' | 'user' | 'caps' | 'unseen' | 'screen' | 'sure';
export type ControlDoing = 'asking' | 'looking' | 'thinking' | 'waiting' | 'acting';
export type ControlAct = 'click' | 'double-click' | 'right-click' | 'drag' | 'scroll' | 'type' | 'keys';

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
  /** What it does once the user clicks on it; `isCalled` is the name the system gives what it is on, '' when it gives none. */
  asks: { name: ControlAct; target: string; isCalled: string; keys: string } | null;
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
}
