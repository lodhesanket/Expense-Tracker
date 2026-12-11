import { neon } from '@neondatabase/serverless';

// Reuse the Neon HTTP client across warm Vercel function invocations.
let sqlClient;

export function getSql() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not configured.');
  }
  if (!sqlClient) {
    sqlClient = neon(connectionString);
  }
  return sqlClient;
}
