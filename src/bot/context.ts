import type { AdminRole } from '@prisma/client';
import type { Context } from 'grammy';
import type { Services } from '../services';

export type BotContext = Context & {
  svc: Services;
  /** null for regular users (and in groups). */
  role: AdminRole | null;
};
