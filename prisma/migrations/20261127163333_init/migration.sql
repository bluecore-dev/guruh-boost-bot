-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('OWNER', 'ADMIN');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING', 'QUEUED', 'ACTIVE', 'MERGED', 'DONE', 'STOPPED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BroadcastStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'CANCELLED');

-- CreateTable
CREATE TABLE "users" (
    "id" BIGINT NOT NULL,
    "first_name" TEXT NOT NULL DEFAULT '',
    "last_name" TEXT,
    "username" TEXT,
    "language_code" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "blocked_at" TIMESTAMP(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admins" (
    "user_id" BIGINT NOT NULL,
    "role" "AdminRole" NOT NULL DEFAULT 'ADMIN',
    "name" TEXT NOT NULL DEFAULT '',
    "added_by_id" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admins_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "groups" (
    "id" SERIAL NOT NULL,
    "chat_id" BIGINT NOT NULL,
    "title" TEXT NOT NULL,
    "username" TEXT,
    "invite_link" TEXT,
    "about" TEXT NOT NULL DEFAULT '',
    "banner_file_id" TEXT,
    "photo_src_id" TEXT,
    "photo_unique_id" TEXT,
    "photo_file_id" TEXT,
    "member_count" INTEGER NOT NULL DEFAULT 0,
    "refreshed_at" TIMESTAMP(3),
    "slots" INTEGER NOT NULL DEFAULT 1,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "listed" BOOLEAN NOT NULL DEFAULT true,
    "announce" BOOLEAN NOT NULL DEFAULT true,
    "bot_is_admin" BOOLEAN NOT NULL DEFAULT false,
    "bot_can_delete" BOOLEAN NOT NULL DEFAULT false,
    "left_at" TIMESTAMP(3),
    "added_by_id" BIGINT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tariffs" (
    "id" SERIAL NOT NULL,
    "group_id" INTEGER NOT NULL,
    "hours" INTEGER NOT NULL,
    "price" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tariffs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" SERIAL NOT NULL,
    "user_id" BIGINT NOT NULL,
    "group_id" INTEGER NOT NULL,
    "hours" INTEGER NOT NULL,
    "price" INTEGER NOT NULL,
    "channel_id" BIGINT NOT NULL,
    "channel_title" TEXT NOT NULL,
    "channel_username" TEXT,
    "channel_link" TEXT,
    "status" "OrderStatus" NOT NULL,
    "manual" BOOLEAN NOT NULL DEFAULT false,
    "receipt_file_id" TEXT,
    "receipt_kind" TEXT,
    "notices" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMP(3),
    "decided_by_id" BIGINT,
    "reject_reason" TEXT,
    "starts_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "merged_into_id" INTEGER,
    "extra_hours" INTEGER NOT NULL DEFAULT 0,
    "reminded_at" TIMESTAMP(3),
    "announce_msg_id" INTEGER,
    "warned_at" TIMESTAMP(3),

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_prompts" (
    "order_id" INTEGER NOT NULL,
    "user_id" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "subscribed_at" TIMESTAMP(3),

    CONSTRAINT "order_prompts_pkey" PRIMARY KEY ("order_id","user_id")
);

-- CreateTable
CREATE TABLE "group_daily_stats" (
    "group_id" INTEGER NOT NULL,
    "day" DATE NOT NULL,
    "messages" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "group_daily_stats_pkey" PRIMARY KEY ("group_id","day")
);

-- CreateTable
CREATE TABLE "group_daily_users" (
    "group_id" INTEGER NOT NULL,
    "day" DATE NOT NULL,
    "user_id" BIGINT NOT NULL,

    CONSTRAINT "group_daily_users_pkey" PRIMARY KEY ("group_id","day","user_id")
);

-- CreateTable
CREATE TABLE "settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "user_states" (
    "user_id" BIGINT NOT NULL,
    "step" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_states_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "cleanup_tasks" (
    "id" SERIAL NOT NULL,
    "chat_id" BIGINT NOT NULL,
    "message_id" INTEGER NOT NULL,
    "delete_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cleanup_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "broadcasts" (
    "id" SERIAL NOT NULL,
    "created_by_id" BIGINT NOT NULL,
    "from_chat_id" BIGINT NOT NULL,
    "message_id" INTEGER NOT NULL,
    "status" "BroadcastStatus" NOT NULL DEFAULT 'PENDING',
    "cursor" BIGINT NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 0,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "blocked" INTEGER NOT NULL DEFAULT 0,
    "status_chat_id" BIGINT,
    "status_message_id" INTEGER,
    "locked_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "broadcasts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "users_created_at_idx" ON "users"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "groups_chat_id_key" ON "groups"("chat_id");

-- CreateIndex
CREATE UNIQUE INDEX "tariffs_group_id_hours_key" ON "tariffs"("group_id", "hours");

-- CreateIndex
CREATE INDEX "orders_status_idx" ON "orders"("status");

-- CreateIndex
CREATE INDEX "orders_user_id_created_at_idx" ON "orders"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "orders_group_id_status_idx" ON "orders"("group_id", "status");

-- CreateIndex
CREATE INDEX "cleanup_tasks_delete_at_idx" ON "cleanup_tasks"("delete_at");

-- CreateIndex
CREATE INDEX "broadcasts_status_idx" ON "broadcasts"("status");

-- AddForeignKey
ALTER TABLE "tariffs" ADD CONSTRAINT "tariffs_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_prompts" ADD CONSTRAINT "order_prompts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
