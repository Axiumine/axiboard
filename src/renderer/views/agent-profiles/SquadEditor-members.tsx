// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of the squad being written: each with its part and its place, and who can still join.
import type { ReactElement } from 'react';
import { SQUAD_MEMBERS_MAX, SQUAD_PART_MAX, type SquadMemberRow } from '../../../../shared/src/agent-squads';
import { SQUADS_WORDS, memberId, movedMember, type MemberGroup } from '../../../../shared/src/agents-squads-text';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';

type Change = (members: SquadMemberRow[]) => void;

interface MemberProps {
  members: readonly SquadMemberRow[];
  index: number;
  member: SquadMemberRow;
  onChange: Change;
}

function Moves({ members, index, member, onChange }: Readonly<MemberProps>): ReactElement {
  return (
    <span className="agp-member-moves">
      <button type="button" className="ws-btn ws-btn--sm" aria-label={`Move ${member.name} up`} disabled={index === 0} onClick={() => onChange(movedMember(members, index, -1))}>
        ↑
      </button>
      <button type="button" className="ws-btn ws-btn--sm" aria-label={`Move ${member.name} down`} disabled={index === members.length - 1} onClick={() => onChange(movedMember(members, index, 1))}>
        ↓
      </button>
      <button type="button" className="ws-btn ws-btn--sm" aria-label={`Remove ${member.name}`} onClick={() => onChange(members.filter((other) => other !== member))}>
        <Icon svg={PICONS.x(12)} />
      </button>
    </span>
  );
}

function Member(props: Readonly<MemberProps>): ReactElement {
  const { members, index, member, onChange } = props;
  return (
    <li className="agp-member">
      <div className="agp-member-head">
        <span className="agp-item-text">
          <span className="ws-card-strong">{member.name}</span>
          <span className="agp-dim">{member.role}</span>
          {member.problem ? <span className="agp-tag-warn">{member.problem}</span> : null}
        </span>
        <Moves {...props} />
      </div>
      <input className="gg-field-input" aria-label={`${SQUADS_WORDS.part}: ${member.name}`} placeholder={SQUADS_WORDS.part} maxLength={SQUAD_PART_MAX} value={member.part} onChange={(event) => onChange(members.map((other, place) => (place === index ? { ...other, part: event.target.value } : other)))} />
    </li>
  );
}

function AddMember({ groups, onAdd }: Readonly<{ groups: readonly MemberGroup[]; onAdd: (member: SquadMemberRow) => void }>): ReactElement {
  const add = (id: string): void => {
    const member = groups.flatMap(({ members }) => members).find((one) => memberId(one) === id);
    if (member) onAdd(member);
  };
  return (
    <select className="settings-select" aria-label={SQUADS_WORDS.addMember} value="" onChange={(event) => add(event.target.value)}>
      <option value="">{SQUADS_WORDS.addMember}</option>
      {groups.map(({ name, members }) => (
        <optgroup key={name} label={name}>
          {members.map((member) => (
            <option key={memberId(member)} value={memberId(member)} title={member.role}>
              {member.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

export function SquadMembers({ members, groups, onChange }: Readonly<{ members: readonly SquadMemberRow[]; groups: readonly MemberGroup[]; onChange: Change }>): ReactElement {
  return (
    <div className="gg-field">
      <span className="gg-field-label">{SQUADS_WORDS.members}</span>
      <ol className="agp-members">
        {members.map((member, index) => (
          <Member key={memberId(member)} members={members} index={index} member={member} onChange={onChange} />
        ))}
      </ol>
      {members.length < SQUAD_MEMBERS_MAX ? <AddMember groups={groups} onAdd={(member) => onChange([...members, member])} /> : <span className="agp-dim">{SQUADS_WORDS.full}</span>}
    </div>
  );
}
