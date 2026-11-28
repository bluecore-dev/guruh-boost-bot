import { InlineKeyboard, Keyboard } from 'grammy';
import type { ChatAdministratorRights } from 'grammy/types';
import { REQUEST } from '../services/channels';

export { REQUEST };

export const BTN = {
  order: '➕ Kanal ulash',
  myOrders: '📦 Buyurtmalarim',
  about: '👥 Guruh haqida',
  groups: '👥 Guruhlar',
  contact: '📞 Bog‘lanish',
  admin: '🛠 Admin panel',
  cancel: '❌ Bekor qilish',
} as const;

/** Text of the reply-keyboard buttons; pressing one always leaves a wizard. */
export const MENU_LABELS = new Set<string>(Object.values(BTN));

export function mainKeyboard(isAdmin: boolean, manyGroups = false): Keyboard {
  const kb = new Keyboard()
    .text(BTN.order)
    .text(BTN.myOrders)
    .row()
    .text(manyGroups ? BTN.groups : BTN.about)
    .text(BTN.contact);
  if (isAdmin) kb.row().text(BTN.admin);
  return kb.resized().persistent();
}

export function rights(r: Partial<ChatAdministratorRights>): ChatAdministratorRights {
  return {
    is_anonymous: false,
    can_manage_chat: true,
    can_delete_messages: false,
    can_manage_video_chats: false,
    can_restrict_members: false,
    can_promote_members: false,
    can_change_info: false,
    can_invite_users: false,
    can_post_stories: false,
    can_edit_stories: false,
    can_delete_stories: false,
    can_send_welcome_messages: false,
    ...r,
  };
}

/**
 * «📢 Kanalni tanlash»: the person picks one of his channels and Telegram adds the bot there as an
 * admin in the same step (the bot only needs to see subscribers and make an invite link).
 */
export function pickChannelKeyboard(requestId: number = REQUEST.channel): Keyboard {
  return new Keyboard()
    .requestChat('📢 Kanalni tanlash', requestId, {
      chat_is_channel: true,
      user_administrator_rights: rights({ can_invite_users: true, can_promote_members: true }),
      bot_administrator_rights: rights({ can_invite_users: true }),
      request_title: true,
      request_username: true,
    })
    .row()
    .text(BTN.cancel)
    .resized()
    .oneTime();
}

/** Admin adds a group: Telegram makes the bot an admin there with the right to delete messages. */
export function pickGroupKeyboard(): Keyboard {
  return new Keyboard()
    .requestChat('👥 Guruhni tanlash', REQUEST.group, {
      chat_is_channel: false,
      user_administrator_rights: rights({ can_delete_messages: true, can_invite_users: true, can_promote_members: true }),
      bot_administrator_rights: rights({ can_delete_messages: true, can_invite_users: true }),
      request_title: true,
      request_username: true,
    })
    .row()
    .text(BTN.cancel)
    .resized()
    .oneTime();
}

export function pickUserKeyboard(): Keyboard {
  return new Keyboard()
    .requestUsers('👤 Foydalanuvchini tanlash', REQUEST.user, { user_is_bot: false, max_quantity: 1, request_name: true, request_username: true })
    .row()
    .text(BTN.cancel)
    .resized()
    .oneTime();
}

export const cancelInline = (data = 'x:cancel') => new InlineKeyboard().text(BTN.cancel, data);
