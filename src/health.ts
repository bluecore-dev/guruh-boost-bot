import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import type { PrismaClient } from '@prisma/client';

export type Route = (req: IncomingMessage, res: ServerResponse) => Promise<boolean>;

/** GET /api/health for the server watchdog; optional extra routes (the webhook). */
export function startHttp(opts: { host: string; port: number; prisma: PrismaClient; bot: string; extra?: Route }): Promise<Server> {
  const started = Date.now();
  const server = createServer(async (req, res) => {
    try {
      if (opts.extra && (await opts.extra(req, res))) return;
      if (req.method === 'GET' && req.url === '/api/health') {
        let db = 'ok';
        try {
          await Promise.race([opts.prisma.$queryRaw`SELECT 1`, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000))]);
        } catch {
          db = 'down';
        }
        res.writeHead(db === 'ok' ? 200 : 503, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ status: db === 'ok' ? 'ok' : 'degraded', db, bot: opts.bot, uptime: Math.round((Date.now() - started) / 1000) }));
        return;
      }
      res.writeHead(404).end();
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  return new Promise((resolve) => server.listen(opts.port, opts.host, () => resolve(server)));
}
