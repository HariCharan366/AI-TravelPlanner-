import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import { z } from "zod";
import { getServerEnv } from "@/lib/env";

export class OpenAiIntegrationError extends Error {
  constructor(
    message: string,
    public readonly code: "MISSING_CONFIG" | "MODEL_REFUSAL" | "INVALID_OUTPUT" | "UPSTREAM_ERROR",
    public readonly statusCode: number = 502
  ) {
    super(message);
    this.name = "OpenAiIntegrationError";
  }
}

let cachedClient: OpenAI | null = null;
let cachedApiKey: string | null = null;

function getAiClientConfig(): { client: OpenAI; model: string } {
  const env = getServerEnv();

  let apiKey: string | undefined;
  let baseURL: string | undefined = process.env.OPENAI_BASE_URL || undefined;
  let model = env.OPENAI_MODEL;

  if (env.OPENAI_API_KEY) {
    apiKey = env.OPENAI_API_KEY;
  } else if (env.GEMINI_API_KEY) {
    // 100% Free-tier Google AI Studio (no credit card required) via OpenAI-compatible API
    apiKey = env.GEMINI_API_KEY;
    baseURL = "https://generativelanguage.googleapis.com/v1beta/openai/";
    model = env.GEMINI_MODEL;
  } else if (env.GROQ_API_KEY) {
    // 100% Free-tier Groq API (no credit card required) via OpenAI-compatible API
    apiKey = env.GROQ_API_KEY;
    baseURL = "https://api.groq.com/openai/v1";
    model = env.GROQ_MODEL;
  } else {
    throw new OpenAiIntegrationError(
      "AI key is not configured. Add a free GEMINI_API_KEY (aistudio.google.com), free GROQ_API_KEY (console.groq.com), or OPENAI_API_KEY in .env.",
      "MISSING_CONFIG",
      503
    );
  }

  const cacheSignature = `${apiKey}:${baseURL ?? ""}`;
  if (!cachedClient || cachedApiKey !== cacheSignature) {
    cachedClient = new OpenAI({
      apiKey,
      baseURL,
      timeout: 45_000,
      maxRetries: 1,
    });
    cachedApiKey = cacheSignature;
  }
  return { client: cachedClient, model };
}

export async function parseStructuredWithOpenAI<TSchema extends z.ZodType>(params: {
  schema: TSchema;
  schemaName: string;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
}): Promise<{ data: z.infer<TSchema>; model: string }> {
  const { client, model } = getAiClientConfig();

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const completion = await client.chat.completions.parse({
        model,
        temperature: params.temperature ?? 0.3,
        messages: [
          { role: "system", content: params.systemPrompt },
          { role: "user", content: params.userPrompt },
        ],
        response_format: zodResponseFormat(params.schema, params.schemaName),
      });

      const choice = completion.choices[0];
      if (!choice) {
        throw new OpenAiIntegrationError(
          "AI returned no response choices.",
          "INVALID_OUTPUT",
          502
        );
      }

      if (choice.message.refusal) {
        throw new OpenAiIntegrationError(
          `AI request was declined: ${choice.message.refusal}`,
          "MODEL_REFUSAL",
          422
        );
      }

      if (!choice.message.parsed) {
        throw new OpenAiIntegrationError(
          "AI response did not match the required structured itinerary format.",
          "INVALID_OUTPUT",
          502
        );
      }

      const verified = params.schema.safeParse(choice.message.parsed);
      if (!verified.success) {
        throw new OpenAiIntegrationError(
          "AI output failed backend schema verification.",
          "INVALID_OUTPUT",
          502
        );
      }

      return { data: verified.data, model };
    } catch (err) {
      lastError = err;
      if (
        err instanceof OpenAiIntegrationError &&
        (err.code === "MISSING_CONFIG" || err.code === "MODEL_REFUSAL")
      ) {
        throw err;
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }

  if (lastError instanceof OpenAiIntegrationError) {
    throw lastError;
  }

  throw new OpenAiIntegrationError(
    "Unable to generate AI response right now. Please try again safely.",
    "UPSTREAM_ERROR",
    502
  );
}
