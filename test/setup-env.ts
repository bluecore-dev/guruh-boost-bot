process.env.TZ = 'Asia/Tashkent';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgresql://guruhboost:guruhboost_dev@localhost:5432/guruhboost_test?schema=public&connection_limit=5';
if (!/_test\b/.test(new URL(process.env.DATABASE_URL).pathname)) throw new Error('Tests must use a *_test database');
