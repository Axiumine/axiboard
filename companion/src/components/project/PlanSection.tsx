// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Text, type ViewInstance } from 'react-native';

import { useLessonsOptions } from '@/agents/learn/useLessonsOptions';
import { buildKeyOf, itemKeyOf } from '@/factory/mark-model';
import { useFactoryMarks } from '@/factory/mark-queries';
import { useFactorySend } from '@/factory/queries';
import { phaseItemPrompt, phasePrompt, todoPrompt, type Phase, type PlanItem, type ProjectPlan } from '@/projects/model';
import { hasArchive, keepShowsArchived, phaseKey, shelvesOf, showsArchived } from '@/projects/plan';
import { act } from '@/projects/queries';
import { useProjectUi } from '@/projects/ui-store';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { FactoryMark } from '../factory/FactoryMark';
import { Sheet } from '../Sheet';
import { TextPrompt } from '../TextPrompt';
import type { StartRequest } from './StartSheet';
import { Section, SectionLink } from './Section';
import { Sought } from './Sought';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import type { PlanChange } from '@axiboard/shared/remote/dto';

/** Which part of the plan data a section shows: the phases or the todos. */
export type PlanPart = 'plan' | 'todos';
type File = PlanPart;
type Selected = { file: File; item: PlanItem; phase?: Phase };
/** A line that is ticked or rewritten: an item, a todo, or a phase's heading. */
type Line = Pick<PlanItem, 'line' | 'text' | 'id'>;

/**
 * The plan's phases (`part` 'plan') or the todos ('todos'): tick, add, edit, or
 * start a session on any of them. What is done is in the archive: the archived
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
}: {
  projectId: string;
  data: ProjectPlan;
  part: PlanPart;
  onChanged: () => void;
  onStart: (start: StartRequest) => void;
  /** Scrolls to a phase that was asked for elsewhere. */
  onReveal: (row: ViewInstance) => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [showArchived, setShowArchived] = useState(showsArchived);
  const [showDone, setShowDone] = useState(false);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [selectedPhase, setSelectedPhase] = useState<Phase | null>(null);
  const [editing, setEditing] = useState<Selected | null>(null);
  const [adding, setAdding] = useState<File | null>(null);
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

  const run = async (method: RemoteMethod, params: unknown[]) => {
    try {
      await act(method, params);
    } catch (err: any) {
      Alert.alert('That did not work', err.message);
    }
    onChanged();
  };
  // By its id where the computer takes changes by id and keeps one for the line (Axiboard 1.6). Else by the number of the
  // line, with the text seen on it: an older computer changes nothing if the plan moved meanwhile.
  const byId = useCapability('apply-plan-ops');
  const apply = (change: PlanChange) => run('apply-plan-ops', [projectId, [change]]);
  const tick = (file: File, item: Line, done: boolean) => (byId && item.id ? apply({ op: 'set_done', id: item.id, done }) : run('set-plan-item', [projectId, file, item.line, done, item.text]));
  const rewrite = (file: File, item: Line, text: string) => (byId && item.id ? apply({ op: 'set_text', id: item.id, text }) : run('edit-plan-item', [projectId, file, item.line, text, item.text]));
  // The computer picks the phase a new item of the plan goes into, so that one is never added by id.
  const add = (file: File, text: string) => (byId && file === 'todos' ? apply({ op: 'add_todo', text }) : run('append-plan-item', [projectId, file, text]));
  const isOpen = (phase: Phase) => open[phaseKey(phase)] ?? (!phase.archivedAt && phase.line === plan.next?.line);
  const toggleArchived = () => {
    keepShowsArchived(!showArchived);
    setShowArchived(!showArchived);
  };

  const startFor = (target: Selected): StartRequest =>
    target.file === 'todos'
      ? { title: target.item.text, prompt: todoPrompt(data, target.item), planItem: { file: 'todos', itemText: target.item.text }, factoryKey: buildKey('todo', target.item.id) }
      : target.phase && !target.phase.single
        ? { title: target.item.text, prompt: phaseItemPrompt(data, target.phase, target.item), planItem: { file: 'plan', itemText: target.item.text }, factoryKey: buildKey('plan', target.item.id) }
        : {
            title: target.item.text,
            prompt: phasePrompt(data, target.phase || { title: target.item.text, line: target.item.line, headingDone: null, items: [], ticked: 0, done: target.item.done }),
            planItem: { file: 'plan', itemText: target.item.text },
            factoryKey: buildKey('plan', target.phase?.id),
          };

  const todoRow = (item: PlanItem) => <ItemRow key={item.id ?? item.line} item={item} mark={mark('todo', item.id, item.done)} onTick={(done) => tick('todos', item, done)} onLongPress={() => setSelected({ file: 'todos', item })} />;
  const headingOf = (phase: Phase): PlanItem => ({ line: phase.line, text: phase.title, done: phase.done, id: phase.id });
  const phaseRow = (phase: Phase) =>
    phase.single ? (
      <ItemRow key={phaseKey(phase)} item={headingOf(phase)} mark={mark('plan', phase.id, phase.done || !!phase.archivedAt)} onTick={(done) => tick('plan', headingOf(phase), done)} onLongPress={() => setSelected({ file: 'plan', item: headingOf(phase), phase })} />
    ) : (
      <Sought key={phaseKey(phase)} isWanted={!!planPhase && planPhase.id === phase.id} onReveal={reveal}>
        <Pressable onPress={() => setOpen((o) => ({ ...o, [phaseKey(phase)]: !isOpen(phase) }))} onLongPress={() => setSelectedPhase(phase)} style={({ pressed }) => [styles.phase, pressed && styles.pressed]} accessibilityRole="button" accessibilityState={{ expanded: isOpen(phase) }}>
          <Check done={phase.done} onPress={() => tick('plan', headingOf(phase), !phase.done)} />
          <Text style={[styles.phaseTitle, phase.done && styles.doneText]} numberOfLines={2}>
            {phase.title}
          </Text>
          {mark('plan', phase.id, phase.done || !!phase.archivedAt)}
          <Text style={styles.count}>
            {phase.ticked}/{phase.items.length}
          </Text>
          <Ionicons name={isOpen(phase) ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textFaint} />
        </Pressable>
        {isOpen(phase) ? phase.items.map((item) => <ItemRow key={item.id ?? item.line} item={item} indent mark={mark('plan', item.id, item.done)} onTick={(done) => tick('plan', item, done)} onLongPress={() => setSelected({ file: 'plan', item, phase })} />) : null}
      </Sought>
    );

  return (
    <>
      {part === 'plan' ? (
        <Section title={plan.total ? `Plan · ${plan.done} of ${plan.total} done` : 'Plan'}>
          {!data.hasTracker ? <Text style={styles.empty}>{inFiles ? 'No plan tracker yet. Ask a session to write plan-tracker.md, or add the first item.' : 'No plan yet. Ask a session for one, or add the first item.'}</Text> : null}
          {shelves.phases.map(phaseRow)}
          {!shelves.phases.length && shelves.archived.length ? <Text style={styles.empty}>No active phase: what is done is in the archive.</Text> : null}
          <SectionLink label="Add to the plan…" onPress={() => setAdding('plan')} />
          {shelves.archived.length ? <ShowRow label="Show archived" count={shelves.archived.length} on={showArchived} onPress={toggleArchived} /> : null}
          {showArchived ? shelves.archived.map(phaseRow) : null}
        </Section>
      ) : (
        <Section title={todos.length ? `Todos · ${shelves.todos.length} open` : 'Todos'}>
          {!shelves.todos.length ? <Text style={styles.empty}>{todos.length ? 'Everything is done.' : `Nothing open. Any session can add ${inFiles ? 'to todos.md' : 'a todo'}, or add one here.`}</Text> : null}
          {shelves.todos.map(todoRow)}
          <SectionLink label="Add a todo…" onPress={() => setAdding('todos')} />
          {shelves.doneTodos.length ? <ShowRow label="Show done" count={shelves.doneTodos.length} on={showDone} onPress={() => setShowDone(!showDone)} /> : null}
          {showDone ? shelves.doneTodos.map(todoRow) : null}
        </Section>
      )}

      <Sheet
        visible={!!selected}
        title={selected?.item.text}
        options={
          selected
            ? [
                { label: 'Start a session on this', onPress: () => onStart(startFor(selected)) },
                { label: 'Edit…', onPress: () => setEditing(selected) },
              ]
            : []
        }
        onClose={() => setSelected(null)}
      />
      <Sheet
        visible={!!selectedPhase}
        title={selectedPhase?.title}
        options={
          selectedPhase
            ? [
                {
                  label: 'Start a session on this phase',
                  onPress: () => onStart({ title: selectedPhase.title, prompt: phasePrompt(data, selectedPhase), planItem: { file: 'plan', itemText: selectedPhase.title }, factoryKey: buildKey('plan', selectedPhase.id) }),
                },
                // By its id: an archive is kept by a computer that has the plan in its database.
                ...(hasArchive(data) && selectedPhase.id
                  ? [
                      {
                        label: selectedPhase.archivedAt ? 'Unarchive' : 'Archive',
                        onPress: () => {
                          apply({ op: selectedPhase.archivedAt ? 'unarchive' : 'archive', id: selectedPhase.id });
                        },
                      },
                    ]
                  : []),
                ...lessons(selectedPhase),
              ]
            : []
        }
        onClose={() => setSelectedPhase(null)}
      />
      <TextPrompt
        visible={!!editing}
        title="Edit"
        initialValue={editing?.item.text || ''}
        onClose={() => setEditing(null)}
        onSubmit={(text) => {
          if (editing && text && text !== editing.item.text) rewrite(editing.file, editing.item, text);
        }}
      />
      <TextPrompt
        visible={!!adding}
        title={adding === 'todos' ? 'New todo' : 'Add to the plan'}
        confirm="Add"
        onClose={() => setAdding(null)}
        onSubmit={(text) => {
          if (adding && text) add(adding, text);
        }}
      />
    </>
  );
}

function Check({ done, onPress }: { done: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: done }}>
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

function ItemRow({ item, indent, mark, onTick, onLongPress }: { item: PlanItem; indent?: boolean; mark?: ReactNode; onTick: (done: boolean) => void; onLongPress: () => void }) {
  return (
    <Pressable onLongPress={onLongPress} style={({ pressed }) => [styles.item, indent && styles.indent, pressed && styles.pressed]}>
      <Check done={item.done} onPress={() => onTick(!item.done)} />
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
  empty: { color: colors.textFaint, fontSize: 13, paddingVertical: spacing.sm },
});
