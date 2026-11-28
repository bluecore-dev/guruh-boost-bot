import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

const idList = z
  .string()
  .default('')
  .transform((s, ctx) => {
    const ids = s
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (ids.some((n) => !Number.isSafeInteger(n) || n <= 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must be comma-separated Telegram ids' });
    }
    return ids;
  });

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  BOT_TOKEN: z.string().regex(/^\d+:[\w-]{30,}$/, 'looks like a @BotFather token'),
  DATABASE_URL: z.string().min(1),
  OWNER_IDS: idList,
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().positive().default(3150),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  loadDotenv({ quiet: true });
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${issues}`);
  }
  return parsed.data;
}
