// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conflicting files of a request: what git says of each, the lines of the two branches, and, when resolving by hand,
// the choices under each conflict.
import type { ReactElement } from 'react';
import type { ConflictBlock, ConflictFile, Conflicts } from '../../../common/pull-conflicts';
import { BlockChoices, SideChoices, type Hand } from './conflict-choices';
import { blockKey } from './conflict-model';

// Files are drawn open when they are few enough to scroll through.
const OPEN_FILES = 10;

const NOTES: Record<NonNullable<ConflictFile['note']>, string> = {
  binary: 'A binary file: there are no lines to show.',
  'too-large': 'The file is too large to show here.',
  'no-text': 'No lines to show for this conflict.',
};

function Lines({ lines, side }: Readonly<{ lines: string[]; side?: string }>): ReactElement[] {
  const tone = side ? ` pr-conflict-${side}` : '';
  return lines.map((line, i) => (
    <span key={`${side ?? 'context'}${i}`} className={`git-diff-line code${tone}`}>
      {line}
    </span>
  ));
}

function Side({ label, lines, side }: Readonly<{ label: string; lines: string[]; side: string }>): ReactElement {
  return (
    <>
      <span className={`git-diff-line pr-conflict-label pr-conflict-${side}`}>{label}</span>
      <Lines lines={lines} side={side} />
    </>
  );
}

function Block({ block, base }: Readonly<{ block: ConflictBlock; base: string }>): ReactElement {
  return (
    <pre className="git-diff pr-file-diff">
      <span className="git-diff-line hunk">{`Line ${block.line}`}</span>
      <Lines lines={block.before} />
      <Side label={base} lines={block.ours} side="ours" />
      {block.base ? <Side label="Common ancestor" lines={block.base} side="base" /> : null}
      <Side label="This branch" lines={block.theirs} side="theirs" />
      <span className="git-diff-line pr-conflict-label">End of the conflict</span>
      <Lines lines={block.after} />
    </pre>
  );
}

type FileProps = Readonly<{ file: ConflictFile; base: string; open: boolean; hand: Hand | null }>;

/** What of a file is chosen as a whole when resolving by hand, or why nothing can be. */
function WholeFile({ file, base, hand }: Readonly<{ file: ConflictFile; base: string; hand: Hand }>): ReactElement | null {
  if (file.resolve === 'sides') return <SideChoices file={file} base={base} hand={hand} />;
  return file.resolve ? null : <div className="pr-muted">This conflict cannot be resolved here: use an agent.</div>;
}

function File({ file, base, open, hand }: FileProps): ReactElement {
  return (
    <details className="pr-conflict-file" data-path={file.path} open={open}>
      <summary className="mono">{file.path}</summary>
      {file.messages.map((message) => (
        <div key={message} className="pr-muted">
          {message}
        </div>
      ))}
      {file.note ? <div className="pr-muted">{NOTES[file.note]}</div> : null}
      {file.blocks.map((block, at) => (
        <div key={block.line}>
          <Block block={block} base={base} />
          {hand && file.resolve === 'blocks' ? <BlockChoices id={blockKey(file.path, at)} block={block} base={base} editable={file.editable === true} hand={hand} /> : null}
        </div>
      ))}
      {file.cut ? <div className="pr-muted">Not every conflict of this file is shown.</div> : null}
      {hand ? <WholeFile file={file} base={base} hand={hand} /> : null}
    </details>
  );
}

export function ConflictFiles({ found, base, hand }: Readonly<{ found: Conflicts; base: string; hand: Hand | null }>): ReactElement {
  const { files, more } = found;
  if (!files.length) return <div className="pr-muted">{`Git merges this branch into ${base} with no conflict.`}</div>;
  return (
    <>
      {files.map((file) => (
        <File key={file.path} file={file} base={base} open={files.length <= OPEN_FILES} hand={hand} />
      ))}
      {more ? <div className="pr-muted">{`Conflicting files not shown: ${more}.`}</div> : null}
    </>
  );
}
