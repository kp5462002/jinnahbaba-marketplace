import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

// Short idle timeout so dead connections are discarded quickly
// before Render's free Postgres drops them.
const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 5000,
  connectionTimeoutMillis: 10000,
});

const basePrisma = new PrismaClient({ adapter });

// Safety-net retry for P1017 or wrapped connection-closed errors
function isConnectionClosed(error) {
  return (
    error?.code === 'P1017' ||
    error?.message?.includes('Server has closed the connection')
  );
}

async function withRetry(queryFn, retries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await queryFn();
    } catch (error) {
      lastError = error;
      if (isConnectionClosed(error) && attempt < retries) {
        console.warn(`[Prisma] connection closed — retry ${attempt + 1}/${retries}`);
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