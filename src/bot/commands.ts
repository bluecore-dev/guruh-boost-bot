import type { Api } from 'grammy';

export const USER_COMMANDS = [
  { command: 'start', description: 'Bosh sahifa — guruh va narxlar' },
  { command: 'orders', description: 'Buyurtmalarim' },
];
export const ADMIN_COMMANDS = [...USER_COMMANDS, { command: 'admin', description: 'Admin panel' }, { command: 'cancel', description: 'Amalni bekor qilish' }];

export async function setAdminCommands(api: Api, userId: number): Promise<void> {
  await api.setMyCommands(ADMIN_COMMANDS, { scope: { type: 'chat', chat_id: userId } }).catch(() => undefined);
}

/** Default menu for everyone, the admin menu for each admin; nothing in groups. Best-effort. */
export async function syncCommands(api: Api, adminIds: number[]): Promise<void> {
  await api.setMyCommands(USER_COMMANDS, { scope: { type: 'all_private_chats' } }).catch(() => undefined);
  await api.deleteMyCommands({ scope: { type: 'all_group_chats' } }).catch(() => undefined);
  for (const id of adminIds) await setAdminCommands(api, id);
}
