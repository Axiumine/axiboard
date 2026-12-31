// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The JSON reader's tree (json-reader.ts, renderTree) as React: one component
// per node, with the same elements, classes and text the hand-built tree had.
// A container's children are rendered when it is first opened, a page at a time,
// so a large file costs only what is on screen; they stay once built, even when
// it is closed.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { JsonReaderNode, JsonReaderState } from './json-reader';
import { present } from '../../../common/present';

// The top level opens its containers only while there are few of them.
const AUTO_OPEN_CHILDREN = 20;
// A container draws this many children when it opens, and this many more each time "Show more" is pressed: the
// top level of a file with 100,000 items drawn at once would freeze the window.
const PAGE_SIZE = 500;

interface NodeKey {
  name: string | number;
  index?: boolean;
  duplicate?: boolean;
}

function childCount(node: JsonReaderNode): number {
  if (node.type === 'object') return node.entries.length;
  if (node.type === 'array') return node.items.length;
  return 0;
}

function scalarText(node: JsonReaderNode): string {
  if (node.type === 'string') return JSON.stringify(node.value);
  if (node.type === 'number') return node.text;
  if (node.type === 'boolean') return String(node.value);
  return 'null';
}

function Key({ field }: Readonly<{ field: NodeKey | null }>): ReactElement | null {
  if (!field) return null;
  const classes = field.index ? 'json-reader-key json-reader-index' : 'json-reader-key';
  return (
    <>
      <span className={field.duplicate ? `${classes} json-reader-dup` : classes} title={field.duplicate ? 'Duplicate key. Most JSON readers keep only the last one.' : undefined}>
        {field.index ? String(field.name) : JSON.stringify(field.name)}
      </span>
      <span className="json-reader-colon">: </span>
    </>
  );
}

/** A value with nothing to open. */
function LeafRow({ field, className, text }: Readonly<{ field: NodeKey | null; className: string; text: string | undefined }>): ReactElement {
  return (
    <div className="json-reader-row json-reader-leaf">
      <Key field={field} />
      <span className={className}>{text}</span>
    </div>
  );
}

/** What the `count` children of a container are called. */
function nounOf(type: 'object' | 'array', count: number): string {
  if (type === 'object') return count === 1 ? 'key' : 'keys';
  return count === 1 ? 'item' : 'items';
}

interface NodeProps {
  node: JsonReaderNode;
  field: NodeKey | null;
  path: string;
  depth: number;
  open: Set<string>;
  firstRender: boolean;
  siblings: number;
}

function Node({ node, field, path, depth, open, firstRender, siblings }: Readonly<NodeProps>): ReactElement {
  const count = childCount(node);
  const container = node.type === 'object' || node.type === 'array';
  // First render: the top is open, and its containers too while there are
  // few. After that (a reload, a buffer edit) whatever the user left open.
  const [isOpen, setOpen] = useState(() => {
    if (!container || !count) return false;
    const start = firstRender ? depth === 0 || (depth === 1 && siblings <= AUTO_OPEN_CHILDREN) : open.has(path);
    if (start) open.add(path);
    return start;
  });
  const [built, setBuilt] = useState(isOpen);

  if (node.type !== 'object' && node.type !== 'array') {
    return <LeafRow field={field} className={`json-reader-value json-reader-${node.type}`} text={scalarText(node)} />;
  }
  const [brace, close] = node.type === 'object' ? ['{', '}'] : ['[', ']'];
  if (!count) return <LeafRow field={field} className="json-reader-brace" text={brace + close} />;
  const noun = nounOf(node.type, count);
  return (
    <details
      className="json-reader-node"
      open={isOpen}
      onToggle={(event) => {
        const now = event.currentTarget.open;
        if (now) {
          open.add(path);
          setBuilt(true);
        } else {
          open.delete(path);
        }
        setOpen(now);
      }}
    >
      <summary className="json-reader-row">
        <Key field={field} />
        <span className="json-reader-brace">{`${brace}…${close}`}</span>
        <span className="json-reader-count">{`${count} ${noun}`}</span>
      </summary>
      <div className="json-reader-children">{built ? <Children node={node} path={path} depth={depth} open={open} firstRender={firstRender} count={count} /> : null}</div>
    </details>
  );
}

type ArrayNode = Extract<JsonReaderNode, { type: 'array' }>;
type ObjectNode = Extract<JsonReaderNode, { type: 'object' }>;

interface ChildrenProps {
  node: ArrayNode | ObjectNode;
  path: string;
  depth: number;
  open: Set<string>;
  firstRender: boolean;
  count: number;
}

/** The first `shown` items of an array. */
function arrayChildren(node: ArrayNode, { path, depth, open, firstRender, count }: ChildrenProps, shown: number): ReactElement[] {
  return node.items.slice(0, shown).map((item, index) => <Node key={index} node={item} field={{ name: index, index: true }} path={`${path}/${index}`} depth={depth + 1} open={open} firstRender={firstRender} siblings={count} />);
}

/** The first `shown` entries of an object, a key that is in the object more than once marked wherever it comes. */
function objectChildren(node: ObjectNode, { path, depth, open, firstRender, count }: ChildrenProps, shown: number): ReactElement[] {
  const totals = new Map<string, number>();
  for (const entry of node.entries) totals.set(entry.key, (totals.get(entry.key) || 0) + 1);
  const seen = new Map<string, number>();
  return node.entries.slice(0, shown).map((entry, index) => {
    const nth = seen.get(entry.key) || 0;
    seen.set(entry.key, nth + 1);
    // encodeURIComponent never emits '#', so a duplicate's marker cannot
    // collide with another key's name.
    const marker = nth ? `#${nth}` : '';
    const childPath = `${path}/${encodeURIComponent(entry.key)}${marker}`;
    return <Node key={index} node={entry.value} field={{ name: entry.key, duplicate: Number(totals.get(entry.key)) > 1 }} path={childPath} depth={depth + 1} open={open} firstRender={firstRender} siblings={count} />;
  });
}

/** The row under the children drawn so far: the rest of them, a page more at a time. */
function MoreRow({ left, onMore }: Readonly<{ left: number; onMore: () => void }>): ReactElement {
  return (
    <div className="json-reader-row json-reader-leaf json-reader-more">
      <button type="button" className="json-reader-jump" onClick={onMore}>{`Show ${Math.min(PAGE_SIZE, left)} more (${left} left)`}</button>
    </div>
  );
}

function Children(props: Readonly<ChildrenProps>): ReactElement {
  const { node, count } = props;
  const [shown, setShown] = useState(PAGE_SIZE);
  return (
    <>
      {node.type === 'array' ? arrayChildren(node, props, shown) : objectChildren(node, props, shown)}
      {count > shown ? <MoreRow left={count - shown} onMore={() => setShown(shown + PAGE_SIZE)} /> : null}
    </>
  );
}

/** The tree of a parsed JSON value. `state.open` is the set of expanded node paths (made by the first render). */
export function JsonReaderTree({ tree, state, firstRender }: Readonly<{ tree: JsonReaderNode; state: JsonReaderState; firstRender: boolean }>): ReactElement {
  return <Node node={tree} field={null} path="" depth={0} open={present(state.open, 'open nodes')} firstRender={firstRender} siblings={1} />;
}
