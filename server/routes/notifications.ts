import { Router } from 'express';
import { getDb } from '../db/connection.ts';
import { requireAuth } from '../middleware/auth.ts';
import { listNotifications, markAllRead, markRead, unreadCount } from '../services/notifications.ts';
import type { NotificationsResponse, UnreadCountResponse } from '../../shared/types.ts';

// Every query is scoped to req.user.id: there is no way to name another user here.
export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

const unread = (userId: string): UnreadCountResponse => ({ unreadCount: unreadCount(getDb(), userId) });

notificationsRouter.get('/', (req, res) => {
  const { id } = req.user!;
  const body: NotificationsResponse = { notifications: listNotifications(getDb(), id), ...unread(id) };
  res.json(body);
});

notificationsRouter.get('/unread-count', (req, res) => {
  res.json(unread(req.user!.id));
});

notificationsRouter.post('/read-all', (req, res) => {
  markAllRead(getDb(), req.user!.id);
  res.json(unread(req.user!.id));
});

notificationsRouter.post('/:id/read', (req, res) => {
  markRead(getDb(), req.user!.id, req.params.id);
  res.json(unread(req.user!.id));
});
