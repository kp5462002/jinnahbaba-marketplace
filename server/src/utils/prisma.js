import { PrismaClient } from '@prisma/client';

const basePrisma = new PrismaClient({
  log: ['error', 'warn'],
});

async function withRetry(queryFn, retries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await queryFn();
    } catch (error) {
      lastError = error;
      if (error?.code === 'P1017' && attempt < retries) {
        console.warn(`[Prisma] P1017 — retry ${attempt + 1}/${retries} in 500ms...`);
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