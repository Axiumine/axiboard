// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The heavy half of the Generative UI view: OpenUI's renderer and its component library
// (Radix, d3, katex, react-markdown...). Only GenUiView loads it, with React.lazy, so the
// build puts all of this in a chunk of its own that a window fetches the first time a UI
// is shown. OpenUI's stylesheet is not imported here: see styles.ts.
import { useCallback, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Renderer } from '@openuidev/react-lang';
import type { OpenUIError } from '@openuidev/react-lang';
import { ThemeProvider } from '@openuidev/react-ui';
import { openuiLibrary } from '@openuidev/react-ui/genui-lib';
import { maybe } from '../../common/maybe';
import { useAppTheme } from '../theme/react';
import { handleGenUiAction } from './actions';
import type { GenUiActionEvent } from './actions';

export interface GenUiRendererProps {
  source: string;
  onSend?: ((text: string) => void) | undefined;
  className?: string | undefined;
  /** What a link of the interface opens with: the app's own way, unless the page it is drawn in has another. */
  onOpenUrl?: (url: string) => unknown;
}

/** A theme the user sees as light (a light VS Code theme, or its high-contrast one); the app's own look is dark. */
function isLightTheme(type: string | undefined): boolean {
  return type === 'light' || type === 'hcLight';
}

// A page may draw a UI with no preload, whatever the type says.
const openExternal = (url: string) => maybe(window.api)?.openExternal(url);

/** What OpenUI reports that stops, or spoils, the UI: its warnings (a UI that still renders) are left out. */
const failures = (errors: OpenUIError[]): OpenUIError[] => errors.filter((error) => error.severity !== 'warning');

/** OpenUI's messages list every component of the library: the first part says what is wrong. */
const clip = (text: string, max = 240): string => (text.length > max ? `${text.slice(0, max).trimEnd()}…` : text);

function ErrorList({ errors }: Readonly<{ errors: OpenUIError[] }>): ReactElement {
  return (
    <ul className="genui-error-list">
      {errors.map((error, index) => (
        <li key={index} className="genui-error-item">
          <span className="genui-error-message">{clip(error.message)}</span>
          {error.hint ? <span className="genui-error-hint">{clip(error.hint)}</span> : null}
        </li>
      ))}
    </ul>
  );
}

export default function GenUiRenderer({ source, onSend, className, onOpenUrl = openExternal }: Readonly<GenUiRendererProps>): ReactElement {
  const appTheme = useAppTheme();
  const mode = isLightTheme(appTheme?.type) ? 'light' : 'dark';
  const [errors, setErrors] = useState<OpenUIError[]>([]);
  const [showSource, setShowSource] = useState(false);

  const onError = useCallback((next: OpenUIError[]) => {
    const found = failures(next);
    setErrors((previous) => (previous.length === 0 && found.length === 0 ? previous : found));
  }, []);
  const onAction = useCallback(
    (event: GenUiActionEvent) => {
      handleGenUiAction(event, { onSend, openExternal: onOpenUrl });
    },
    [onSend, onOpenUrl],
  );

  const classes = useMemo(() => ['genui-root', className].filter(Boolean).join(' '), [className]);
  const failed = errors.length > 0;

  return (
    // The variables go to this element (and to the portals, which get a class of the provider's),
    // not to body: `.genui-root`'s own rules in legacy/genui.css then replace the defaults.
    <ThemeProvider mode={mode} cssSelector=".genui-root">
      <div className={classes} data-genui-mode={mode}>
        {failed ? (
          <div className="genui-error" role="alert">
            <div className="genui-error-head">
              <span className="genui-error-title">This interface has problems</span>
              <button type="button" className="genui-source-toggle" aria-pressed={showSource} onClick={() => setShowSource((shown) => !shown)}>
                Source
              </button>
            </div>
            <ErrorList errors={errors} />
            {showSource ? <pre className="genui-source">{source}</pre> : null}
          </div>
        ) : null}
        <Renderer response={source} library={openuiLibrary} isStreaming={false} onAction={onAction} onError={onError} publishObservability={false} />
      </div>
    </ThemeProvider>
  );
}
