process.env.TZ = 'Asia/Tashkent';

import { autoRetry } from '@grammyjs/auto-retry';
import { run } from '@grammyjs/runner';
import { PrismaClient } from '@prisma/client';
import { Bot } from 'grammy';
import { ALLOWED_UPDATES, setupBot } from './bot';
import { syncCommands } from './bot/commands';
import type { BotContext } from './bot/context';
import { loadConfig } from './config';
import { startHttp } from './health';
import { createLogger } from './logger';
import { createServices, telegramDownloader } from './services';

const DESCRIPTION =
  '📢 Guruh boost — kanalingizni guruhimizga majburiy obuna qilib ulang.\n\n' +
  'Guruhda yozmoqchi bo‘lgan har bir a’zo avval kanalingizga obuna bo‘ladi. Muddatni tanlang, to‘lov qiling — kanal avtomatik ulanadi va vaqti tugaganda o‘zi uziladi.';
const SHORT_DESCRIPTION = 'Kanalingizni guruhimizga majburiy obuna qilib ulang — soatbay tariflar.';

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  const prisma = new PrismaClient({ datasourceUrl: config.DATABASE_URL });
  await prisma.$connect();

  const bot = new Bot<BotContext>(config.BOT_TOKEN);
  // Short waits only: a group warning that hits the flood limit is skipped, not queued for a minute.
  bot.api.config.use(autoRetry({ maxRetryAttempts: 2, maxDelaySeconds: 5 }));
  await bot.init();
  const me = bot.botInfo;

  const svc = createServices({ prisma, api: bot.api, me, logger, download: telegramDownloader(bot.api, config.BOT_TOKEN) });
  const seeded = await svc.admins.bootstrap(config.OWNER_IDS);
  if (seeded) logger.info({ seeded }, 'owners seeded from OWNER_IDS');
  await svc.prompts.load();
  setupBot(bot, svc);

  void syncCommands(bot.api, await svc.admins.ids());
  // Only fill in what is empty — the owner may write his own description in @BotFather.
  bot.api
    .getMyDescription()
    .then((d) => (d.description ? undefined : bot.api.setMyDescription(DESCRIPTION)))
    .catch(() => undefined);
  bot.api
    .getMyShortDescription()
    .then((d) => (d.short_description ? undefined : bot.api.setMyShortDescription(SHORT_DESCRIPTION)))
    .catch(() => undefined);

  const http = await startHttp({ host: config.HOST, port: config.PORT, prisma, bot: `@${me.username}` });

  await bot.api.deleteWebhook();
  const runner = run(bot, { runner: { fetch: { allowed_updates: [...ALLOWED_UPDATES] } } });
  svc.scheduler.start();
  svc.broadcast.start();
  logger.info({ bot: me.username, port: config.PORT }, 'Guruh boost bot started');

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'shutting down');
    await Promise.allSettled([runner.isRunning() ? runner.stop() : Promise.resolve(), svc.broadcast.stop(), svc.scheduler.stop()]);
    http.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
