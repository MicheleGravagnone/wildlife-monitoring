import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

// npm runs workspace scripts from apps/api; the shared .env lives at the repo root
config({ path: ['.env', '../../.env'], quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env['DATABASE_URL'],
  },
});
