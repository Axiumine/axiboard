// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What changed in a project's agent setup since it was last reviewed, and marking it reviewed.
import { CHANGED_AGAIN, reviewQuestion } from '@axiboard/shared/agent-setup-text';
import type { ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Scroll, State, colorOf, plainText, useTheme, type Tone } from '../../ui/kit';
import { guarded } from '../installers/actions';
import { acceptReview, openableFiles, readReview, reviewLines, type ReviewTone, type SetupReview } from './review';
import { projectOf } from '../../ui/target';

const TONES: Readonly<Record<ReviewTone, Tone>> = { heading: 'text', note: 'muted', warning: 'warning', added: 'ok', removed: 'danger', changed: 'accent' };

/** Asks, then marks what was read as reviewed; a setup that changed meanwhile is read again. */
function useMark(projectId: string, reload: () => void): (review: SetupReview) => void {
  const { link, dialogs, navigation } = useShell();
  return ({ files, hash }) =>
    guarded(dialogs, 'Not marked as reviewed', async () => {
      if (!(await dialogs.confirm({ ...reviewQuestion(files), danger: true, allows: true }))) return;
      if ((await acceptReview(link, projectId, hash)) === 'reviewed') {
        navigation.close();
        return;
      }
      dialogs.notice(`${CHANGED_AGAIN.title}. ${CHANGED_AGAIN.text}`, 'error');
      reload();
    });
}

/** "Open file": the values are hidden here, and what is hidden is read in the file itself. */
function useOpenFile(projectId: string): (review: SetupReview) => void {
  const { dialogs, navigation } = useShell();
  return ({ files }) =>
    guarded(dialogs, 'Not opened', async () => {
      const choices = openableFiles(files).map(({ absolute, path, status }) => ({ id: absolute, title: plainText(path), detail: status }));
      const filePath = choices.length > 1 ? await dialogs.pick({ title: 'Open file', choices }) : String(choices[0]?.id);
      if (filePath !== null) navigation.open('files.editor', { projectId, focusOn: { filePath, panel: '1' } });
    });
}

interface LinesProps {
  readonly review: SetupReview;
  readonly focused: boolean;
  readonly mark: (review: SetupReview) => void;
  readonly open: (review: SetupReview) => void;
}

function Lines({ review, focused, mark, open }: LinesProps): ReactNode {
  const theme = useTheme();
  const marking = review.files.length ? [{ key: 'm', label: 'mark reviewed', run: () => mark(review) }] : [];
  const opening = openableFiles(review.files).length ? [{ key: 'o', label: 'open file', run: () => open(review) }] : [];
  useKeys(focused, [...marking, ...opening]);
  return (
    <Scroll focused={focused}>
      <box flexDirection="column" flexShrink={0} paddingLeft={1}>
        {reviewLines(review).map(({ id, tone, text }) => (
          <text key={id} fg={colorOf(theme, TONES[tone])}>
            {tone === 'heading' ? <b>{text}</b> : text}
          </text>
        ))}
      </box>
    </Scroll>
  );
}

export function ReviewView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const review = useLoaded(`agent-setup:${projectId}`, (link) => readReview(link, projectId));
  const mark = useMark(projectId, review.reload);
  const open = useOpenFile(projectId);
  return <State of={review}>{(data) => <Lines review={data} focused={focused} mark={mark} open={open} />}</State>;
}
