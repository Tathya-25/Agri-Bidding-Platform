import crypto from 'node:crypto';
import type { Db } from '../db/connection.ts';
import { ApiError } from '../middleware/errors.ts';
import type { AppNotification, NotificationType } from '../../shared/types.ts';

/** The page shows the newest ones only; "mark all read" still covers the rest. */
const LIST_LIMIT = 100;

/** Pages that notifications open. */
export const links = {
  producerOrder: (orderId: string) => `/producer/orders/${orderId}`,
  /** For the contract's two parties only: a losing bidder must never be sent here. */
  contract: (contractId: string) => `/contracts/${contractId}`,
  archivedBids: '/my-bids?tab=archived',
} as const;

export interface NewNotification {
  userId: string;
  type: NotificationType;
  title: string;
  /** Bids are sealed: text for one bidder must never name another, or any amount but their own. */
  body: string;
  link: string;
  now: number;
}

/** Call inside the same transaction as the event, so there is never one without the other. */
export function notify(db: Db, n: NewNotification): void {
  db.prepare(
    `INSERT INTO notifications (id, user_id, type, title, body, link, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
  ).run(crypto.randomUUID(), n.userId, n.type, n.title, n.body, n.link, n.now);
}

interface NotificationRow {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  is_read: number;
  created_at: number;
}

/** The user's own notifications, newest first. */
export function listNotifications(db: Db, userId: string): AppNotification[] {
  const rows = db
    .prepare(
      `SELECT id, type, title, body, link, is_read, created_at FROM notifications
        WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ${LIST_LIMIT}`,
    )
    .all(userId) as unknown as NotificationRow[];
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    link: r.link,
    isRead: r.is_read === 1,
    createdAt: r.created_at,
  }));
}

export function unreadCount(db: Db, userId: string): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0').get(userId) as { n: number };
  return Number(row.n);
}

/** Idempotent. Someone else's notification looks the same as one that does not exist. */
export function markRead(db: Db, userId: string, notificationId: string): void {
  const { changes } = db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(notificationId, userId);
  if (Number(changes) !== 1) throw new ApiError(404, 'NOTIFICATION_NOT_FOUND', 'This notification does not exist.');
}

export function markAllRead(db: Db, userId: string): void {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0').run(userId);
}
