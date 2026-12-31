import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import type { ZodType } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";
import { identifyRouter, TEAMOROUTER_API_HOST } from "../config/constants.js";
import { isCapacityError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
export { isAuthenticationError } from "../utils/errors.js";

type Provider = "anthropic" | "openai";

function getProvider(): Provider {
  const provider = process.env.LLM_PROVIDER ?? "anthropic";
  if (provider !== "anthropic" && provider !== "openai") {
    throw new Error(`Unknown LLM_PROVIDER: ${provider}. Use "anthropic" or "openai".`);
  }
  return provider;
}

// --- Anthropic ---
let anthropicClient: Anthropic | null = null;

function getAnthropicClient(): Anthropic {
  if (!anthropicClient) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error("ANTHROPIC_API_KEY not set.");
    }
    anthropicClient = createAnthropicClient(apiKey);
  }
  return anthropicClient;
}

// --- OpenAI-compatible ---
let openaiClient: { baseURL?: string; client: OpenAI } | null = null;

const TEAMOROUTER_EXAMPLE_URL = `https://${TEAMOROUTER_API_HOST}/v1`;

/**
 * Trim, migrate retired Teamo hosts, and reject values that would make
 * the OpenAI SDK throw a generic `Invalid URL` TypeError.
 */
export function resolveOpenAIBaseUrl(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return undefined;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      "OPENAI_BASE_URL is not a valid http(s) URL. " +
        "Set the GitHub Actions secret or variable OPENAI_BASE_URL to " +
        `https://openrouter.ai/api/v1 or ${TEAMOROUTER_EXAMPLE_URL} ` +
        "(do not put the API key in OPENAI_BASE_URL)."
    );
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(
      `OPENAI_BASE_URL must start with http:// or https:// (got ${parsed.protocol}). ` +
        "Example: https://openrouter.ai/api/v1"
    );
  }

  if (!/^https?:\/\/[^/]/i.test(trimmed) || /[\x00-\x20\x7f\\?#]/.test(trimmed) ||
      parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("OPENAI_BASE_URL must be an HTTP(S) endpoint without credentials, query or fragment.");
  }
  if (identifyRouter(parsed) === "teamorouter-cn") {
    parsed.hostname = TEAMOROUTER_API_HOST;
  }
  return parsed.href.replace(/\/+$/, "");
}

function getOpenAIHeaders(): Record<string, string> | undefined {
  const headers: Record<string, string> = {};

  if (process.env.OPENROUTER_HTTP_REFERER) {
    headers["HTTP-Referer"] = process.env.OPENROUTER_HTTP_REFERER;
  }

  if (process.env.OPENROUTER_APP_TITLE) {
    headers["X-Title"] = process.env.OPENROUTER_APP_TITLE;
  }

  return Object.keys(headers).length > 0 ? headers : undefined;
}

function getOpenAIModelFallbacks(primaryModel: string, router: ReturnType<typeof identifyRouter>): string[] {
  const teamo = router === "teamorouter";
  if (!teamo && router !== "openrouter") return [primaryModel];

  const rawFallbacks = process.env.OPENAI_FALLBACK_MODELS ??
    (teamo ? "" : "openai/gpt-oss-120b:free,qwen/qwen3-next-80b-a3b-instruct:free,z-ai/glm-4.5-air:free");

  const fallbacks = rawFallbacks
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .filter((value, index, all) => all.indexOf(value) === index)
    .filter((value) => value !== primaryModel);

  return [primaryModel, ...fallbacks];
}

function isRetryableOpenAIError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const status = (error as Error & { status?: number }).status;
  return status === 404 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function getOpenAIClient(baseURL: string | undefined, router: ReturnType<typeof identifyRouter>): OpenAI {
  if (!openaiClient || openaiClient.baseURL !== baseURL) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error("OPENAI_API_KEY not set.");
    }
    const client = createOpenAIClient({
      apiKey, baseURL,
      defaultHeaders: router === "openrouter" ? getOpenAIHeaders() : undefined,
    });
    openaiClient = { baseURL, client };
  }
  return openaiClient.client;
}

/** Create a new Anthropic client instance. */
export function createAnthropicClient(apiKey: string): Anthropic {
  return new Anthropic({ apiKey });
}

/** Create a new OpenAI-compatible client instance. */
export function createOpenAIClient(config: {
  apiKey: string;
  baseURL?: string;
  defaultHeaders?: Record<string, string>;
}): OpenAI {
  return new OpenAI(config);
}

/** Reset cached clients. Exported for testing. */
export function resetClients(): void {
  anthropicClient = null;
  openaiClient = null;
}

export interface StructuredCallOptions<T> {
  model: string;
  systemPrompt: string;
  userPrompt: string;
  schema: ZodType<T>;
  schemaName: string;
  maxTokens?: number;
  useCache?: boolean;
}

function validateOutput<T>(schema: ZodType<T>, name: string, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    // Validation messages (especially enum errors) can include the model's text.
    const issue = result.error.issues[0];
    throw new Error(`Invalid LLM response for ${name} at ${issue.path.join(".") || "root"} (${issue.code})`);
  }
  return result.data;
}

/**
 * Call LLM with structured output.
 * Dispatches to Anthropic or OpenAI-compatible based on LLM_PROVIDER env var.
 */
export async function callStructured<T>(
  options: StructuredCallOptions<T>
): Promise<T> {
  const provider = getProvider();
  if (provider === "anthropic") {
    return callAnthropicStructured(options);
  }
  return callOpenAIStructured(options);
}

// =====================================================
// Anthropic implementation
// =====================================================
async function callAnthropicStructured<T>(
  options: StructuredCallOptions<T>
): Promise<T> {
  const { model, systemPrompt, userPrompt, schema, schemaName, maxTokens = 1024, useCache = true } = options;
  const client = getAnthropicClient();

  const systemContent: Anthropic.TextBlockParam[] = [
    {
      type: "text" as const,
      text: systemPrompt,
      ...(useCache ? { cache_control: { type: "ephemeral" as const } } : {}),
    },
  ];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const jsonSchema = zodToJsonSchema(schema as ZodType<any>, { target: "openApi3" });

  const response = await client.messages.create({
    model,
    max_tokens: maxTokens,
    system: systemContent,
    messages: [{ role: "user", content: userPrompt }],
    tools: [
      {
        name: schemaName,
        description: `Output structured data as ${schemaName}`,
        input_schema: jsonSchema as Anthropic.Tool["input_schema"],
      },
    ],
    tool_choice: { type: "tool", name: schemaName },
  });

  const toolBlock = response.content.find(
    (block): block is Anthropic.ToolUseBlock => block.type === "tool_use" && block.name === schemaName
  );

  if (!toolBlock) {
    throw new Error("No tool_use block in response");
  }

  return validateOutput(schema, schemaName, toolBlock.input);
}

// =====================================================
// OpenAI-compatible implementation
// =====================================================
async function callOpenAIStructured<T>(
  options: StructuredCallOptions<T>
): Promise<T> {
  const { model, systemPrompt, userPrompt, schema, schemaName, maxTokens = 1024 } = options;
  const baseUrl = resolveOpenAIBaseUrl(process.env.OPENAI_BASE_URL);
  const url = baseUrl ? new URL(baseUrl) : undefined;
  const router = url && identifyRouter(url);
  const client = getOpenAIClient(baseUrl, router);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const jsonSchema = zodToJsonSchema(schema as ZodType<any>, { target: "openApi3" });
  // Ollama's OpenAI endpoint can enforce field presence and enum constraints.
  const localSchema = url?.port === "11434" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const modelsToTry = getOpenAIModelFallbacks(model, router);
  let response: Awaited<ReturnType<typeof client.chat.completions.create>> | null = null;
  let lastError: unknown;

  for (let index = 0; index < modelsToTry.length; index += 1) {
    const candidateModel = modelsToTry[index];
    try {
      response = await client.chat.completions.create({
        model: candidateModel,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: userPrompt + `\n\nRespond with a JSON object matching this schema:\n${JSON.stringify(jsonSchema, null, 2)}`,
          },
        ],
        response_format: localSchema
          ? { type: "json_schema", json_schema: { name: schemaName, schema: jsonSchema as Record<string, unknown> } }
          : { type: "json_object" },
        ...(localSchema ? { temperature: 0 } : {}),
        ...(router === "teamorouter-cn" ? { reasoning: { enabled: false } } : {}),
      });
      break;
    } catch (error) {
      lastError = error;

      if (index === modelsToTry.length - 1 ||
          (!isCapacityError(error) && !isRetryableOpenAIError(error))) {
        throw error;
      }

      logger.warn(`OpenAI-compatible call failed for model ${candidateModel}, retrying with fallback`, {
        error: error instanceof Error ? error.message : String(error),
        nextModel: modelsToTry[index + 1],
      });
    }
  }

  if (!response) {
    throw lastError instanceof Error
      ? lastError
      : new Error("OpenAI-compatible request failed before a response was received.");
  }

  const content = response.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("Empty response from LLM");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    const match = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
    try {
      if (!match) throw new Error();
      parsed = JSON.parse(match[1]);
    } catch {
      throw new Error(`Failed to parse LLM response as JSON for ${schemaName}`);
    }
  }

  // If the response wraps data in a key matching the schema name, unwrap it
  if (
    typeof parsed === "object" &&
    parsed !== null &&
    Object.hasOwn(parsed, schemaName) &&
    typeof (parsed as Record<string, unknown>)[schemaName] === "object"
  ) {
    parsed = (parsed as Record<string, unknown>)[schemaName];
  }

  return validateOutput(schema, schemaName, parsed);
}

