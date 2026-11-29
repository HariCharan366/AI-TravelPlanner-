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

function getOpenAiClient(): { client: OpenAI; model: string } {
  const env = getServerEnv();
  if (!env.OPENAI_API_KEY) {
    throw new OpenAiIntegrationError(
      "OpenAI API is not configured. Set OPENAI_API_KEY in server environment variables.",
      "MISSING_CONFIG",
      503
    );
  }
  if (!cachedClient || cachedApiKey !== env.OPENAI_API_KEY) {
    cachedClient = new OpenAI({
      apiKey: env.OPENAI_API_KEY,
      baseURL: process.env.OPENAI_BASE_URL || undefined,
      timeout: 45_000,
      maxRetries: 1,
    });
    cachedApiKey = env.OPENAI_API_KEY;
  }
  return { client: cachedClient, model: env.OPENAI_MODEL };
}

export async function parseStructuredWithOpenAI<TSchema extends z.ZodType>(params: {
  schema: TSchema;
  schemaName: string;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
}): Promise<{ data: z.infer<TSchema>; model: string }> {
  const { client, model } = getOpenAiClient();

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
          "OpenAI returned no response choices.",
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
