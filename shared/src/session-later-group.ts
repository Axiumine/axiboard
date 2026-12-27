// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists' last group, whatever the grouping: the sessions set aside until
// later. A search finds them in their own groups.
import { groupCards, lastGroupsLast } from './session-view-model';
import type { GroupBy, GroupContext, SessionCard, SessionGroup, ViewSession } from './session-view-model';

const LATER_KEY = 'later';

type LaterContext<S> = GroupContext<S> & { isSetAside?(session: S): boolean; searchIds?: ReadonlySet<string> | null };

/** groupCards, with the ones set aside in a group of their own. */
function groupWithLater<S extends ViewSession, C extends SessionCard<S>>(cards: readonly C[], by: GroupBy, ctx: LaterContext<S>): SessionGroup<C>[] {
  const aside = ctx.searchIds ? [] : cards.filter((card) => ctx.isSetAside?.(card.session));
  if (!aside.length) return groupCards<S, C>(cards, by, ctx);
  const groups = groupCards<S, C>(
    cards.filter((card) => !aside.includes(card)),
    by,
    ctx,
  );
  return [
    // With no grouping the others have no heading: now there are two groups to tell apart.
    ...groups.map((group) => (group.kind === 'none' ? { ...group, label: 'Now' } : group)),
    { key: LATER_KEY, label: 'Later', kind: 'other', last: true, cards: aside },
  ];
}

/** lastGroupsLast, with Later after the others that go last. */
function laterGroupLast<G extends { key: string; last?: boolean }>(groups: readonly G[]): G[] {
  const ordered = lastGroupsLast(groups);
  return [...ordered.filter(({ key }) => key !== LATER_KEY), ...ordered.filter(({ key }) => key === LATER_KEY)];
}

export { LATER_KEY, groupWithLater, laterGroupLast };
