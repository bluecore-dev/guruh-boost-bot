<div align="center">

# Guruh boost

### Telegram guruhda homiy kanal sotish — bot orqali, avtomatik

Reklama beruvchi guruhingizda kanalini soatbay **majburiy obuna** qilib ijaraga oladi.
Bot buyurtmani qabul qiladi, to‘lovni admin tasdig‘idan o‘tkazadi, obunani nazorat qiladi
va vaqti tugagan daqiqada kanalni o‘zi uzadi. Soatga qarab o‘tirish shart emas.

[![Ishlamoqda](https://img.shields.io/badge/holat-ishlamoqda-2ea44f)](https://t.me/guruhboostbot)
[![Telegram bot](https://img.shields.io/badge/Telegram-%40guruhboostbot-26A5E4?logo=telegram&logoColor=white)](https://t.me/guruhboostbot)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Testlar](https://img.shields.io/badge/testlar-75_ta-2ea44f)
[![Bluecoredev](https://img.shields.io/badge/ishlab_chiqqan-Bluecoredev-0B5FA5)](https://bluecoredev.uz)

🇬🇧 [English](README.md)

<img src="docs/screens/showcase.webp" width="250" alt="Reklama beruvchi ko‘radigan vitrina: a’zolar, kunlik faollik va narxlar">&nbsp;
<img src="docs/screens/group.webp" width="250" alt="Guruhda: obuna bo‘lmagan a’zoga kanal tugmasi bilan qisqa eslatma">&nbsp;
<img src="docs/screens/admin.webp" width="250" alt="Admin ko‘radigan ekran: chek bilan yangi buyurtma, Tasdiqlash va Rad etish tugmalari">

<sub>Reklama beruvchi · guruh · admin. Ma’lumotlar namuna uchun; matn va tugmalar botning o‘ziniki.</sub>

</div>

## Qisqacha (rahbarlar uchun)

| | |
|---|---|
| **Kim uchun** | Kanal egalariga reklama sotadigan katta Telegram guruh egalari: savdo, shahar va hamjamiyat guruhlari. |
| **Nimani almashtiradi** | Qo‘l mehnatini: vaqtni lichkada kelishish, chekni tekshirish, kanalni obuna botiga qo‘shish, vaqti tugaganda olib tashlashni eslab yurish, navbat yuritish. |
| **Qanday daromad keltiradi** | Soatbay tariflar, narxni egasi o‘zi belgilaydi. Ishga tushirilgandagi narxlar: 6 soat — 25 000 so‘m, 12 soat — 45 000 so‘m, 24 soat — 80 000 so‘m. Bir vaqtda bitta yoki bir nechta kanal — egasining tanlovi. |
| **To‘lov** | Kartaga o‘tkazma va chek rasmi; admin bitta tugma bilan tasdiqlaydi. Qo‘lda to‘lovni mijoz o‘zi tanlagan; Payme yoki Click shu oqimga qo‘shilishi mumkin. |
| **Boshqaruv** | Hammasi Telegram ichida: narxlar, joylar soni, kartalar, matnlar, adminlar, xabar yuborish va tushum. Alohida saytga kirish shart emas. |
| **Holat** | 2026-yil noyabrdan mijoz hamjamiyatida ishlamoqda. Topshirilgan: bot mijoz jamoasiniki. Bluecoredev uni o‘z serverida ishlatadi — sog‘liq nazorati va har kecha bazaning zaxira nusxasi bilan. |

## Qanday ishlaydi

1. **Vitrina.** Reklama beruvchi botni ochadi va guruhni ko‘radi: rasmi, a’zolar soni, haqiqiy kunlik
   faollik, narxlar va keyingi bo‘sh vaqt.
2. **Kanal bitta tugma bilan.** Muddatni tanlaydi va kanalini Telegram’ning o‘z oynasidan tanlaydi.
   Bot shu qadamning o‘zida kanalga admin bo‘ladi: obunani tekshirish uchun bu shart.
3. **To‘lov.** Bot karta raqami va summani ko‘rsatadi. Reklama beruvchi bank ilovasida to‘laydi va chekni yuboradi.
4. **Tasdiqlash.** Har bir adminga chek ✅ Tasdiqlash va ❌ Rad etish tugmalari bilan keladi. Bitta bosish bilan
   kanal guruhga ulanadi. Hamma joy band bo‘lsa, buyurtma navbatga tushadi va reklama beruvchi taxminiy
   boshlanish vaqtini ko‘radi.
5. **Nazorat va tugash.** Obuna bo‘lmagan a’zoning xabari o‘chadi va unga kanal tugmasi bilan qisqa eslatma
   chiqadi. Vaqt tugagan daqiqada kanal uziladi. Reklama beruvchiga hisobot boradi: nechta a’zodan obuna
   so‘raldi va nechtasi obuna bo‘ldi. Keyin navbatdagi buyurtma o‘zi ulanadi.

Tugashiga taxminan bir soat qolganda reklama beruvchiga **🔁 Uzaytirish** taklif qilinadi. Ulangan kanal uchun
qayta to‘lov shu ulanishni uzaytiradi, ikkinchi joyni egallamaydi.

## Odatda nima buziladi — bu yerda qanday hal qilingan

- **Bitta joy ikki kishiga sotilmaydi.** Har bir guruhda joylar soni belgilangan. Ortiqcha tasdiqlangan buyurtmalar
  navbatda kutadi va joy bo‘shashi bilan o‘zi ulanadi.
- **Vaqt aniq.** Rejalashtiruvchi har 5 soniyada ishlaydi, shuning uchun ulanishlar aynan o‘z daqiqasida tugaydi.
  Navbat tugma bosilmasa ham siljiydi.
- **Guruh qulflanib qolmaydi.** Reklama beruvchi botni kanalidan chiqarib yuborsa, a’zolar yozaveradi, reklama
  beruvchiga ham, adminlarga ham xabar boradi. Bitta buzilgan kanal suhbatni to‘xtata olmaydi.
- **Guruhda tartib.** Har bir a’zoga bir vaqtda bitta eslatma chiqadi. Har bir guruh uchun tezlik chegarasi bor:
  Telegram daqiqasiga taxminan 20 ta xabarga ruxsat beradi. Eslatmalar 60 soniyada o‘zi o‘chadi. Guruh adminlari
  va obunachilar erkin yozadi.
- **Havolalar buzilmaydi.** Bot guruh yoki kanalning asosiy taklif havolasini hech qachon almashtirmaydi,
  o‘zining alohida havolalarini yaratadi.
- **Aniq rollar.** Bosh admin kartalar, narxlar, guruhlar va adminlarni boshqaradi. Admin buyurtma va
  ulanishlar bilan ishlaydi. Bot bosh adminsiz qolib ketmaydi.
- **Haqiqiy raqamlar.** Vitrinadagi faollikni bot guruhga qo‘shilgan kunidan o‘zi sanaydi. Taxminiy yoki
  to‘qima raqam yo‘q.

## Admin panel (bot ichida)

| Bo‘lim | Nima qiladi |
|---|---|
| 📥 Yangi buyurtmalar | Qaror kutayotgan cheklar |
| 🟢 Ulanganlar | Hozir ulangan kanallar: vaqt qo‘shish, erta uzish |
| ⏳ Navbat | Joy kutayotgan tasdiqlangan buyurtmalar: hozir ulash, navbatdan olish |
| 📜 Tarix | Yakunlangan, to‘xtatilgan va rad etilgan buyurtmalar |
| 🎁 Qo‘lda ulash | To‘lovsiz, bonus yoki naqd ulash — soatbay yoki muddatsiz |
| 👥 Guruhlar | Joylar soni, tariflar, vitrina matni va banneri, e’lonlar |
| 💳 Kartalar | To‘lov kartalari, 3 tagacha (faqat bosh admin) |
| 📊 Statistika | Tushum: bugun, 7 kun, 30 kun va jami; guruh faolligi |
| 📣 Xabar yuborish | Barcha bot foydalanuvchilariga xabar, masalan chegirma haqida |
| ✏️ Matnlar | Salomlashish, qoidalar, to‘lov ko‘rsatmasi, guruhdagi eslatma va e’lon |
| ⚙️ Sozlamalar | Eslatma guruhda qancha turishi |
| 👮 Adminlar | Bosh admin (hammasi) va admin (buyurtma va ulanishlar) |

Reklama beruvchilar **📞 Bog‘lanish** orqali yozadi, adminlar botdan javob qaytaradi. Mijoz jamoasi uchun to‘liq
qo‘llanma: [docs/admin-qollanma.md](docs/admin-qollanma.md).

## Texnik qism

Arxitektura, muhim qarorlar, testlar va serverga chiqarish — [README.md](README.md#for-your-cto) da, ingliz tilida.
Qisqasi: TypeScript, grammY, Prisma va PostgreSQL. Bitta jarayon ishlaydi. 75 ta avtomatik test butun suhbatlarni
soxta Telegram API va haqiqiy test bazasida tekshiradi.

## Bluecoredev haqida

**Bluecoredev** — Toshkentdagi IT agentlik. Bizneslar uchun Telegram bot va Mini App, internet-do‘kon, veb-sayt,
CRM va POS tizimlarini loyihalaymiz, quramiz va ishlatib beramiz.

- 🌐 [bluecoredev.uz](https://bluecoredev.uz) — xizmatlar va narxlar
- 🗂 [portfolio.bluecoredev.uz](https://portfolio.bluecoredev.uz) — boshqa loyihalarimiz
- 🤖 [@bluecoredev_bot](https://t.me/bluecoredev_bot) — Telegram’da buyurtma berish

**Guruhingiz uchun shunday bot kerakmi?** [Loyihani boshlash →](https://bluecoredev.uz/?tab=start&type=telegram-bots&ref=guruh-boost)

<sub>Manba kodi portfoliomizning bir qismi sifatida ko‘rib chiqish uchun ochiq joylangan.</sub>
