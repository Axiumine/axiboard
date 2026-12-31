// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Generative UI: OpenUI Lang source shown as live components. This is the light half: it
// loads GenUiRenderer (OpenUI and its component library, a chunk of their own) and OpenUI's stylesheet
// on first use, and never throws: a failed load or a crash shows the source instead.
import { Component, Suspense, lazy, useState } from 'react';
import type { ErrorInfo, ReactElement, ReactNode } from 'react';

import { loadOpenUiStyles } from './styles';

// The renderer's chunk, and OpenUI's stylesheet beside it, so that the first draw already has its styles.
const GenUiRenderer = lazy(() => Promise.all([import('./GenUiRenderer'), loadOpenUiStyles()]).then(([renderer]) => renderer));

export interface GenUiViewProps {
  /** OpenUI Lang. */
  source: string;
  /** A `@ToAssistant` action, already turned into the text for the agent (actionToMessage). */
  onSend?: ((text: string) => void) | undefined;
  className?: string;
}

const rootClass = (className?: string) => ['genui-root', className].filter(Boolean).join(' ');

/** What a view shows when the renderer could not load or crashed: the message, and the source behind a toggle. */
function Failure({ message, source, className }: Readonly<{ message: string; source: string; className?: string | undefined }>): ReactElement {
  const [showSource, setShowSource] = useState(false);
  return (
    <div className={rootClass(className)}>
      <div className="genui-error" role="alert">
        <div className="genui-error-head">
          <span className="genui-error-title">This interface could not be shown</span>
          <button type="button" className="genui-source-toggle" aria-pressed={showSource} onClick={() => setShowSource((shown) => !shown)}>
            Source
          </button>
        </div>
        <ul className="genui-error-list">
          <li className="genui-error-item">
            <span className="genui-error-message">{message}</span>
          </li>
        </ul>
        {showSource ? <pre className="genui-source">{source}</pre> : null}
      </div>
    </div>
  );
}

interface BoundaryProps {
  source: string;
  className?: string | undefined;
  children?: ReactNode;
}
interface BoundaryState {
  error: Error | null;
  source: string;
}

class GenUiBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { error: null, source: this.props.source };

  static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  /** A new source gets a new try. */
  static getDerivedStateFromProps(props: BoundaryProps, state: BoundaryState): Partial<BoundaryState> | null {
    return props.source !== state.source ? { error: null, source: props.source } : null;
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.warn('[genui] the view failed', error, info.componentStack);
  }

  override render(): ReactNode {
    if (this.state.error) return <Failure message={this.state.error.message || 'Unknown error'} source={this.props.source} className={this.props.className} />;
    return <>{this.props.children}</>;
  }
}

export function GenUiView({ source, onSend, className }: Readonly<GenUiViewProps>): ReactElement {
  return (
    <GenUiBoundary source={source} className={className}>
      <Suspense
        fallback={
          <div className={rootClass(className)}>
            <div className="genui-loading" role="status">
              Loading interface…
            </div>
          </div>
        }
      >
        <GenUiRenderer source={source} onSend={onSend} className={className} />
      </Suspense>
    </GenUiBoundary>
  );
}
