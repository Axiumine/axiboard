// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Menu.tsx — a menu over the board: the arrows go through it, Escape and a press outside close it.
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactElement } from 'react';
import { useKit } from '../board/kit';
import type { MenuEntry, MenuItem, Popup } from '../board/session/state';
import { Icon } from './icons';

/** Closes what is open over the board when a press lands outside it. */
export function useClosing(close: () => void): React.RefObject<HTMLDivElement | null> {
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const document_ = node.current?.ownerDocument;
    const onDown = (event: Event): void => {
      if (event.target instanceof Node && !node.current?.contains(event.target)) close();
    };
    document_?.addEventListener('pointerdown', onDown, true);
    return () => document_?.removeEventListener('pointerdown', onDown, true);
  }, [close]);
  return node;
}

/** Keeps a menu inside the board: over the place it was opened at when there is no room under it. */
function usePlaced(node: React.RefObject<HTMLDivElement | null>, at: { x: number; y: number }): void {
  useLayoutEffect(() => {
    const menu = node.current;
    const stage = menu?.offsetParent;
    if (!menu || !stage) return;
    const left = Math.max(8, Math.min(at.x, stage.clientWidth - menu.offsetWidth - 8));
    const over = at.y + menu.offsetHeight > stage.clientHeight - 8;
    menu.style.left = `${left}px`;
    menu.style.top = `${Math.max(8, over ? at.y - menu.offsetHeight - 40 : at.y)}px`;
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [node, at]);
}

function move(menu: HTMLElement, by: 1 | -1): void {
  const rows = [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  const from = rows.indexOf(menu.ownerDocument.activeElement as HTMLButtonElement);
  rows[(from + by + rows.length) % rows.length]?.focus();
}

function Row({ item, done }: Readonly<{ item: MenuItem; done: () => void }>): ReactElement {
  const pick = (): void => {
    done();
    item.run();
  };
  return (
    <button type="button" role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={item.checked} disabled={item.disabled} onClick={pick}>
      {item.swatch ? <i className="wb-swatch" style={{ background: item.swatch }} /> : null}
      {item.icon ? <Icon name={item.icon} size={14} /> : null}
      <span>{item.label}</span>
      {item.checked ? <Icon name="check" size={13} /> : null}
      {item.keys ? <kbd>{item.keys}</kbd> : null}
    </button>
  );
}

function Entry({ entry, done }: Readonly<{ entry: MenuEntry; done: () => void }>): ReactElement {
  if (entry === '-') return <hr />;
  if ('heading' in entry) return <h4>{entry.heading}</h4>;
  return <Row item={entry} done={done} />;
}

export function Menu({ popup }: Readonly<{ popup: Extract<Popup, { kind: 'menu' }> }>): ReactElement {
  const kit = useKit();
  const close = useRef(() => kit.ui.setState({ popup: null })).current;
  const node = useClosing(close);
  usePlaced(node, popup.at);
  const done = (): void => {
    close();
    kit.focus();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    event.stopPropagation();
    if (event.key === 'Escape' || event.key === 'Tab') done();
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') move(event.currentTarget as HTMLElement, event.key === 'ArrowDown' ? 1 : -1);
    else return;
    event.preventDefault();
  };
  return (
    <div ref={node} className="wb-menu" role="menu" aria-label={popup.label} onKeyDown={onKeyDown}>
      {popup.items.map((entry, index) => (
        <Entry key={index} entry={entry} done={done} />
      ))}
    </div>
  );
}
