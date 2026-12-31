// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's live React roots (D2b). Every part of the tab that the
// legacy code drew with `element.innerHTML = …` (the tab, the inline and
// docked details, the open file, the Branches menu, the settings drawer, the
// comparison) is now a React root on that element, drawn before the call
// returns (the callers read and wire the DOM right after, as they did after
// innerHTML).
//
// A draw with `keep` (D2b-2) reconciles: the elements of the last draw stay
// (stable keys per commit, row and file), so the scroll, the focus and what is
// typed survive it, and the components listen through their own handlers,
// reading the project, the state and the tab's body from GgDrawContext. A
// draw without it is a new generation (a new key at the top of the root):
// every element is new, as after an innerHTML.
import { Fragment, createContext, useContext, useSyncExternalStore } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { ReactNode } from 'react';
import { isMounted, mountIsland, unmountIsland } from '../../app/mount';
import type { GgProject, GgState } from './types';
import { overlayTarget } from '../../ui/overlay-target';
import { releaseFileViewersIn, releaseGoneFileViewers } from './file-viewers';
import { present } from '../../../common/present';

let generation = 0;

/** What a drawn part's handlers act on: the tab's project and state, the tab's body, and the number of the draw. */
export interface GgDraw {
  project: GgProject;
  state: GgState;
  body: HTMLElement;
  /** Counts the draws of the container: a control keyed by it is new at each draw, as after an innerHTML. */
  draw: number;
}

export const GgDrawContext = createContext<GgDraw | null>(null);

/** The project, the state and the body the part was drawn for (null when drawn as static markup, by the tests' builders). */
export function useGgDraw(): GgDraw | null {
  return useContext(GgDrawContext);
}

export interface GgDrawOptions {
  /** Reconcile with the last draw instead of making every element new. */
  keep?: boolean;
  /** What the handlers act on: given, the node is drawn under GgDrawContext. */
  ctx?: Omit<GgDraw, 'draw'>;
}

const draws = new WeakMap<Element, number>();
const keptKey = new WeakMap<Element, number>();

/** The top-level nodes each container held after its last draw. */
const drawn = new WeakMap<Element, ChildNode[]>();

/** The nodes the last draw left in `container`, when they are no longer what it holds (null: they still are). */
function changedSinceDraw(container: Element): ChildNode[] | null {
  const last = drawn.get(container);
  if (!last) return null;
  const now = container.childNodes;
  if (now.length !== last.length) return last;
  for (let i = 0; i < last.length; i++) if (now[i] !== last[i]) return last;
  return null;
}

/** What was done to `container` since its last draw, which left `last` in it, goes before the next one. */
function dropForeignNodes(container: Element, last: ChildNode[]): void {
  // Not drawn as the root left it, so the root did draw it.
  if (last.every((node) => node.parentNode === container)) {
    // Only additions (an element put in after the draw): they go, as with an innerHTML.
    const kept = new Set<ChildNode>(last);
    for (const node of Array.from(container.childNodes)) if (!kept.has(node)) container.removeChild(node);
    return;
  }
  // Something else replaced what the root drew (an innerHTML of code that
  // does not know the root): put the root's nodes back for React to let go
  // of them, then draw over what is there, as an innerHTML would.
  const foreign = Array.from(container.childNodes);
  container.replaceChildren(...last);
  unmountIsland(container, { sync: true });
  container.replaceChildren(...foreign);
}

/** The key the draw is made under: the last one where the elements are kept, else a new generation. */
function drawKey(container: Element, keep: boolean): number {
  let key = keep && isMounted(container) ? keptKey.get(container) : undefined;
  if (key === undefined) {
    generation += 1;
    key = generation;
  }
  if (keep) keptKey.set(container, key);
  else keptKey.delete(container);
  return key;
}

/**
 * Draws `node` as the whole content of `container`, before returning: the
 * live React root of that element (`null` empties it). A container that is
 * not an element (a test's stand-in) is left as it is.
 */
export function gitGraphDraw(container: Element | null | undefined, node: ReactNode, opts: GgDrawOptions = {}): void {
  if (!container || (container as Node).nodeType !== 1) return;
  releaseRoots(container, !!opts.keep);
  const last = isMounted(container) ? changedSinceDraw(container) : null;
  if (last) dropForeignNodes(container, last);
  const draw = (draws.get(container) || 0) + 1;
  draws.set(container, draw);
  const key = drawKey(container, !!opts.keep);
  const content = opts.ctx ? <GgDrawContext.Provider value={{ ...opts.ctx, draw }}>{node}</GgDrawContext.Provider> : node;
  mountIsland(container, <Fragment key={key}>{content}</Fragment>, { sync: true });
  drawn.set(container, Array.from(container.childNodes));
  live.add(container);
}

/** How many times `container` was drawn. */
export function gitGraphDrawCount(container: Element | null | undefined): number {
  return (container && draws.get(container)) || 0;
}

/** The containers that hold a root. */
const live = new Set<Element>();

/**
 * Before `container` is drawn: the roots inside it (the details drawn into the
 * table, the compare slot…) are about to go with what it holds, and the roots
 * of a tab no longer in the document (the Git view drew another one) are left
 * behind: unmount them, so their components stop listening.
 */
function releaseRoots(container: Element, keep: boolean): void {
  for (const other of [...live]) {
    // A draw that keeps its elements keeps the roots drawn into them.
    if (other !== container && ((!keep && container.contains(other)) || !other.isConnected)) gitGraphUndraw(other);
  }
  // The same for the viewers of the editor in them: destroyed, they let go of their listeners on window.
  if (!keep) releaseFileViewersIn(container);
  releaseGoneFileViewers();
}

/** Lets the root of `container` go (its content goes with it). */
export function gitGraphUndraw(container: Element | null | undefined): void {
  if (!container || (container as Node).nodeType !== 1) return;
  const last = isMounted(container) ? changedSinceDraw(container) : null;
  if (last) container.replaceChildren(...last);
  unmountIsland(container, { sync: true });
  drawn.delete(container);
  live.delete(container);
  keptKey.delete(container);
}

// --- Parts that redraw on their own ---
//
// A few parts change without the tab being drawn again (the legacy code
// patched them in place): the ticked count and the compare buttons after a
// tick, an avatar once its URL arrives. A component reads such a part with
// useGitGraphTopic(owner, topic) and redraws when gitGraphNotify(owner, topic)
// is called, before that call returns.

const topics = new WeakMap<object, Map<string, { version: number; listeners: Set<() => void> }>>();

function topicOf(owner: object, name: string): { version: number; listeners: Set<() => void> } {
  let byName = topics.get(owner);
  if (!byName) {
    byName = new Map();
    topics.set(owner, byName);
  }
  let topic = byName.get(name);
  if (!topic) {
    topic = { version: 0, listeners: new Set() };
    byName.set(name, topic);
  }
  return topic;
}

/** Redraws the components that read `topic` of `owner`, before returning. */
export function gitGraphNotify(owner: object, name: string): void {
  const topic = topicOf(owner, name);
  topic.version += 1;
  if (!topic.listeners.size) return;
  flushSync(() => {
    for (const listener of [...topic.listeners]) listener();
  });
}

/** The component redraws whenever gitGraphNotify(owner, topic) is called. */
export function useGitGraphTopic(owner: object, name: string): number {
  const topic = topicOf(owner, name);
  const read = () => topic.version;
  return useSyncExternalStore(
    (listener) => {
      topic.listeners.add(listener);
      return () => {
        topic.listeners.delete(listener);
      };
    },
    read,
    read,
  );
}

// --- Overlays at the end of the body ---
//
// An overlay the legacy code appended to document.body (the comparison's
// popup, the expanded file) is drawn by a root that has no element of its own
// (it hangs on a document fragment) through a portal into the body: the body
// gets the overlay and nothing else, at its end, as appendChild put it.

const bodyRoots = new WeakMap<Element, Root>();

/**
 * Draws `node` (one element) at the end of the body, before returning; returns that element.
 * `dialog`: it is a `*-overlay` dialog (its element carries data-react-owned): the main window
 * comes forward, once, when the user last pressed in the sidebar's window (ui/overlay-target.ts).
 */
export function gitGraphDrawInBody(node: ReactNode, doc: Document = document, { dialog = false }: { dialog?: boolean } = {}): HTMLElement {
  if (dialog) overlayTarget('dialog', { reveal: true });
  const root = createRoot(doc.createDocumentFragment());
  flushSync(() => root.render(createPortal(node, doc.body)));
  const el = present(doc.body.querySelector<HTMLElement>(':scope > :last-child'), 'overlay just drawn');
  bodyRoots.set(el, root);
  return el;
}

/** Takes an overlay drawn by gitGraphDrawInBody out of the body, and lets its root go. */
export function gitGraphUndrawInBody(el: Element | null | undefined): void {
  if (!el) return;
  const root = bodyRoots.get(el);
  if (!root) {
    el.remove();
    return;
  }
  bodyRoots.delete(el);
  // Taken out by something else already: nothing of the root is left in the page.
  if (el.parentNode === el.ownerDocument.body) flushSync(() => root.unmount());
}

// --- Hosts drawn by the tab, shown and placed by their parts ---
//
// The details' dock and the settings drawer are elements of the tab's root
// that other parts show, hide and place (the record docked, the drawer opened
// under the toolbar). For a host the tab drew, that is the tab's state: its
// style redraws, and a draw of the tab starts it again hidden, as a new
// element was. A host the tab did not draw (a test's) gets the style written.

const heldHosts = new WeakMap<Element, Element>();
const hostStyles = new WeakMap<Element, { style: Record<string, string>; draw: number }>();

/** `el` is a host the tab of `body` draws (GitGraphPanelHosts). */
export function gitGraphHoldHost(el: Element, body: Element): void {
  heldHosts.set(el, body);
}

/** Shows, hides or places a host: `change` is style properties in camelCase (display, top, maxHeight). */
export function gitGraphHostStyle(el: HTMLElement | null | undefined, change: Record<string, string>): void {
  if (!el) return;
  const body = heldHosts.get(el);
  if (!body) {
    for (const [name, value] of Object.entries(change)) Reflect.set(el.style, name, value);
    return;
  }
  const draw = gitGraphDrawCount(body);
  const prev = hostStyles.get(el);
  hostStyles.set(el, { style: { ...(prev && prev.draw === draw ? prev.style : { display: 'none' }), ...change }, draw });
  gitGraphNotify(el, 'host');
}

/** The style of a host as its parts left it in the tab's draw `draw` (null: as drawn). */
export function gitGraphHostStyleOf(el: Element | null, draw: number): Record<string, string> | null {
  const held = el ? hostStyles.get(el) : undefined;
  return held && held.draw === draw ? held.style : null;
}
