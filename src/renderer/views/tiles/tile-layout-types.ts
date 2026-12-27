// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes of tile-layout-model.ts: a layout's tree, its rectangles and the store that keeps the saved ones.

export type TileSplitKind = 'row' | 'col';
export interface TileSessionLeaf {
  session: string;
}
export interface TileCardsLeaf {
  cards: true;
}
export type TileLeaf = TileSessionLeaf | TileCardsLeaf;
export interface TileSplit {
  split: TileSplitKind;
  ratio: number;
  a: TileNode;
  b: TileNode;
}
export type TileNode = TileSplit | TileLeaf;
export interface TileRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface TilePoint {
  x: number;
  y: number;
}
export type TileSide = 'left' | 'right' | 'up' | 'down';
/** A saved layout, as the store gives one. */
export interface TileLayout {
  id: string;
  tree: TileNode;
  scope: string;
  updatedAt: number;
}
/** The storage the store reads and writes (localStorage, or a test's). */
export interface TileStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export interface TileStore {
  /** The layout of `scope` that holds session `id`: { id, tree, scope, updatedAt }, or null. */
  layoutOf(id: unknown, scope?: string): TileLayout | null;
  /** Saves a layout's tree; its sessions leave the scope's other layouts. */
  set(layoutId: unknown, tree: unknown, scope?: unknown): void;
  drop(layoutId: string): void;
  /** A session that changed id keeps its places; a layout that holds both ids keeps the new one only. */
  rekey(oldId: unknown, newId: unknown): void;
  /** Takes a session out of every layout. */
  forget(id: unknown): void;
  /** Every saved layout, as layoutOf gives one. */
  all(): TileLayout[];
}

/** Any value a caller may give for a node: the checks accept anything, as the classic script did. */
export type MaybeNode = TileNode | null | undefined;
/** What the store keeps of a layout. */
export interface StoredLayout {
  tree: TileNode;
  scope: string;
  updatedAt: number;
}
export type Loose = Record<string, unknown>;
/** Any node's members, so that one is read from a leaf or a split without saying first which it is. */
export interface AnyMembers {
  session?: unknown;
  cards?: unknown;
  split?: unknown;
}
