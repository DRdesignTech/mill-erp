require('dotenv').config({ path: ['.env.local', '.env'] });
const { defineConfig } = require('prisma/config');

module.exports = defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node prisma/seed.js',
  },
  datasource: {
    // Prisma CLI migrations use the direct unpooled connection when configured (e.g. Neon)
    url: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL,
  },
});
