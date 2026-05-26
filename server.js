// Production entrypoint for Railway / any Node host.
// The CLI dashboard command still works for local dev (`cashclaw dashboard`).
import { createDashboardServer } from './src/dashboard/server.js';

const PORT = Number(process.env.PORT) || 3847;
const HOST = process.env.HOST || '0.0.0.0';

const app = createDashboardServer();

const server = app.listen(PORT, HOST, () => {
  console.log(`[cashclaw] dashboard listening on http://${HOST}:${PORT}`);
  console.log(`[cashclaw] env: ${process.env.NODE_ENV || 'development'}`);
  if (process.env.RAILWAY_PUBLIC_DOMAIN) {
    console.log(`[cashclaw] public: https://${process.env.RAILWAY_PUBLIC_DOMAIN}`);
  }
});

function shutdown(signal) {
  console.log(`[cashclaw] ${signal} received, closing server…`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => {
  console.error('[cashclaw] unhandledRejection:', err);
});
