import type { PrismaClient } from '@prisma/client';
import type { Api } from 'grammy';
import type { UserFromGetMe } from 'grammy/types';
import type { Logger } from '../logger';
import { ActivityService } from './activity';
import { AdminService } from './admins';
import { BroadcastService, type BroadcastOptions } from './broadcast';
import { ChannelService } from './channels';
import { CleanupService } from './cleanup';
import { GroupService, type Downloader } from './groups';
import { GuardService } from './guard';
import { MembershipService } from './membership';
import { Notifier } from './notifier';
import { OrderService } from './orders';
import { PromptTracker } from './prompts';
import { Scheduler } from './scheduler';
import { SettingsService } from './settings';
import { StateService } from './state';
import { UserService } from './users';

export interface Services {
  prisma: PrismaClient;
  api: Api;
  logger: Logger;
  me: UserFromGetMe;
  settings: SettingsService;
  users: UserService;
  admins: AdminService;
  state: StateService;
  notifier: Notifier;
  groups: GroupService;
  channels: ChannelService;
  membership: MembershipService;
  prompts: PromptTracker;
  activity: ActivityService;
  cleanup: CleanupService;
  orders: OrderService;
  guard: GuardService;
  scheduler: Scheduler;
  broadcast: BroadcastService;
}

/** Downloads a file the bot can see (the group's chat photo) via the Bot API file endpoint. */
export function telegramDownloader(api: Api, token: string): Downloader {
  return async (fileId) => {
    const f = await api.getFile(fileId);
    if (!f.file_path) return null;
    const res = await fetch(`https://api.telegram.org/file/bot${token}/${f.file_path}`);
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  };
}

export function createServices(deps: {
  prisma: PrismaClient;
  api: Api;
  me: UserFromGetMe;
  logger: Logger;
  download: Downloader;
  broadcast?: Partial<BroadcastOptions>;
}): Services {
  const { prisma, api, me, logger } = deps;
  const settings = new SettingsService(prisma);
  const users = new UserService(prisma);
  const admins = new AdminService(prisma);
  const notifier = new Notifier(api, admins, logger);
  const groups = new GroupService(prisma, api, me.id, logger, deps.download);
  const channels = new ChannelService(api, me.id);
  const membership = new MembershipService(api, logger);
  const prompts = new PromptTracker(prisma, logger);
  const activity = new ActivityService(prisma, logger);
  const cleanup = new CleanupService(prisma, api);
  const orders = new OrderService({ prisma, api, logger, groups, channels, settings, notifier, prompts, cleanup, users, admins });
  const guard = new GuardService({ api, logger, groups, orders, membership, prompts, activity, settings, admins, cleanup, notifier });
  const scheduler = new Scheduler({ prisma, orders, cleanup, activity, prompts, settings, logger });
  return {
    prisma,
    api,
    logger,
    me,
    settings,
    users,
    admins,
    state: new StateService(prisma),
    notifier,
    groups,
    channels,
    membership,
    prompts,
    activity,
    cleanup,
    orders,
    guard,
    scheduler,
    broadcast: new BroadcastService(prisma, api, users, logger, deps.broadcast),
  };
}
