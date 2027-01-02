// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Around the editor's text: what floats at its cursor and beside its lines, and under it the language server, the count
// of problems, the one of the cursor's line and what a hover says.
//
//   const code = useCodeIntel(...);   // use-code-intel.ts
//   <CodeFrame code={code}><CodeArea … /></CodeFrame>
//   <CodeStatus code={code} />
import { RGBA, type BoxRenderable, type OptimizedBuffer } from '@opentui/core';
import { useRef, type ReactNode } from 'react';
import { lspLabel, lspTitle } from '@axiboard/shared/lsp-words';
import { MarkdownText } from '../../ui/markdown-text';
import { plainText } from '../../ui/plain-text';
import { Scroll } from '../../ui/scroll';
import { useTheme } from '../../ui/theme';
import { paintHints } from './code-hints';
import { CompletionList, SignatureTip } from './code-popups';
import { LETTERS, problemCounts, type Problem } from './code-problems';
import type { CodeIntel } from './use-code-intel';

export function CodeFrame({ code, children }: Readonly<{ code: CodeIntel; children: ReactNode }>): ReactNode {
  const theme = useTheme();
  const frame = useRef<BoxRenderable>(null);
  const { area, lines, hints, completion, signature } = code;
  const paint = (buffer: OptimizedBuffer): void => {
    if (area.current) paintHints(area.current, buffer, { lines, symbols: hints, colour: RGBA.fromHex(theme.muted) });
  };
  return (
    <box ref={frame} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {children}
      {/* A box of one cell that draws, after the text, what stands beside its lines. */}
      {hints.length ? <box position="absolute" left={0} top={0} width={1} height={1} renderAfter={paint} /> : null}
      <CompletionList area={area} frame={frame} items={completion.items} selected={completion.selected} />
      <SignatureTip area={area} frame={frame} signature={signature.signature} />
    </box>
  );
}

const ALWAYS_SAID: ReadonlySet<string> = new Set(['ready', 'restarted', 'starting', 'indexing']);

/** The server's short name while it works; what is wrong with it, in words, when it does not. */
function serverLine(code: CodeIntel): string {
  const { status } = code.server;
  if (!status) return '';
  return ALWAYS_SAID.has(status.state) ? lspLabel(status) : `${lspLabel(status)}  ${lspTitle(status)}`;
}

function ProblemLine({ problem }: Readonly<{ problem: Problem | null }>): ReactNode {
  const theme = useTheme();
  if (!problem) return null;
  const { severity, message, source } = problem;
  const colour = severity === 'error' ? theme.danger : theme.warning;
  const from = source ? ` (${source})` : '';
  return (
    <text height={1} flexShrink={0} wrapMode="none" truncate fg={colour}>
      {plainText(` ${LETTERS[severity]} ${message.replaceAll('\n', ' ')}${from}`)}
    </text>
  );
}

const HOVER_ROWS = 10;

/** The line under the text: its words, wrapped where a command is among them, so that all of it can be read. */
function SaidLine({ text, wraps }: Readonly<{ text: string; wraps: boolean }>): ReactNode {
  const theme = useTheme();
  // A key each: a line that had one row must not keep that height.
  if (wraps) {
    return (
      <text key="whole" flexShrink={0} wrapMode="word" fg={theme.muted}>
        {text}
      </text>
    );
  }
  return (
    <text key="cut" height={1} flexShrink={0} wrapMode="none" truncate fg={theme.muted}>
      {text}
    </text>
  );
}

export function CodeStatus({ code }: Readonly<{ code: CodeIntel }>): ReactNode {
  const theme = useTheme();
  const { hover, hint, problem, problems } = code;
  const said = [serverLine(code), problemCounts(problems), hint].filter(Boolean).join('  ·  ');
  return (
    <box flexDirection="column" flexShrink={0}>
      {hover.text ? (
        <box height={Math.min(HOVER_ROWS, hover.text.split('\n').length + 1)} flexDirection="column" backgroundColor={theme.raised} paddingLeft={1}>
          <Scroll focused={false} wrap box={code.hoverBox}>
            <MarkdownText content={plainText(hover.text)} focused={false} inline />
          </Scroll>
        </box>
      ) : null}
      <ProblemLine problem={problem} />
      {said ? <SaidLine text={` ${plainText(said)}`} wraps={code.server.status?.state === 'not-installed'} /> : null}
    </box>
  );
}
