/**
 * Every client-facing text the admin can change (/admin → ✏️ Matnlar). Stored as Telegram HTML.
 */
export const TEXTS = {
  welcome_text: {
    label: '👋 Salomlashish (/start)',
    placeholders: '{name}',
    value:
      '👋 Assalomu alaykum, <b>{name}</b>!\n\n' +
      '📢 Kanalingizni guruhimizga <b>majburiy obuna</b> qilib ulang: guruhda yozmoqchi bo‘lgan har bir a’zo ' +
      'avval kanalingizga obuna bo‘ladi.\n\n' +
      '👇 Guruh, narxlar va bo‘sh vaqt — pastda.',
  },
  rules_text: {
    label: '📋 Qoidalar (tarif tanlashda)',
    placeholders: '—',
    value:
      '📋 <b>Qoidalar:</b> 18+, qimor, firibgarlik va boshqa taqiqlangan mavzudagi kanallar qabul qilinmaydi. ' +
      'Bunday buyurtmalar rad etiladi.',
  },
  payment_text: {
    label: '💳 To‘lov ko‘rsatmasi',
    placeholders: '{amount}',
    value:
      '1️⃣ <b>{amount}</b> ni yuqoridagi kartaga o‘tkazing (Click, Payme, Uzum yoki bank ilovasi orqali).\n' +
      '2️⃣ To‘lov chekining <b>rasmini (skrinshot)</b> shu yerga yuboring.\n\n' +
      '✅ Admin tekshirib tasdiqlashi bilan kanalingiz guruhga avtomatik ulanadi.',
  },
  receipt_ok_text: {
    label: '🧾 Chek qabul qilindi',
    placeholders: '{order}',
    value:
      '✅ Chek qabul qilindi — buyurtma <b>#{order}</b>.\n\n' +
      '⏳ Admin to‘lovni tekshirib tasdiqlaydi. Tasdiqlangach kanalingiz guruhga avtomatik ulanadi va sizga xabar beramiz.',
  },
  warn_text: {
    label: '⚠️ Guruhdagi ogohlantirish',
    placeholders: '{name}',
    value: '⚠️ {name}, guruhda yozish uchun avval quyidagi kanalga obuna bo‘ling 👇',
  },
  announce_text: {
    label: '📢 Guruhdagi e’lon (kanal ulanganda)',
    placeholders: '{channel}',
    value: '📢 Guruhimizga yangi homiy kanal ulandi: <b>{channel}</b>\n\n👉 Guruhda yozish uchun kanalga obuna bo‘ling.',
  },
  contact_text: {
    label: '📞 Bog‘lanish',
    placeholders: '—',
    value: '📞 Savol yoki taklifingizni shu yerga yozib yuboring — admin tez orada javob beradi.',
  },
} as const;

export type TextKey = keyof typeof TEXTS;
export const TEXT_KEYS = Object.keys(TEXTS) as TextKey[];

export function isTextKey(k: string): k is TextKey {
  return k in TEXTS;
}

/** Replaces {placeholders}; values must already be HTML-safe. */
export function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
