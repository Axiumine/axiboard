// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { useLessonsOptions } from '@/agents/learn/useLessonsOptions';
import { buildKeyOf, itemKeyOf } from '@/factory/mark-model';
import { useFactoryMarks } from '@/factory/mark-queries';
import { useFactorySend } from '@/factory/queries';
import { phaseItemPrompt, phasePrompt, todoPrompt, type Phase, type PlanItem, type ProjectPlan } from '@/projects/model';
import { keepShowsArchived, phaseKey, shelvesOf, showsArchived } from '@/projects/plan';
import { useProjectUi } from '@/projects/ui-store';
import { colors, spacing } from '@/theme';
import { FactoryMark } from '../factory/FactoryMark';
import { Sheet } from '../Sheet';
import { TextPrompt } from '../TextPrompt';
import { entryOptions, textOf, type Entry } from './plan-menu';
import type { StartRequest } from './StartSheet';
import { Section, SectionLink } from './Section';
import { Sought } from './Sought';
import { usePlanWrites, type Deleted } from './usePlanWrites';

/** Which part of the plan data a section shows: the phases or the todos. */
export type PlanPart = 'plan' | 'todos';
/** What the dialog of a new entry makes: a phase, an item of a phase, a todo, or what an older computer puts where it likes. */
type Adding = 'phase' | 'plan' | 'todo' | { phase: Phase };

const headingOf = (phase: Phase): PlanItem => ({ line: phase.line, text: phase.title, done: phase.done, id: phase.id });
const titleOf = (adding: Adding | null): string => (adding === 'todo' ? 'New todo' : adding === 'phase' ? 'New phase' : adding && adding !== 'plan' ? `New item in “${adding.phase.title}”` : 'Add to the plan');

/**
 * The plan's phases (`part` 'plan') or the todos ('todos'): tick, add, edit,
 * move, delete, or start a session on any of them. What is done is in the archive: the archived
 * phases under the active ones while they are shown (a choice that is kept),
 * the done todos on request, as on the desktop.
 */
export function PlanSection({
  projectId,
  data,
  part,
  onChanged,
  onStart,
  onReveal,
  onDeleted,
}: {
  projectId: string;
  data: ProjectPlan;
  part: PlanPart;
  onChanged: () => void;
  onStart: (start: StartRequest) => void;
  /** Scrolls to a phase that was asked for elsewhere. */
  onReveal: (row: ViewInstance) => void;
  onDeleted: (deleted: Deleted) => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [showArchived, setShowArchived] = useState(showsArchived);
  const [showDone, setShowDone] = useState(false);
  const [selected, setSelected] = useState<Entry | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [planPhase, patchUi] = useProjectUi(projectId, (ui) => ui.planPhase ?? null);
  const [sought, setSought] = useState<{ id: string } | null>(null);
  const { plan, todos } = data;
  // The factory's marks on the rows: read from the state the Factory tab reads, and nothing at all while the factory is off.
  const factory = useFactoryMarks(projectId);
  const factorySend = useFactorySend(projectId);
  const lessons = useLessonsOptions(projectId);
  const mark = (source: 'plan' | 'todo', id: string | undefined, done: boolean) =>
    done ? null : (
      <FactoryMark
        factory={factory}
        itemKey={itemKeyOf(source, id)}
        busy={factorySend.busy}
        onSend={(action) => {
          void factorySend.send(action);
        }}
      />
    );
  const buildKey = (source: 'plan' | 'todo', id: string | undefined) => buildKeyOf(factory, itemKeyOf(source, id));
  const shelves = shelvesOf(data);
  const inFiles = data.store !== 'db';
  // A phase that was asked for is there to be read, whatever was folded or left out before.
  if (planPhase && planPhase !== sought) {
    setSought(planPhase);
    setOpen((before) => ({ ...before, [planPhase.id]: true }));
    if (shelves.archived.some(({ id }) => id === planPhase.id)) setShowArchived(true);
  }
  const reveal = (row: ViewInstance) => {
    onReveal(row);
    patchUi({ planPhase: null });
  };

  const writes = usePlanWrites({ projectId, data, onChanged, onDeleted });
  const { canArrange, isReadOnly } = writes;
  const tick = isReadOnly ? undefined : writes.tick;
  const isOpen = (phase: Phase) => open[phaseKey(phase)] ?? (!phase.archivedAt && phase.line === plan.next?.line);
  const toggleArchived = () => {
    keepShowsArchived(!showArchived);
    setShowArchived(!showArchived);
  };

  const startFor = (entry: Entry): StartRequest => {
    const title = textOf(entry);
    const planItem = { file: entry.file, itemText: title };
    if (entry.file === 'todos') return { title, prompt: todoPrompt(data, entry.item), planItem, factoryKey: buildKey('todo', entry.item.id) };
    const { phase, item } = entry;
    return item ? { title, prompt: phaseItemPrompt(data, phase, item), planItem, factoryKey: buildKey('plan', item.id) } : { title, prompt: phasePrompt(data, phase), planItem, factoryKey: buildKey('plan', phase.id) };
  };
  const rename = (entry: Entry, text: string) => void writes.rewrite(entry.file, entry.item ?? headingOf(entry.phase), text);
  const add = (to: Adding, text: string) => {
    if (to === 'todo') return void writes.addTodo(text);
    if (to === 'plan') return void writes.addToPlan(text);
    if (to === 'phase') return void writes.apply({ op: 'add_phase', text });
    // The phase it goes into is there to be read from then on.
    setOpen((before) => ({ ...before, [phaseKey(to.phase)]: true }));
    void writes.apply({ op: 'add_item', phase: to.phase.id, text });
  };

  const todoRow = (item: PlanItem) => <ItemRow key={item.id ?? item.line} item={item} mark={mark('todo', item.id, item.done)} onTick={tick && ((done) => tick('todos', item, done))} onLongPress={() => setSelected({ file: 'todos', item })} />;
  const phaseRow = (phase: Phase) =>
    phase.single ? (
      <ItemRow key={phaseKey(phase)} item={headingOf(phase)} mark={mark('plan', phase.id, phase.done || !!phase.archivedAt)} onTick={tick && ((done) => tick('plan', headingOf(phase), done))} onLongPress={() => setSelected({ file: 'plan', phase })} />
    ) : (
      <Sought key={phaseKey(phase)} isWanted={!!planPhase && planPhase.id === phase.id} onReveal={reveal}>
        <Pressable onPress={() => setOpen((o) => ({ ...o, [phaseKey(phase)]: !isOpen(phase) }))} onLongPress={() => setSelected({ file: 'plan', phase })} style={({ pressed }) => [styles.phase, pressed && styles.pressed]} accessibilityRole="button" accessibilityState={{ expanded: isOpen(phase) }}>
          <Check done={phase.done} onPress={tick && (() => tick('plan', headingOf(phase), !phase.done))} />
          <Text style={[styles.phaseTitle, phase.done && styles.doneText]} numberOfLines={2}>
            {phase.title}
          </Text>
          {mark('plan', phase.id, phase.done || !!phase.archivedAt)}
          <Text style={styles.count}>
            {phase.ticked}/{phase.items.length}
          </Text>
          <Ionicons name={isOpen(phase) ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textFaint} />
        </Pressable>
        {isOpen(phase) ? phase.items.map((item) => <ItemRow key={item.id ?? item.line} item={item} indent mark={mark('plan', item.id, item.done)} onTick={tick && ((done) => tick('plan', item, done))} onLongPress={() => setSelected({ file: 'plan', item, phase })} />) : null}
        {isOpen(phase) && canArrange && phase.id && !phase.archivedAt ? (
          <View style={styles.indent}>
            <SectionLink label="Add an item…" onPress={() => setAdding({ phase })} />
          </View>
        ) : null}
      </Sought>
    );

  return (
    <>
      {part === 'plan' ? (
        <Section title={plan.total ? `Plan · ${plan.done} of ${plan.total} done` : 'Plan'}>
          {!data.hasTracker ? <Text style={styles.empty}>{isReadOnly ? 'No plan tracker yet.' : inFiles ? 'No plan tracker yet. Ask a session to write plan-tracker.md, or add the first item.' : `No plan yet. Ask a session for one, or add the first ${canArrange ? 'phase' : 'item'}.`}</Text> : null}
          {shelves.phases.map(phaseRow)}
          {!shelves.phases.length && shelves.archived.length ? <Text style={styles.empty}>No active phase: what is done is in the archive.</Text> : null}
          {canArrange ? <SectionLink label="Add a phase…" onPress={() => setAdding('phase')} /> : isReadOnly ? null : <SectionLink label="Add to the plan…" onPress={() => setAdding('plan')} />}
          {shelves.archived.length ? <ShowRow label="Show archived" count={shelves.archived.length} on={showArchived} onPress={toggleArchived} /> : null}
          {showArchived ? shelves.archived.map(phaseRow) : null}
        </Section>
      ) : (
        <Section title={todos.length ? `Todos · ${shelves.todos.length} open` : 'Todos'}>
          {!shelves.todos.length ? <Text style={styles.empty}>{todos.length ? 'Everything is done.' : isReadOnly ? 'Nothing open.' : `Nothing open. Any session can add ${inFiles ? 'to todos.md' : 'a todo'}, or add one here.`}</Text> : null}
          {shelves.todos.map(todoRow)}
          {isReadOnly ? null : <SectionLink label="Add a todo…" onPress={() => setAdding('todo')} />}
          {shelves.doneTodos.length ? <ShowRow label="Show done" count={shelves.doneTodos.length} on={showDone} onPress={() => setShowDone(!showDone)} /> : null}
          {showDone ? shelves.doneTodos.map(todoRow) : null}
        </Section>
      )}

      <Sheet
        visible={!!selected}
        title={selected ? textOf(selected) : undefined}
        options={
          selected
            ? entryOptions({
                data,
                entry: selected,
                writes,
                onStart: () => onStart(startFor(selected)),
                onEdit: () => setEditing(selected),
                onAddItem: (phase) => setAdding({ phase }),
                lessons: selected.item ? [] : lessons(selected.phase),
              })
            : []
        }
        onClose={() => setSelected(null)}
      />
      <TextPrompt
        visible={!!editing}
        title={editing && !editing.item ? 'Rename the phase' : 'Edit'}
        initialValue={editing ? textOf(editing) : ''}
        onClose={() => setEditing(null)}
        onSubmit={(text) => {
          if (editing && text && text !== textOf(editing)) rename(editing, text);
        }}
      />
      <TextPrompt
        visible={!!adding}
        title={titleOf(adding)}
        confirm="Add"
        onClose={() => setAdding(null)}
        onSubmit={(text) => {
          if (adding && text) add(adding, text);
        }}
      />
    </>
  );
}

/** The box of a tick; of a plan that is only read, one that does nothing. */
function Check({ done, onPress }: { done: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} hitSlop={8} style={!onPress && styles.off} accessibilityRole="checkbox" accessibilityState={{ checked: done, disabled: !onPress }}>
      <Ionicons name={done ? 'checkbox' : 'square-outline'} size={20} color={done ? colors.running : colors.textDim} />
    </Pressable>
  );
}

/** A tick that shows more of the list under it: the archived phases, the done todos. */
function ShowRow({ label, count, on, onPress }: { label: string; count: number; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.show, pressed && styles.pressed]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
      <Ionicons name={on ? 'checkbox' : 'square-outline'} size={18} color={on ? colors.accent : colors.textDim} />
      <Text style={styles.showText}>{label}</Text>
      <Text style={styles.count}>{count}</Text>
    </Pressable>
  );
}

function ItemRow({ item, indent, mark, onTick, onLongPress }: { item: PlanItem; indent?: boolean; mark?: ReactNode; onTick?: (done: boolean) => void; onLongPress: () => void }) {
  return (
    <Pressable onLongPress={onLongPress} style={({ pressed }) => [styles.item, indent && styles.indent, pressed && styles.pressed]}>
      <Check done={item.done} onPress={onTick && (() => onTick(!item.done))} />
      <Text style={[styles.itemText, item.done && styles.doneText]}>{item.text}</Text>
      {mark}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  phase: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  phaseTitle: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  count: { color: colors.textFaint, fontSize: 12 },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: 6 },
  indent: { paddingLeft: spacing.xl },
  itemText: { flex: 1, color: colors.text, fontSize: 15, lineHeight: 20 },
  doneText: { color: colors.textFaint, textDecorationLine: 'line-through' },
  show: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, marginTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  showText: { color: colors.textDim, fontSize: 15 },
  pressed: { backgroundColor: colors.raised },
  off: { opacity: 0.5 },
  empty: { color: colors.textFaint, fontSize: 13, paddingVertical: spacing.sm },
});
