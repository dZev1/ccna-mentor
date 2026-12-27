import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url: process.env.CCNA_DB_URL ?? 'file:../../data/ccna.sqlite',
  },
  strict: true,
  verbose: true,
})
