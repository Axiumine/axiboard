// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Two files of the project compared, as the desktop's "Compare with Selected".
import type { ReactNode } from 'react';
import { lineDiff } from '@axiboard/shared/git-line-diff';
import type { Link } from '../../link/link';
import type { ViewProps } from '../../ui/contract';
import { escapeIsHeld, messageOf, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { DiffView, Message, State } from '../../ui/kit';
import { withLf } from '../../ui/line-endings';
import { plainText } from '../../ui/plain-text';
import { unifiedDiff } from '../alerts/changes-view';
import type { Side } from './compare';
import { openDocument } from './document';

const nameOf = (side: Side): string => plainText(String(side.rel.split('/').pop()));

/** The text of a file to be compared, or why it has none. */
async function textOf(link: Link, side: Side): Promise<string> {
  const opened = await openDocument(link, { root: side.root, path: side.rel }).catch((error: unknown) => {
    throw new Error(`${nameOf(side)}: ${messageOf(error)}`);
  });
  if (opened.kind !== 'text') throw new Error(`${nameOf(side)} is not a text file, so it cannot be compared.`);
  return withLf(opened.content);
}

interface Texts {
  readonly left: string;
  readonly right: string;
}

async function read(link: Link, left: Side, right: Side): Promise<Texts> {
  const [before, after] = await Promise.all([textOf(link, left), textOf(link, right)]);
  return { left: before, right: after };
}

/** Why there is no diff to draw: one leaves out the newline at a file's end. */
function whyNone({ left, right }: Texts): string {
  if (left === right) return 'No differences.';
  return lineDiff(left, right).length ? 'Too many changes to show here.' : 'Only the newline at the end differs.';
}

function Differences({ texts, path, focused }: Readonly<{ texts: Texts; path: string; focused: boolean }>): ReactNode {
  const diff = unifiedDiff({ oldFilePath: path, oldContent: texts.left, newContent: texts.right });
  if (diff) return <DiffView diff={diff} path={path} focused={focused} />;
  return <Message text={whyNone(texts)} />;
}

function Comparison({ left, right, focused }: Readonly<{ left: Side; right: Side; focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  const texts = useLoaded([left.root, left.rel, right.root, right.rel].join('\n'), (link) => read(link, left, right));
  useKeys(focused, [
    {
      key: 'escape',
      label: 'back',
      // A diff that finds holds Escape.
      run: () => {
        if (!escapeIsHeld()) navigation.close();
      },
    },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${nameOf(left)} ↔ ${nameOf(right)}`} tone="accent" />
      <Message text={plainText(`${left.rel} ↔ ${right.rel}`)} />
      <State of={texts}>{(data) => <Differences texts={data} path={right.rel} focused={focused} />}</State>
    </box>
  );
}

export function CompareView({ target, focused }: ViewProps): ReactNode {
  const asked = target.focusOn;
  if (!asked?.['leftPath'] || !target.folder) return <Message text="Choose two files in Files." />;
  const left = { root: String(asked['leftRoot']), rel: asked['leftPath'] };
  return <Comparison left={left} right={{ root: target.folder, rel: String(asked['path']) }} focused={focused} />;
}
