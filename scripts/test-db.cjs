// Applies migrations to the TEST database only (never the dev or production one).
const { execSync } = require('node:child_process');
const url = process.env.TEST_DATABASE_URL || 'postgresql://guruhboost:guruhboost_dev@localhost:5432/guruhboost_test?schema=public';
if (!/_test\b/.test(new URL(url).pathname)) {
  console.error('Refusing: test database name must end with _test');
  process.exit(1);
}
execSync('npx prisma migrate deploy', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } });
