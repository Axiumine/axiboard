// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A diff that can be staged in parts, drawn hunk by hunk with a gutter to pick
// lines.
import * as React from 'react';
import * as DiffModel from '../../../../shared/src/git-diff-model';
import type { ParsedDiff } from '../../../../shared/src/git-diff-model';

type Line = ParsedDiff['hunks'][number]['lines'][number];

function signOf(kind: Line['kind']): string {
  if (kind === 'add') return '+';
  return kind === 'remove' ? '−' : ' ';
}

function HunkLine({ line, verb, picked }: Readonly<{ line: Line; verb: string; picked: Set<number> }>): React.ReactElement {
  if (line.kind === 'eof') {
    return (
      <div className="git-dl eof">
        <span className="git-dl-gutter" />
        <span className="git-dl-text">{line.text.replace(/^\\ ?/, '')}</span>
      </div>
    );
  }
  const changed = line.kind === 'add' || line.kind === 'remove';
  const on = changed && picked.has(line.index);
  return (
    <div className={`git-dl ${line.kind}${on ? ' picked' : ''}`} data-index={changed ? line.index : undefined}>
      <span className="git-dl-gutter" title={changed ? `Click or drag to pick lines to ${verb.toLowerCase()}; Shift+click picks a range` : undefined}>
        <span className="git-dl-num">{line.oldLine ?? ''}</span>
        <span className="git-dl-num">{line.newLine ?? ''}</span>
        <span className="git-dl-sign">{signOf(line.kind)}</span>
      </span>
      <span className="git-dl-text">{line.text ? line.text : ' '}</span>
    </div>
  );
}

interface HunksProps {
  parsed: ParsedDiff;
  /** 'Stage' or 'Unstage', for the side shown. */
  verb: string;
  picked: Set<number>;
  onStage: (lines: number[]) => void;
}

export function Hunks({ parsed, verb, picked, onStage }: Readonly<HunksProps>): React.ReactElement {
  return (
    <div className="git-hunks">
      {parsed.hunks.map((hunk, h) => (
        <div className="git-hunk" data-hunk={h} key={h}>
          <div className="git-hunk-head">
            <span className="git-hunk-range mono">{`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`}</span>
            <span className="git-hunk-section mono">{hunk.section}</span>
            <button
              type="button"
              className="ws-ghost ws-ghost--sm git-hunk-act"
              data-hunk={h}
              onClick={() => {
                onStage(DiffModel.changedLineIndices(parsed, h));
              }}
            >
              {verb} Hunk
            </button>
          </div>
          {hunk.lines.map((line) => (
            <HunkLine key={line.index} line={line} verb={verb} picked={picked} />
          ))}
        </div>
      ))}
    </div>
  );
}
