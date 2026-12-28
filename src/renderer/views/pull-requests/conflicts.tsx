// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conflicts of an open pull request (GitLab: merge request) that has some: a button on its page, and, pressed, the
// conflicting files with the lines of the two branches. Nothing is read before the button is pressed; what was read,
// and whether it is open, is kept while the head commit stays the same, so a page painted again shows it as it was left.
import { useEffect, useReducer } from 'react';
import type { ReactElement } from 'react';
import type { ConflictBlock, ConflictFile, Conflicts, ConflictsAnswer, ConflictsAsk } from '../../../common/pull-conflicts';
import { reasonOf } from '../../../common/unknown-values';

interface Kept {
  open: boolean;
  asked: Promise<ConflictsAnswer> | null;
  found: ConflictsAnswer | null;
}

type Props = Readonly<{ projectId: string; folder: string; ask: ConflictsAsk; head: string | null | undefined }>;

const kept = new Map<string, Kept>();

// Files are drawn open when they are few enough to scroll through.
const OPEN_FILES = 10;

const NOTES: Record<NonNullable<ConflictFile['note']>, string> = {
  binary: 'A binary file: there are no lines to show.',
  'too-large': 'The file is too large to show here.',
  'no-text': 'No lines to show for this conflict.',
};

async function read(projectId: string, folder: string, ask: ConflictsAsk): Promise<ConflictsAnswer> {
  try {
    return (await window.api.getPullConflicts(projectId, folder, ask)) || { error: 'No answer from Axiboard.' };
  } catch (err) {
    return { error: reasonOf(err) };
  }
}

function keptFor(key: string): Kept {
  const entry = kept.get(key) ?? { open: false, asked: null, found: null };
  kept.set(key, entry);
  return entry;
}

/** The entry of this request, read when it is open and has nothing yet; `again` reads it anew. */
function useConflicts({ projectId, folder, ask, head }: Props): { entry: Kept; toggle: () => void; again: () => void } {
  const { forge, remote, number, base } = ask;
  const key = [projectId, folder, forge, remote, number, base, head].join('\n');
  const [paints, paint] = useReducer((n: number) => n + 1, 0);
  const entry = keptFor(key);
  useEffect(() => {
    if (!entry.open || entry.found) return undefined;
    let on = true;
    entry.asked ??= read(projectId, folder, { forge, remote, number, base });
    void entry.asked.then((found) => {
      entry.found = found;
      if (on) paint();
    });
    return () => {
      on = false;
    };
  }, [entry, paints, projectId, folder, forge, remote, number, base]);
  const toggle = (): void => {
    entry.open = !entry.open;
    paint();
  };
  const again = (): void => {
    entry.asked = null;
    entry.found = null;
    paint();
  };
  return { entry, toggle, again };
}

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

function File({ file, base, open }: Readonly<{ file: ConflictFile; base: string; open: boolean }>): ReactElement {
  return (
    <details className="pr-conflict-file" data-path={file.path} open={open}>
      <summary className="mono">{file.path}</summary>
      {file.messages.map((message) => (
        <div key={message} className="pr-muted">
          {message}
        </div>
      ))}
      {file.note ? <div className="pr-muted">{NOTES[file.note]}</div> : null}
      {file.blocks.map((block) => (
        <Block key={block.line} block={block} base={base} />
      ))}
      {file.cut ? <div className="pr-muted">Not every conflict of this file is shown.</div> : null}
    </details>
  );
}

function Found({ found, base }: Readonly<{ found: Conflicts; base: string }>): ReactElement {
  const { files, more } = found;
  if (!files.length) return <div className="pr-muted">{`Git merges this branch into ${base} with no conflict.`}</div>;
  return (
    <>
      {files.map((file) => (
        <File key={file.path} file={file} base={base} open={files.length <= OPEN_FILES} />
      ))}
      {more ? <div className="pr-muted">{`Conflicting files not shown: ${more}.`}</div> : null}
    </>
  );
}

function Body({ entry, base, again }: Readonly<{ entry: Kept; base: string; again: () => void }>): ReactElement {
  const { found } = entry;
  if (!found) return <div className="pr-muted">Fetching the two branches and merging them…</div>;
  return (
    <>
      {'error' in found ? <div className="pr-muted is-error">{found.error}</div> : <Found found={found} base={base} />}
      <div>
        <button type="button" className="pr-link-btn" data-act="conflicts-again" onClick={again}>
          Read again
        </button>
      </div>
    </>
  );
}

export function PullConflicts(props: Props): ReactElement {
  const { entry, toggle, again } = useConflicts(props);
  return (
    <div className="pr-status pr-conflicts">
      <div>
        <button type="button" className="pr-link-btn" data-act="conflicts" aria-expanded={entry.open} onClick={toggle}>
          {entry.open ? 'Hide conflicts' : 'Show conflicts'}
        </button>
      </div>
      {entry.open ? <Body entry={entry} base={props.ask.base} again={again} /> : null}
    </div>
  );
}
