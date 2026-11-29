import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const globalForPrisma = globalThis as unknown as {
  prismaPool: Pool | undefined;
  prisma: PrismaClient | undefined;
};

function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL environment variable is missing. Configure PostgreSQL before accessing the database."
    );
  }

  const isLocalPrismaDev = connectionString.includes("localhost:51214");
  const pool =
    globalForPrisma.prismaPool ??
    new Pool({
      connectionString,
      max: isLocalPrismaDev ? 1 : 10,
      idleTimeoutMillis: isLocalPrismaDev ? 15000 : 10000,
      connectionTimeoutMillis: 10000,
    });
  pool.on("error", () => {
    // Prevent unhandled idle socket termination errors on local dev Postgres
  });

  if (process.env.NODE_ENV !== "production") {
    globalForPrisma.prismaPool = pool;
  }

  const adapter = new PrismaPg(pool);
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

export function getPrismaClient(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = createPrismaClient();
  }
  return globalForPrisma.prisma;
}

export async function closePrismaForTests(): Promise<void> {
  if (globalForPrisma.prisma) {
    await globalForPrisma.prisma.$disconnect().catch(() => {});
    globalForPrisma.prisma = undefined;
  }
  if (globalForPrisma.prismaPool) {
    await globalForPrisma.prismaPool.end().catch(() => {});
    globalForPrisma.prismaPool = undefined;
  }
}

export function isDatabaseUnavailableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as { code?: string; message?: string };
  if (record.code === "ECONNREFUSED" || record.code === "P1001" || record.code === "P1017") {
    return true;
  }
  const msg = typeof record.message === "string" ? record.message : "";
  return (
    msg.includes("ECONNREFUSED") ||
    msg.includes("Can't reach database server") ||
    msg.includes("DATABASE_URL environment variable is missing")
  );
}

export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    const client = getPrismaClient();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
