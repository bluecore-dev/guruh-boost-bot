/**
 * PM2 process file for the VPS. ONE instance (polling): a bot token can be polled by a single process
 * only — two pollers → 409 Conflict for both.
 */
module.exports = {
  apps: [
    {
      name: process.env.PM2_APP_NAME || 'guruh-boost-bot',
      cwd: __dirname,
      script: 'dist/main.js',
      instances: 1,
      exec_mode: 'fork',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '400M',
      kill_timeout: 15000,
      time: true,
    },
  ],
};
