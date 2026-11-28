# Guruh boost — admin qo‘llanmasi

Bot: **@guruhboostbot**. Admin panel bot ichida: **/admin** yoki pastdagi **🛠 Admin panel** tugmasi.

## 1. Birinchi sozlash (bir marta)

1. **Guruhni ulash.** /admin → 👥 Guruhlar → ➕ Guruh qo‘shish → «👥 Guruhni tanlash» tugmasi →
   guruhingizni tanlang. Telegram botni guruhga **admin** qilib qo‘shadi («Xabarlarni o‘chirish» huquqi bilan).
   *Yoki:* botni guruhga o‘zingiz qo‘shib, admin qiling va «Xabarlarni o‘chirish» huquqini yoqing.
2. **Karta.** /admin → 💳 Kartalar → ➕ Karta qo‘shish → karta raqami → karta egasining ismi.
   Mijozlar to‘lovni shu kartaga qiladi (3 tagacha karta).
3. **Narxlar.** 👥 Guruhlar → guruh → 💰 Tariflar. Standart: 6 soat — 25 000, 12 soat — 45 000,
   24 soat — 80 000 so‘m. Qo‘shish, narxini o‘zgartirish, o‘chirish mumkin.
4. **Joylar soni.** Guruh kartasida 🪑 Joylar ➖/➕ — bir vaqtda nechta kanal ulanadi (standart 1).
5. **Vitrina.** 📝 Tavsif (guruh haqida 1–2 gap) va 🖼 Rasm (banner; yuklanmasa guruh rasmi chiqadi).
   «👀 Vitrina» tugmasi — mijoz qanday ko‘rishini ko‘rsatadi.

## 2. Mijoz qanday buyurtma beradi

1. Botga kiradi → guruh vitrinasi: rasm, nomi, a’zolar soni, kunlik faollik, narxlar, bo‘sh joy.
2. **➕ Guruhga kanal ulash** → muddatni tanlaydi.
3. **📢 Kanalni tanlash** tugmasi bilan kanalini tanlaydi — Telegram botni o‘sha kanalga admin qiladi
   (bot obunachilarni tekshirishi uchun shart; kanalga hech narsa yozmaydi).
4. Bot karta raqamini va summani ko‘rsatadi → mijoz to‘laydi va **chek rasmini** yuboradi.
5. Barcha adminlarga xabar keladi: «🆕 Yangi buyurtma!» + chek + **✅ Tasdiqlash / ❌ Rad etish**.

## 3. Buyurtmani tasdiqlash

- **✅ Tasdiqlash** — kanal darhol guruhga ulanadi (joy bo‘sh bo‘lsa) yoki **navbatga** tushadi.
  Mijozga xabar boradi, guruhga «yangi homiy kanal» e’loni chiqadi (o‘chirib qo‘yish mumkin).
- **❌ Rad etish** — sabab tanlanadi (to‘lov kelmadi / chek noto‘g‘ri / kanal mos emas / o‘z sababingiz),
  mijozga yuboriladi.
- Bir admin bosgach, boshqa adminlardagi xabar ham «✅ Tasdiqladi: …» ga o‘zgaradi.

## 4. Guruhda nima bo‘ladi

- Ulangan kanalga **obuna bo‘lmagan** a’zo yozsa — xabari o‘chadi, «⚠️ avval kanalga obuna bo‘ling»
  ogohlantirishi chiqadi (kanal tugmasi + «✅ Obuna bo‘ldim»). Ogohlantirish 1 daqiqada o‘zi o‘chadi
  (⚙️ Sozlamalarda o‘zgartiriladi).
- Guruh adminlari, bot adminlari va obuna bo‘lganlar erkin yozadi.
- Vaqt tugaganda kanal **avtomatik uziladi**, mijozga natija boradi («N kishiga so‘raldi, M kishi obuna bo‘ldi»),
  navbatdagi buyurtma o‘zi ulanadi. Tugashidan ~1 soat oldin mijozga «🔁 Uzaytirish» eslatmasi boradi.

## 5. Admin panel bo‘limlari

| Bo‘lim | Nima qiladi |
|---|---|
| 📥 Yangi buyurtmalar | Tekshiruvdagi cheklar |
| 🟢 Ulanganlar | Hozir ulangan kanallar: ➕ vaqt qo‘shish, ⏹ uzish |
| ⏳ Navbat | Kutayotganlar: ▶️ hozir ulash, 🗑 navbatdan olish |
| 📜 Tarix | Yakunlangan, rad etilgan buyurtmalar |
| 🎁 Qo‘lda ulash | To‘lovsiz ulash (o‘z kanalingiz, bonus, naqd to‘lov) — soat yoki ♾ muddatsiz |
| 👥 Guruhlar | Joylar soni, tariflar, vitrina, e’lon, tavsif, rasm |
| 💳 Kartalar | To‘lov kartalari (faqat bosh admin) |
| 📊 Statistika | Tushum (bugun/7/30 kun/jami), guruh faolligi |
| 📣 Xabar yuborish | Barcha bot foydalanuvchilariga xabar (masalan, chegirma) |
| ✏️ Matnlar | Salomlashish, qoidalar, to‘lov ko‘rsatmasi, guruhdagi ogohlantirish va e’lon |
| ⚙️ Sozlamalar | Ogohlantirish qancha turishi |
| 👮 Adminlar | 👑 bosh admin — hammasi; 👤 admin — buyurtmalar va ulanishlar |

Mijozlar «📞 Bog‘lanish» orqali yozsa, xabar adminlarga keladi — «↩️ Javob berish» bilan javob qaytariladi.

## 6. Muhim

- Bot guruhda **admin** va **«Xabarlarni o‘chirish»** huquqiga ega bo‘lishi shart — aks holda panel
  bosh sahifasida ⚠️ ogohlantirish chiqadi.
- Mijoz botni kanalidan chiqarib yuborsa, obuna tekshirilmaydi: a’zolar o‘tkaziladi, mijozga va adminlarga
  ogohlantirish boradi.
- Pul qaytarish (rad etish, navbatdan olish, erta uzish) bot orqali emas — o‘zingiz hal qilasiz.
