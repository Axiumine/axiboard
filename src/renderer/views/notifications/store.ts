// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the notification center shows and does, in the bell's bubble and in its window:
// one box at a time, a page of it, read again when the main process says that
// something changed (onNotificationsChanged), here or on a phone.
import type {
  NotificationAction, NotificationBox, NotificationChange, NotificationCounts, NotificationPage, OwnCounts, UserNotification,
} from '../../../../shared/src/notifications-model';
import { ObservableValue } from '../../state/observable';

/** What window.api has for it (common/ipc/api-table.ts), with its types. */
export interface NotificationsApi {
  getNotifications(box: NotificationBox, before?: { lastAt: number; id: number }): Promise<NotificationPage>;
  moveNotifications(ids: number[], to: NotificationBox): Promise<NotificationChange>;
  moveAllNotifications(from: NotificationBox, to: NotificationBox, upTo: number): Promise<NotificationChange>;
  deleteNotifications(ids: number[]): Promise<NotificationChange>;
  deleteAllNotifications(box: NotificationBox, upTo: number): Promise<NotificationChange>;
  openNotification(id: number): Promise<{ opened: boolean }>;
  /** How many every device shows, and what each has of its own (countsFor). */
  onNotificationsChanged(listener: (counts: NotificationCounts, own?: OwnCounts) => void): () => void;
}

export const notificationsApi = (): NotificationsApi => window.api as unknown as NotificationsApi;

/** A whole box to delete, once the user says so: the notifications raised up to `upTo`, the ones in sight when asked. */
export interface DeleteQuestion {
  box: NotificationBox;
  count: number;
  upTo: number;
}

export interface CenterState {
  box: NotificationBox;
  /** Newest first; null until the box has been read. */
  items: readonly UserNotification[] | null;
  counts: NotificationCounts;
  /** Older ones are left. */
  more: boolean;
  question: DeleteQuestion | null;
  /** Why the last thing asked did not happen; '' when it did. */
  problem: string;
}

const NONE: NotificationCounts = { unread: 0, read: 0, archived: 0 };
const START: CenterState = { box: 'unread', items: null, counts: NONE, more: false, question: null, problem: '' };

export class NotificationsStore {
  readonly state = new ObservableValue<CenterState>(START);
  /** Which reading of a box is the last one: a slower one before it is dropped. */
  #reading = 0;

  /** Reads the box in sight and follows its changes; returns what stops following. */
  start(): () => void {
    void this.#read();
    return notificationsApi().onNotificationsChanged(() => { void this.#read(); });
  }

  show(box: NotificationBox): void {
    if (box === this.state.get().box) return;
    this.#set({ box, items: null, more: false, problem: '' });
    void this.#read();
  }

  /** The older ones, after the last in sight. */
  async showMore(): Promise<void> {
    const { box, items } = this.state.get();
    const last = items?.at(-1);
    if (!items || !last) return;
    const reading = ++this.#reading;
    const page = await notificationsApi().getNotifications(box, { lastAt: last.lastAt, id: last.id });
    if (reading === this.#reading) this.#set({ items: [...items, ...page.items], counts: page.counts, more: page.more });
  }

  /** One action of a notification: moved to another box, or deleted. */
  async act({ to }: Pick<NotificationAction, 'to'>, id: number): Promise<void> {
    const api = notificationsApi();
    this.#say(await (to === 'deleted' ? api.deleteNotifications([id]) : api.moveNotifications([id], to)));
  }

  /** One action of the whole box. Deleting it waits for the user's answer (deleteAll, or keepAll). */
  async actOnAll({ to }: NotificationAction): Promise<void> {
    const { box, items, counts } = this.state.get();
    const upTo = items?.[0]?.lastAt;
    if (upTo === undefined) return;
    if (to === 'deleted') this.#set({ question: { box, count: counts[box], upTo } });
    else this.#say(await notificationsApi().moveAllNotifications(box, to, upTo));
  }

  async deleteAll({ box, upTo }: DeleteQuestion): Promise<void> {
    this.#set({ question: null });
    this.#say(await notificationsApi().deleteAllNotifications(box, upTo));
  }

  keepAll(): void {
    this.#set({ question: null });
  }

  /** One that was opened here, without a session to show. */
  async read({ id, box }: UserNotification): Promise<void> {
    if (box === 'unread') await this.act({ to: 'read' }, id);
  }

  /** Reads one and opens its session, in the main window or its own; whether there was one to open. */
  async open(id: number): Promise<boolean> {
    const { opened } = await notificationsApi().openNotification(id);
    this.#set({ problem: opened ? '' : 'Its session is not in Axiboard any more.' });
    return opened;
  }

  async #read(): Promise<void> {
    const reading = ++this.#reading;
    const { items, counts, more } = await notificationsApi().getNotifications(this.state.get().box);
    if (reading === this.#reading) this.#set({ items, counts, more });
  }

  #say(change: NotificationChange): void {
    this.#set({ problem: 'error' in change ? change.error : '' });
  }

  #set(change: Partial<CenterState>): void {
    this.state.set({ ...this.state.get(), ...change });
  }
}
