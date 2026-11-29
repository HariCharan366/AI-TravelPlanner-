import { z } from "zod";

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1).optional(),
  SESSION_SECRET: z.string().min(16).optional(),
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_MODEL: z.string().min(1).default("gpt-4o-mini"),
  GOOGLE_MAPS_SERVER_API_KEY: z.string().min(1).optional(),
  EMAIL_PROVIDER: z.enum(["resend", "console"]).default("console"),
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(3).default("TravelMate AI <onboarding@resend.dev>"),
  E2E_OUTBOX_PATH: z.string().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cachedEnv && process.env.NODE_ENV === "production") {
    return cachedEnv;
  }
  const parsed = serverEnvSchema.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    APP_URL: process.env.APP_URL || "http://localhost:3000",
    DATABASE_URL: process.env.DATABASE_URL || undefined,
    SESSION_SECRET: process.env.SESSION_SECRET || undefined,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY || undefined,
    OPENAI_MODEL: process.env.OPENAI_MODEL || "gpt-4o-mini",
    GOOGLE_MAPS_SERVER_API_KEY: process.env.GOOGLE_MAPS_SERVER_API_KEY || undefined,
    EMAIL_PROVIDER: process.env.EMAIL_PROVIDER || "console",
    RESEND_API_KEY: process.env.RESEND_API_KEY || undefined,
    EMAIL_FROM: process.env.EMAIL_FROM || "TravelMate AI <onboarding@resend.dev>",
    E2E_OUTBOX_PATH: process.env.E2E_OUTBOX_PATH || undefined,
  });

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid server environment configuration: ${issues}`);
  }

  cachedEnv = parsed.data;
  return parsed.data;
}

export function getSessionSecret(): string {
  const env = getServerEnv();
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 32) {
    return env.SESSION_SECRET;
  }
  if (env.NODE_ENV === "production") {
    throw new Error(
      "SESSION_SECRET must be configured with at least 32 characters in production."
    );
  }
  return "dev-only-insecure-session-secret-change-in-production-32ch";
}

export interface IntegrationStatus {
  databaseConfigured: boolean;
  openAiConfigured: boolean;
  googlePlacesConfigured: boolean;
  googleMapsBrowserConfigured: boolean;
  emailConfigured: boolean;
  emailProvider: "resend" | "console";
}

export function getIntegrationStatus(): IntegrationStatus {
  const env = getServerEnv();
  return {
    databaseConfigured: Boolean(env.DATABASE_URL),
    openAiConfigured: Boolean(env.OPENAI_API_KEY),
    googlePlacesConfigured: Boolean(env.GOOGLE_MAPS_SERVER_API_KEY),
    googleMapsBrowserConfigured: Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_API_KEY),
    emailConfigured:
      env.EMAIL_PROVIDER === "resend" ? Boolean(env.RESEND_API_KEY) : env.NODE_ENV !== "production",
    emailProvider: env.EMAIL_PROVIDER,
  };
}

export function getBrowserMapsConfig(): {
  apiKey: string | null;
  mapId: string | null;
} {
  return {
    apiKey: process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_API_KEY || null,
    mapId: process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || null,
  };
}
