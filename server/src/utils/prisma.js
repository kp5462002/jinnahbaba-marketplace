import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

// Explicit pg.Pool with TCP keepalive to prevent Render's free Postgres
// from silently dropping idle connections.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 5000,          // close idle clients quickly
  connectionTimeoutMillis: 10000,
  keepAlive: true,                  // send TCP keepalive probes
  keepAliveInitialDelayMillis: 10000, // start probes after 10s idle
});

// Handle idle pool errors so the process doesn't crash
pool.on('error', (err) => {
  console.warn('[pg pool] idle client error:', err.message);
});

const adapter = new PrismaPg(pool);

const basePrisma = new PrismaClient({ adapter });

// Retry on any "connection dropped" error
function isConnectionDropped(error) {
  if (!error) return false;
  const msg = error.message || '';
  return (
    error.code === 'P1017' ||
    msg.includes('Server has closed the connection') ||
    msg.includes('Connection terminated unexpectedly') ||
    msg.includes('ECONNRESET') ||
    msg.includes('EPIPE')
  );
}

async function withRetry(queryFn, retries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await queryFn();
    } catch (error) {
      lastError = error;
      if (isConnectionDropped(error) && attempt < retries) {
        console.warn(`[Prisma] connection dropped — retry ${attempt + 1}/${retries}`);
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

const prisma = basePrisma.$extends({
  query: {
    $allModels: {
      async $allOperations({ args, query }) {
        return withRetry(() => query(args));
      },
    },
  },
});

export default prisma;