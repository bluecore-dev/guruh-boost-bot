import { Composer } from 'grammy';
import type { BotContext } from '../context';
import { BTN } from '../keyboards';
import { adminSteps_, registerAdmins } from './admins';
import { broadcastSteps, registerBroadcast } from './broadcast';
import { cardSteps, registerCards } from './cards';
import { groupSteps, registerGroups } from './groups';
import { manualSteps, registerManual } from './manual';
import { orderSteps, registerOrders } from './orders';
import { registerStats } from './stats';
import { registerTexts, textSteps } from './texts';
import { showHome, type Steps } from './ui';

/** Wizard steps of admins; all start with «a.» (the dispatcher in bot/index.ts relies on it). */
export const adminSteps: Steps = { ...orderSteps, ...groupSteps, ...manualSteps, ...cardSteps, ...textSteps, ...broadcastSteps, ...adminSteps_ };

async function openPanel(ctx: BotContext): Promise<void> {
  await ctx.svc.state.clear(ctx.from!.id);
  await showHome(ctx, true);
}

/** Everything an admin can do. Regular users never reach these handlers. */
export function adminComposer(): Composer<BotContext> {
  const root = new Composer<BotContext>();
  const c = root.filter((ctx) => ctx.role != null);

  c.command('admin', openPanel);
  c.hears(BTN.admin, openPanel);
  c.callbackQuery('a:home', (ctx) => showHome(ctx));
  c.callbackQuery('a:noop', () => undefined);

  registerOrders(c);
  registerGroups(c);
  registerManual(c);
  registerCards(c);
  registerStats(c);
  registerBroadcast(c);
  registerTexts(c);
  registerAdmins(c);

  return root;
}
