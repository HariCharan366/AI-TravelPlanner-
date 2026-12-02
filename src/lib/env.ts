import { z } from "zod";

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1).optional(),
  SESSION_SECRET: z.string().min(16).optional(),
  AI_HEALTH_SECRET: z.string().min(16).optional(),
  EMAIL_PROVIDER: z.enum(["resend", "console"]).default("console"),
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(3).default("TravelMate AI <onboarding@resend.dev>"),
  E2E_OUTBOX_PATH: z.string().optional(),
  // Optional permanent-free LLM providers (app stays 100% usable with zero keys)
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
  GEMINI_FALLBACK_MODELS: z
    .string()
    .min(1)
    .default("gemini-3.1-flash-lite,gemini-flash-lite-latest"),
  GEMINI_FALLBACK_MODEL: z.string().min(1).optional(),
  GROQ_API_KEY: z.string().min(1).optional(),
  GROQ_MODEL: z.string().min(1).default("openai/gpt-oss-120b"),
  GROQ_FALLBACK_MODELS: z
    .string()
    .min(1)
    .default("openai/gpt-oss-20b,qwen/qwen3.8-27b"),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  OPENROUTER_MODEL: z.string().min(1).default("meta-llama/llama-3.3-70b-instruct:free"),
  CLOUDFLARE_ACCOUNT_ID: z.string().min(1).optional(),
  CLOUDFLARE_API_TOKEN: z.string().min(1).optional(),
  CLOUDFLARE_AI_MODEL: z.string().min(1).default("@cf/meta/llama-3.1-8b-instruct"),
  AI_DAILY_GLOBAL_LIMIT: z.coerce.number().int().min(0).default(120),
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(20000),
  AI_OVERALL_BUDGET_MS: z.coerce.number().int().min(5000).max(40000).default(28000),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cachedEnv && process.env.NODE_ENV === "production") {
    return cachedEnv;
  }
  const vercelFallbackUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "http://localhost:3000";

  const trimEnv = (val: string | undefined) => {
    const trimmed = val?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  };

  const parsed = serverEnvSchema.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    APP_URL: trimEnv(process.env.APP_URL) || vercelFallbackUrl,
    DATABASE_URL: trimEnv(process.env.DATABASE_URL),
    SESSION_SECRET: trimEnv(process.env.SESSION_SECRET),
    AI_HEALTH_SECRET: trimEnv(process.env.AI_HEALTH_SECRET),
    EMAIL_PROVIDER: trimEnv(process.env.EMAIL_PROVIDER) || "console",
    RESEND_API_KEY: trimEnv(process.env.RESEND_API_KEY),
    EMAIL_FROM: trimEnv(process.env.EMAIL_FROM) || "TravelMate AI <onboarding@resend.dev>",
    E2E_OUTBOX_PATH: trimEnv(process.env.E2E_OUTBOX_PATH),
    GEMINI_API_KEY: trimEnv(process.env.GEMINI_API_KEY),
    GEMINI_MODEL: trimEnv(process.env.GEMINI_MODEL),
    GEMINI_FALLBACK_MODELS: trimEnv(process.env.GEMINI_FALLBACK_MODELS),
    GEMINI_FALLBACK_MODEL: trimEnv(process.env.GEMINI_FALLBACK_MODEL),
    GROQ_API_KEY: trimEnv(process.env.GROQ_API_KEY),
    GROQ_MODEL: trimEnv(process.env.GROQ_MODEL),
    GROQ_FALLBACK_MODELS: trimEnv(process.env.GROQ_FALLBACK_MODELS),
    OPENROUTER_API_KEY: trimEnv(process.env.OPENROUTER_API_KEY),
    OPENROUTER_MODEL: trimEnv(process.env.OPENROUTER_MODEL),
    CLOUDFLARE_ACCOUNT_ID: trimEnv(process.env.CLOUDFLARE_ACCOUNT_ID),
    CLOUDFLARE_API_TOKEN: trimEnv(process.env.CLOUDFLARE_API_TOKEN),
    CLOUDFLARE_AI_MODEL: trimEnv(process.env.CLOUDFLARE_AI_MODEL),
    AI_DAILY_GLOBAL_LIMIT: trimEnv(process.env.AI_DAILY_GLOBAL_LIMIT),
    AI_TIMEOUT_MS: trimEnv(process.env.AI_TIMEOUT_MS),
    AI_OVERALL_BUDGET_MS: trimEnv(process.env.AI_OVERALL_BUDGET_MS),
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
  freePlannerReady: boolean;
  mapsLinksReady: boolean;
  pdfExportReady: boolean;
  emailConfigured: boolean;
  emailProvider: "resend" | "console";
  configuredAiProviders: string[];
  aiFallbackAlwaysReady: boolean;
}

export function getIntegrationStatus(): IntegrationStatus {
  const env = getServerEnv();
  const configuredAiProviders: string[] = [];
  if (env.GEMINI_API_KEY) configuredAiProviders.push("gemini");
  if (env.GROQ_API_KEY) configuredAiProviders.push("groq");
  if (env.OPENROUTER_API_KEY) configuredAiProviders.push("openrouter");
  if (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN) {
    configuredAiProviders.push("cloudflare");
  }

  return {
    databaseConfigured: Boolean(env.DATABASE_URL),
    freePlannerReady: true,
    mapsLinksReady: true,
    pdfExportReady: true,
    emailConfigured:
      env.EMAIL_PROVIDER === "resend" ? Boolean(env.RESEND_API_KEY) : env.NODE_ENV !== "production",
    emailProvider: env.EMAIL_PROVIDER,
    configuredAiProviders,
    aiFallbackAlwaysReady: true,
  };
}
