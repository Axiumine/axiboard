// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the parts of the Conversation tab share: the page's and the view's
// contexts, the button that asks GitHub for a change, the editor, and the small
// pieces (icon, date, label, checks dot). conversation.tsx gives them out.
import { createContext, useContext, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Icon as SvgIcon } from '../../ui/Icon';
import { usePainter } from '../../theme/react';
import { Avatar } from './commits-checks';
import { CHECK_DOT_TITLES, checkDotKind, labelStyleObject } from './commits-checks-helpers';
import type { PrDeps, PrLabel, PrMessage, PrdLive, PrdTab } from './conversation-types';
import { Fresh } from './paint-stamp';
import { PrEditor, type PrEditorProps } from './pr-editor';

const defaultRelative = (iso: string | null | undefined): string => {
  const date = new Date(iso ?? '');
  if (!iso || Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
};

const DEFAULT_DEPS: PrDeps = {
  icons: {},
  relative: defaultRelative,
  safeHtml: (_html, fallback) => `<p class="pr-md-plain">${String(fallback).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
};

const PrDepsContext = createContext<PrDeps>(DEFAULT_DEPS);

export function PrDepsProvider({ deps, children }: Readonly<{ deps: PrDeps; children: ReactNode }>): ReactElement {
  return <PrDepsContext.Provider value={deps}>{children}</PrDepsContext.Provider>;
}

export const usePrDeps = (): PrDeps => useContext(PrDepsContext);

const PrdLiveContext = createContext<PrdLive | null>(null);

export function PrdLiveProvider({ live, children }: Readonly<{ live: PrdLive; children: ReactNode }>): ReactElement {
  return <PrdLiveContext.Provider value={live}>{children}</PrdLiveContext.Provider>;
}

export const usePrdLive = (): PrdLive | null => useContext(PrdLiveContext);

type ChangeButtonProps = Readonly<{ className: string; act: string; method?: string; params: Record<string, unknown>; tabs?: PrdTab[]; children: ReactNode }>;

/** A button whose change is asked of GitHub: it waits (disabled, is-busy) until the answer, and is back when GitHub refused. */
export function ChangeButton(props: ChangeButtonProps): ReactElement {
  // A paint of the detail gives the button back as it was before the change.
  return (
    <Fresh>
      <ChangeButtonBody {...props} />
    </Fresh>
  );
}

function ChangeButtonBody({ className, act, method, params, tabs, children }: ChangeButtonProps): ReactElement {
  const live = usePrdLive();
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = async (): Promise<void> => {
    setBusy(true);
    const ok = await live?.change?.(params, tabs ? { tabs } : undefined);
    if (!ok && mounted.current) setBusy(false);
  };
  return (
    <button
      type="button"
      className={busy ? `${className} is-busy` : className}
      data-act={act}
      data-method={method}
      disabled={busy ? true : undefined}
      onClick={
        live?.change
          ? () => {
              void run();
            }
          : undefined
      }
    >
      {children}
    </button>
  );
}

export const str = (value: unknown): string => String(value);

/** A PICONS string as an element, where the legacy markup has it bare. */
export function Icon({ name, size }: Readonly<{ name: string; size: number }>): ReactElement | null {
  const fn = usePrDeps().icons[name];
  return fn ? <SvgIcon svg={fn(size)} /> : null;
}

export const PrdAvatar = Avatar;

export function PrdWhen({ iso, now }: Readonly<{ iso: string | null | undefined; now: Date }>): ReactElement | null {
  const text = usePrDeps().relative(iso, now);
  return text && iso ? (
    <span className="pr-when" title={iso}>
      {text}
    </span>
  ) : null;
}

export function PrdLabel({ label }: Readonly<{ label: Omit<PrLabel, 'name'> & { name?: string } }>): ReactElement {
  const painter = usePainter();
  return (
    <span className="pr-label" style={painter.style(labelStyleObject(label.color))} title={label.description || label.name}>
      {label.name}
    </span>
  );
}

export function PrdCheckDot({ state }: Readonly<{ state: string | null | undefined }>): ReactElement | null {
  const kind = checkDotKind(state);
  if (!kind) return null;
  const title = CHECK_DOT_TITLES[kind];
  return <span className={`pr-dot pr-dot--${kind}`} title={title} aria-label={title} />;
}

type PrEditorMarkupProps = Readonly<Pick<PrEditorProps, 'editorKey' | 'text' | 'placeholder' | 'buttons' | 'cancel' | 'hint'> & { message?: PrMessage }>;

/** The editor (pr-editor.tsx): markup when rendered alone, the live editor with what the view gives it (drafts, preview, actions). */
export function PrEditorMarkup({ message, ...props }: PrEditorMarkupProps): ReactElement {
  const live = usePrdLive();
  return (
    <Fresh>
      <PrEditor {...props} {...(live?.editor ? live.editor({ key: props.editorKey, ...(message ? { message } : {}) }) : null)} />
    </Fresh>
  );
}
