<div align="center">

# Guruh boost

### Paid sponsor channels in a Telegram group, run by a bot

Advertisers rent a **mandatory subscription** slot in your group by the hour.
The bot takes the order, gets the payment approved by an admin, enforces the subscription
and switches it off at the exact minute. Nobody has to watch the clock.

[![Live in production](https://img.shields.io/badge/status-live_in_production-2ea44f)](https://t.me/guruhboostbot)
[![Telegram bot](https://img.shields.io/badge/Telegram-%40guruhboostbot-26A5E4?logo=telegram&logoColor=white)](https://t.me/guruhboostbot)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Tests](https://img.shields.io/badge/tests-75_passing-2ea44f)
[![Built by Bluecoredev](https://img.shields.io/badge/built_by-Bluecoredev-0B5FA5)](https://bluecoredev.uz)

🇺🇿 [O‘zbekcha](README.uz.md)

<img src="docs/screens/showcase.webp" width="250" alt="Advertiser's view: the group showcase with members, daily activity and prices">&nbsp;
<img src="docs/screens/group.webp" width="250" alt="In the group: a member who is not subscribed gets a short reminder with the channel button">&nbsp;
<img src="docs/screens/admin.webp" width="250" alt="Admin's view: a new order with the payment receipt and Approve / Reject buttons">

<sub>The advertiser · the group · the admin. Demo data; texts and buttons are the bot’s real ones.</sub>

</div>

## At a glance

| | |
|---|---|
| **Who it is for** | Owners of large Telegram groups (marketplaces, city chats, communities) who sell advertising to channel owners. |
| **What it replaces** | Manual work: agreeing on times in private messages, checking receipts, adding a channel to a subscription bot, remembering to remove it, keeping a waiting list. |
| **How it earns** | Hourly tariffs set by the owner. The launch prices are 6 h for 25,000 UZS, 12 h for 45,000 UZS and 24 h for 80,000 UZS. One channel at a time or several, as the owner chooses. |
| **Payment** | Card transfer plus a photo of the receipt; an admin approves with one tap. Manual payment was the client's choice; Payme or Click can be added to the same flow. |
| **Control** | Everything is managed inside Telegram: prices, slots, cards, texts, admins, broadcasts and revenue. There is no separate website to log into. |
| **Status** | Live since November 2026 in a client's community. Handed over: the client's team owns the bot. Bluecoredev hosts it with health monitoring and nightly database backups. |

## How it works

```mermaid
flowchart LR
  A["Showcase<br/>members · activity · prices"] --> B["Tariff"]
  B --> C["Channel<br/>one tap"]
  C --> D["Card payment<br/>+ receipt"]
  D --> E{"Admin<br/>✅ / ❌"}
  E -->|approved| F["Live in the group<br/>(or queued)"]
  F --> G["Ends at the exact minute<br/>+ report"]
  G --> H["Next order<br/>from the queue"]
```

1. **Showcase.** The advertiser opens the bot and sees the group: photo, members, real daily activity,
   prices and when the next slot is free.
2. **Channel in one tap.** They pick a tariff and choose their channel with Telegram's own picker. The bot
   becomes an admin there in the same step, which it needs in order to check subscriptions.
3. **Payment.** The bot shows the card number and the amount. The advertiser pays in their banking app
   and sends the receipt.
4. **Approval.** Every admin gets the receipt with ✅ Approve and ❌ Reject. After one tap the channel is
   live in the group. If every slot is taken, the order joins a queue and the advertiser sees the estimated start.
5. **Enforcement and expiry.** A member who is not subscribed has the message removed and gets a short
   reminder with the channel button. At the exact end time the channel is disconnected. The advertiser
   gets a report with the number of members asked to subscribe and how many did. The next queued order
   then starts.

About an hour before the end the advertiser is offered **🔁 Extend**. Paying again for a channel that is
already live extends that placement and does not take a second slot.

## Built for the parts that usually go wrong

- **No double-booking.** Each group has a set number of slots. Approvals beyond that wait in a queue
  and start on their own when a slot frees up.
- **On time.** A scheduler runs every 5 seconds, so placements end on the minute. The queue moves without
  anyone pressing a button.
- **The group never gets locked.** If an advertiser removes the bot from their channel, members are let
  through and both the advertiser and the admins are told. One broken channel cannot stop the conversation.
- **A calm group chat.** Each member gets one reminder at a time. Each group has a rate limit, since Telegram
  allows about 20 messages a minute. Reminders delete themselves after 60 seconds. Group admins and
  subscribers write freely.
- **Invite links stay intact.** The bot never resets the main invite link of a group or channel. It
  creates its own links.
- **Clear roles.** An owner controls cards, prices, groups and admins. An admin handles orders and
  placements. The bot cannot end up without an owner.
- **Real numbers.** The activity on the showcase is counted by the bot itself from the day it joined
  the group. Nothing is estimated or made up.

## Admin panel (inside the bot)

| Section | What it does |
|---|---|
| 📥 New orders | Receipts waiting for a decision |
| 🟢 Live | Channels connected right now: add time, stop early |
| ⏳ Queue | Approved orders waiting for a slot: start now, remove |
| 📜 History | Finished, stopped and rejected orders |
| 🎁 Manual placement | Free, bonus or cash placements, by the hour or with no time limit |
| 👥 Groups | Slots, tariffs, showcase text and banner, announcements |
| 💳 Cards | Payment cards, up to 3 (owner only) |
| 📊 Stats | Revenue for today, 7 days, 30 days and all time; group activity |
| 📣 Broadcast | A message to every bot user, for example a discount |
| ✏️ Texts | Welcome, rules, payment instructions, the group reminder and announcement |
| ⚙️ Settings | How long reminders stay in the group |
| 👮 Admins | Owner (everything) and admin (orders and placements) |

Advertisers can write to the team through **📞 Contact**, and admins reply from the bot. The guide for the
client's team is in Uzbek: [docs/admin-qollanma.md](docs/admin-qollanma.md).

## For your CTO

**Stack:** TypeScript, Node.js 20, grammY (runner and auto-retry), Prisma 6, PostgreSQL, vitest, pino and zod.
The bot is one process using long polling. The only HTTP listener is a local health endpoint.

```
src/
  main.ts                 start-up: bot, services, scheduler, health endpoint
  services/
    groups.ts             guarded groups: registry, title/photo/members, group admins, tariffs
    channels.ts           finding a client's channel, «is the bot an admin there», invite links
    orders.ts             approve → connect | queue | extend, expiry, reminders, estimates
    guard.ts              the enforcement in the group (delete + warning, flood limits)
    membership.ts         getChatMember with a short cache
    prompts.ts            results for the client: members asked / subscribed
    activity.ts           real daily activity of the group for the showcase
    scheduler.ts          5-second clock: expire, start the queue, remind, delete old warnings
  bot/
    user/                 showcase, ordering wizard, «my orders», contact
    group/                group messages and «✅ Obuna bo‘ldim»
    admin/                admin panel sections
prisma/                   schema and migrations
test/                     bot conversations against a fake Telegram API
deploy/                   push.sh (rsync) + deploy.sh (npm ci → migrate → build → pm2 → health)
```

### Rules worth knowing

- **Slots.** Up to `groups.slots` channels can be connected at once (the default is 1). A paid order
  approved while the group is full becomes `QUEUED` and starts by itself. A repeat payment for a connected
  channel becomes `MERGED` into the live placement.
- **The bot must be an admin** in the group, with «Delete messages», and in every connected channel, because
  Telegram only reveals subscribers to channel admins. Channels are picked with the `request_chat` button,
  which makes the bot an admin in the same step.
- **Fail-open.** A channel that cannot be checked lets members through. The client and admins are told at
  most every 2 hours.
- **Never `exportChatInviteLink`.** It revokes the chat's primary link. The bot only creates extra links with
  `createChatInviteLink`, and a test checks this.
- **Group warnings** go out one per member at a time, as a burst of 6 and then one every 5 s per group. They
  are deleted after `warn_ttl` seconds. The deletions are stored in `cleanup_tasks`, so they survive restarts.
- **Concurrency.** Updates are sequentialized per private chat and per group member. Every operation that
  changes slots takes a per-group mutex. Wizard state lives in the database.
- **Time zone** is forced to `Asia/Tashkent`, because the server is in Europe.
- **Roles.** `OWNER` can do everything; `ADMIN` handles orders, placements, broadcasts and stats.
  `OWNER_IDS` seeds owners only while the bot has none. After that, admins are managed inside the bot.

### Tests

`npm test` runs 75 tests in 4 suites. They drive whole conversations through grammY against a fake Telegram
API and a real PostgreSQL test database. The coverage includes:

- ordering, payment and approval
- queue, merge and extension
- expiry and reports
- enforcement in the group and flood limits
- the admin panel

The runner refuses any database whose name does not end in `_test`.

### Run locally

```bash
cp .env.example .env            # BOT_TOKEN stays empty unless you use your own test bot
npm ci
npx prisma migrate dev
npm test                        # fake Telegram API, no network
npm run dev                     # needs a test bot token from @BotFather in .env
```

A bot token can be polled by **one process only**. Never run the production token on a laptop while the
server runs it, or both get `409 Conflict`.

### Deploy

```bash
DEPLOY_HOST=root@<server> DEPLOY_DIR=/var/www/guruh-boost-bot bash deploy/push.sh
```

`push.sh` rsyncs the tree, never touching `.env`, `node_modules` or `backups/`, and runs `deploy/deploy.sh` on
the server: `npm ci → prisma migrate deploy → build → pm2 reload → GET /api/health`.

## About Bluecoredev

**Bluecoredev** is an IT agency from Tashkent, Uzbekistan. We design, build and run production software for
businesses: Telegram bots and Mini Apps, online stores, websites, CRM and POS systems.

- 🌐 [bluecoredev.uz](https://bluecoredev.uz) — services and prices
- 🗂 [portfolio.bluecoredev.uz](https://portfolio.bluecoredev.uz/en/) — more of our projects
- 🤖 [@bluecoredev_bot](https://t.me/bluecoredev_bot) — order in Telegram

**Want a bot like this for your group?** [Start a project →](https://bluecoredev.uz/?tab=start&lang=en&type=telegram-bots&ref=guruh-boost)

<sub>The source code is published for review as part of our portfolio.</sub>
