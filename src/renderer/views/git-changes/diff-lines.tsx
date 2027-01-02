// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A diff drawn hunk by hunk: with a gutter to pick lines and a button to stage a
// hunk where it can be staged in parts, and a + on each line where it can be
// commented, the comments under the lines they are on.
import * as React from 'react';
import { memo } from 'react';
import * as DiffModel from '../../../../shared/src/git-diff-model';
import type { ParsedDiff } from '../../../../shared/src/git-diff-model';
import { buttonName } from '../diff-comments/comment-words';
import { LineComment } from '../diff-comments/LineComment';
import { useLineButtons, type LineButtons } from '../diff-comments/use-line-buttons';
import type { LineComments } from '../diff-comments/use-line-comments';

type Hunk = ParsedDiff['hunks'][number];
type Line = Hunk['lines'][number];

function signOf(kind: Line['kind']): string {
  if (kind === 'add') return '+';
  return kind === 'remove' ? '−' : ' ';
}

interface LineProps {
  line: Line;
  /** Null where no line can be picked. */
  verb: string | null;
  isPicked: boolean;
  /** For the + of the line; null where there is none. */
  plus: string | null;
  isStop: boolean;
  isChosen: boolean;
}

const classOf = ({ line, isPicked, isChosen }: LineProps): string => `git-dl ${line.kind}${isPicked ? ' picked' : ''}${isChosen ? ' in-range' : ''}`;

/** The numbers of a line on both sides, and its sign: where it is picked. */
function Gutter({ line, pick }: Readonly<{ line: Line; pick: string | undefined }>): React.ReactElement {
  return (
    <span className="git-dl-gutter" title={pick}>
      <span className="git-dl-num">{line.oldLine ?? ''}</span>
      <span className="git-dl-num">{line.newLine ?? ''}</span>
      <span className="git-dl-sign">{signOf(line.kind)}</span>
    </span>
  );
}

/** The line in which git notes that the file ends with no new line. */
const EndNote = ({ line }: Readonly<{ line: Line }>): React.ReactElement => (
  <div className="git-dl eof">
    <span className="git-dl-gutter" />
    <span className="git-dl-text">{line.text.replace(/^\\ ?/, '')}</span>
  </div>
);

/** A diff has thousands: one is drawn again only when something of its own changed. */
const HunkLine = memo(function HunkLine(props: Readonly<LineProps>): React.ReactElement {
  const { line, verb, plus, isStop } = props;
  // The same when the page is drawn again, which gives the focus back by it.
  const id = `git-line-${line.index}`;
  const pick = verb !== null && line.kind !== 'context' ? `Click or drag to pick lines to ${verb.toLowerCase()}; Shift+click picks a range` : undefined;
  const isCommented = plus !== null;
  return (
    <div className={classOf(props)} data-index={pick && line.index} data-line={isCommented ? line.index : undefined}>
      <Gutter line={line} pick={pick} />
      {isCommented ? <button type="button" id={`${id}-add`} className="git-dl-add" tabIndex={isStop ? 0 : -1} aria-label={plus} aria-describedby={id} /> : null}
      <span className="git-dl-text" id={isCommented ? id : undefined}>
        {line.text || ' '}
      </span>
    </div>
  );
});

interface HunksProps {
  parsed: ParsedDiff;
  /** 'Stage' or 'Unstage', for the side shown; null where it is not staged in parts. */
  verb: string | null;
  picked: ReadonlySet<number>;
  onStage: (lines: number[]) => void;
  /** Null where the lines take no comment. */
  comments: LineComments | null;
}

function HunkHead({ hunk, h, verb, onStage }: Readonly<Pick<HunksProps, 'verb'> & { hunk: Hunk; h: number; onStage: () => void }>): React.ReactElement {
  return (
    <div className="git-hunk-head">
      <span className="git-hunk-range mono">{`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`}</span>
      <span className="git-hunk-section mono">{hunk.section}</span>
      {verb === null ? null : (
        <button type="button" className="ws-ghost ws-ghost--sm git-hunk-act" data-hunk={h} onClick={onStage}>
          {verb} Hunk
        </button>
      )}
    </div>
  );
}

/** The lines of a hunk with the comments among them, all in one list: a comment that moves is not made again. */
function rowsOf(hunk: Hunk, { verb, picked, comments }: HunksProps, { stop, chosen }: LineButtons): React.ReactElement[] {
  const range = chosen && chosen.count > 1 ? chosen : null;
  const plusOf = (line: Line): string => buttonName(line, range && line.index === stop ? range.count : 1);
  return hunk.lines.flatMap((line) => {
    const { index } = line;
    if (line.kind === 'eof') return [<EndNote key={index} line={line} />];
    const isChosen = range !== null && index >= range.first && index <= range.last;
    const row = <HunkLine key={index} line={line} verb={verb} isPicked={picked.has(index)} plus={comments && plusOf(line)} isStop={index === stop} isChosen={isChosen} />;
    const under = comments?.under.get(index);
    return comments && under ? [row, ...under.map(({ comment, at }) => <LineComment key={comment.id} comment={comment} comments={comments} at={at} />)] : [row];
  });
}

export function Hunks(props: Readonly<HunksProps>): React.ReactElement {
  const { parsed, verb, onStage, comments } = props;
  const buttons = useLineButtons(parsed, (first, last) => comments?.start(first, last));
  return (
    <div className="git-hunks" {...(comments && buttons.handlers)}>
      {parsed.hunks.map((hunk, h) => (
        <div className="git-hunk" data-hunk={h} key={h}>
          <HunkHead
            hunk={hunk}
            h={h}
            verb={verb}
            onStage={() => {
              onStage(DiffModel.changedLineIndices(parsed, h));
            }}
          />
          {rowsOf(hunk, props, buttons)}
        </div>
      ))}
    </div>
  );
}
