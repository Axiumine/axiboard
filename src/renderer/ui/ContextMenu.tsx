// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's one menu style for React code: the same DOM as showContextMenu
// (ui/context-menu.ts, the legacy builder's twin), placed with the same math
// (menu-model.ts), in the window overlay routing picks (overlay-target.ts) as
// portals marked data-react-owned. The parent owns whether it is open:
//
//   {menu && <ContextMenu items={items} position={{ anchor: button }} onClose={() => setMenu(false)} />}
//
// An item click, a side action, Escape or a pointerdown outside the menu and
// its submenus calls onClose (then the item's onClick).
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { chevronRight, menuPlacement, menuRowClass, menuSideClass, submenuPlacement } from './menu-model';
import type { MenuEntry, MenuItem, MenuPosition } from './menu-model';
import { useOverlayTarget } from './overlay-target';
import { nodeOf } from './event-target';

export type { MenuEntry, MenuItem, MenuPosition } from './menu-model';

export interface ContextMenuProps {
  items: readonly MenuEntry[];
  /** At a point, or under an anchor; { x: 20, y: 20 } when left out (as showContextMenu). */
  position?: MenuPosition | null;
  onClose(): void;
}

interface MenuScope {
  body: HTMLElement;
  /** The open submenus' elements: a pointerdown in one is inside the menu. */
  subs: Set<HTMLElement>;
  close(): void;
}

const ScopeContext = createContext<MenuScope | null>(null);

function MenuList({ items, depth, scope, menuRef }: { items: readonly MenuEntry[]; depth: number; scope: MenuScope; menuRef?: (el: HTMLDivElement | null) => void }): ReactElement {
  // The row whose submenu is open, and its element (where the submenu goes).
  const [opened, setOpened] = useState<{ index: number; row: HTMLElement } | null>(null);
  const out: ReactElement[] = [];
  items.forEach((entry, index) => {
    if (!entry) return;
    const item: MenuItem = entry;
    if (item.sep) { out.push(<div key={index} className="ctx-sep" />); return; }
    if (item.head) { out.push(<div key={index} className="ctx-head">{item.head}</div>); return; }
    const open = opened?.index === index && !!item.submenu;
    const side = item.side && !item.disabled ? item.side : null;
    let onMouseEnter: ((e: { currentTarget: HTMLElement }) => void) | undefined;
    let onClick: ((e: { stopPropagation(): void; currentTarget: HTMLElement }) => void) | undefined;
    if (item.submenu) {
      const openSub = (row: HTMLElement) => setOpened(was => (was?.index === index ? was : { index, row }));
      onMouseEnter = (e) => openSub(e.currentTarget);
      onClick = (e) => { e.stopPropagation(); openSub(e.currentTarget); };
    } else if (!item.disabled) {
      onMouseEnter = () => setOpened(null);
      onClick = (e) => { e.stopPropagation(); scope.close(); item.onClick?.(); };
    }
    out.push(
      <div
        key={index}
        className={menuRowClass(item) + (open ? ' open' : '')}
        onMouseEnter={onMouseEnter}
        onClick={onClick}
      >
        <span className="ctx-icon" dangerouslySetInnerHTML={{ __html: item.icon || '' }} />
        <span className="ctx-label">{item.label == null ? '' : String(item.label)}</span>
        {item.hint ? <span className="ctx-hint">{item.hint}</span> : null}
        {item.submenu ? <span className="ctx-arrow" dangerouslySetInnerHTML={{ __html: chevronRight(10) }} /> : null}
        {side ? (
          <button
            type="button"
            className={menuSideClass(side)}
            title={side.title || ''}
            aria-label={side.title || ''}
            dangerouslySetInnerHTML={{ __html: side.icon || '' }}
            onClick={(e) => { e.stopPropagation(); scope.close(); side.onClick?.(); }}
          />
        ) : null}
        {open && item.submenu && opened ? <SubMenu items={item.submenu} depth={depth + 1} row={opened.row} /> : null}
      </div>,
    );
  });
  return <div className={depth ? 'ctx-menu ctx-submenu' : 'ctx-menu'} data-react-owned="" ref={menuRef}>{out}</div>;
}

function SubMenu({ items, depth, row }: { items: readonly MenuEntry[]; depth: number; row: HTMLElement }): ReactElement | null {
  const scope = useContext(ScopeContext);
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const anchor = row;
    /* v8 ignore if -- the ref is set before this effect and a SubMenu is only drawn inside the provider */ if (!el || !scope) return undefined;
    scope.subs.add(el);
    const view = el.ownerDocument?.defaultView || window;
    const { left, top } = submenuPlacement({ w: el.offsetWidth, h: el.offsetHeight }, anchor.getBoundingClientRect(), view);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    return () => { scope.subs.delete(el); };
  }, [row, scope]);
  /* v8 ignore if -- a SubMenu is only drawn by a MenuList inside the provider */ if (!scope) return null;
  return createPortal(<MenuList items={items} depth={depth} scope={scope} menuRef={(el) => { ref.current = el; }} />, scope.body);
}

export function ContextMenu({ items, position, onClose }: ContextMenuProps): ReactElement {
  const target = useOverlayTarget('menu');
  const menu = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [scope] = useState<MenuScope>(() => ({ body: target.body, subs: new Set(), close: () => closeRef.current() }));

  useLayoutEffect(() => {
    const el = menu.current;
    /* v8 ignore if -- the ref of the menu is set before this effect */ if (!el) return;
    const at = position || { x: 20, y: 20 };
    const view = el.ownerDocument?.defaultView || window;
    const anchorRect = at.anchor ? at.anchor.getBoundingClientRect() : null;
    const { left, top } = menuPlacement({ w: el.offsetWidth, h: el.offsetHeight }, { x: at.x, y: at.y, anchorRect }, view);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [position]);

  useEffect(() => {
    const doc = target.document;
    const onPointerDown = (e: Event) => {
      const node = nodeOf(e.target);
      const inside = !!menu.current?.contains(node) || [...scope.subs].some(s => s.contains(node));
      if (!inside) scope.close();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); scope.close(); } };
    // As showContextMenu: the press that opened the menu is not heard.
    const timer = setTimeout(() => {
      doc.addEventListener('pointerdown', onPointerDown, true);
      doc.addEventListener('keydown', onKey, true);
    }, 0);
    return () => {
      clearTimeout(timer);
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('keydown', onKey, true);
    };
  }, [target.document, scope]);

  return createPortal(
    <ScopeContext.Provider value={scope}>
      <MenuList items={items} depth={0} scope={scope} menuRef={(el) => { menu.current = el; }} />
    </ScopeContext.Provider>,
    target.body,
  );
}
