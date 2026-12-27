// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Compare button and the one beside it for a window of its own (D2b: the
// component of compare.ts's gitGraphCompareButtonsHtml, drawn in the control
// bar's compare slot). Nothing under two ticked commits.
import { Icon } from '../../../ui/Icon';
import { pageDeps } from '../page-deps';
import { GG_COMPARE_MAX } from './compare';

const icon = (name: string, size: number): string => pageDeps.gitGraphIcon(name, size);

/** opts.mixed: the ticked commits are of different repositories (the History showing several), which cannot be compared. */
export function GitGraphCompareButtons({ count, mixed = false }: { count: number; mixed?: boolean }) {
  if (count < 2) return null;
  const max = GG_COMPARE_MAX;
  const tooMany = count > max;
  const title = mixed ? 'Compare works within one repository: the selected commits are from several' : tooMany ? `Compare up to ${max} commits: ${count} are selected` : 'Compare the selected commits step by step, from the oldest';
  const disabled = tooMany || mixed;
  return (
    <>
      <button type="button" className="gg-toolbar-btn gg-compare-btn" id="gg-compare-btn" title={title} disabled={disabled}>
        <Icon svg={icon('compare', 13)} />
        <span>{`Compare ${count}`}</span>
      </button>
      <button type="button" className="gg-icon-btn" id="gg-compare-window-btn" title={disabled ? title : 'Compare the selected commits in a window of their own'} disabled={disabled}>
        <Icon svg={icon('popOut', 13)} />
      </button>
    </>
  );
}
