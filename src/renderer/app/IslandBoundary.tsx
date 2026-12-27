// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one error boundary of every island (mountIsland puts it inside the
// StrictMode): when a view throws while it draws, React unmounts the whole root
// for good, so the container stays empty and nothing says why. The boundary
// shows a short message with a button that draws the view again, and reports
// the error to the log. Mounting new content into the root draws it normally.
// With no error it renders its children as they are: no element of its own.
import { Component } from 'react';
import type { ErrorInfo, ReactElement, ReactNode } from 'react';
import { reportError } from './report-error';

interface BoundaryProps {
  children?: ReactNode;
}
interface BoundaryState {
  failed: boolean;
  children: ReactNode;
}

/** The first lines of React's component stack: the views the error passed through, without the whole tree. */
const where = (info: ErrorInfo): string =>
  (info.componentStack || '')
    .trim()
    .split('\n')
    .slice(0, 3)
    .map((line) => line.trim())
    .join(' < ');

export class IslandBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { failed: false, children: this.props.children };

  static getDerivedStateFromError(): Partial<BoundaryState> {
    return { failed: true };
  }

  /** New content (mountIsland again) gets a new try. */
  static getDerivedStateFromProps(props: BoundaryProps, state: BoundaryState): Partial<BoundaryState> | null {
    return props.children !== state.children ? { failed: false, children: props.children } : null;
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    reportError('render', error, where(info));
  }

  override render(): ReactElement {
    if (!this.state.failed) return <>{this.props.children}</>;
    return (
      <div className="island-error" role="alert">
        <p>This part of the window could not be drawn.</p>
        <button type="button" className="ws-btn ws-btn--sm" onClick={() => this.setState({ failed: false })}>
          Draw it again
        </button>
      </div>
    );
  }
}
