import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

async function callStructuredWithMock(
  options: {
    assertClientConfig?: (config: {
      apiKey: string;
      baseURL?: string;
      defaultHeaders?: Record<string, string>;
    }) => void;
    createImplementation?: (request: {
      model: string;
      reasoning?: { enabled: boolean };
    }) => Promise<{ choices: [{ message: { content: string } }] }> | { choices: [{ message: { content: string } }] };
    expectedCreateCalls?: number;
  } = {}
) {
  const {
    assertClientConfig,
    expectedCreateCalls = 1,
    createImplementation = () =>
      Promise.resolve({
        choices: [{ message: { content: "{\"value\":1}" } }],
      }),
  } = options;

  const createSpy = vi.fn().mockImplementation(createImplementation);

  vi.doMock("openai", () => ({
    default: vi.fn().mockImplementation((config: {
      apiKey: string;
      baseURL?: string;
      defaultHeaders?: Record<string, string>;
    }) => {
      assertClientConfig?.(config);
      return { chat: { completions: { create: createSpy } } };
    }),
  }));

  const { callStructured } = await import("../../src/llm/client.js");
  const { z } = await import("zod");

  await callStructured({
    model: "test-model",
    systemPrompt: "Return JSON",
    userPrompt: "Return JSON",
    schema: z.object({ value: z.number() }),
    schemaName: "TestSchema",
  });

  expect(createSpy).toHaveBeenCalledTimes(expectedCreateCalls);
}

describe("getOpenAIClient", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("LLM_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_KEY", "sk-test");
  });

  afterEach(() => {
    vi.doUnmock("openai");
    vi.clearAllMocks();
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  it("handles fenced and wrapped responses and redacts malformed response content", async () => {
    const call = (content: string) => {
      vi.resetModules();
      return callStructuredWithMock({
        createImplementation: () => ({ choices: [{ message: { content } }] }),
      });
    };
    await call('```JSON\n{"TestSchema":{"value":42}}\n```');
    await expect(call(" ")).rejects.toThrow("Empty response");
    await expect(call('{"value":"private text"}')).rejects.toThrow(
      /^Invalid LLM response for TestSchema at value \(invalid_type\)$/
    );
    for (const content of ["sensitive", "```json\nsensitive\n```"]) {
      await expect(call(content)).rejects.toThrow(/^Failed to parse LLM response as JSON for TestSchema$/);
    }
  });

  it.each([
    "https://teamorouter.cn.example.org/openrouter.ai", "https://www.api.teamorouter.cn/v1",
    "http://openrouter.ai/v1", "https://openrouter.ai:8443/v1",
    "http://api.teamorouter.com/v1", "https://api.teamorouter.com:8443/v1",
    "http://api.teamorouter.cn/v1", "https://api.teamorouter.cn:8443/v1",
    "http://teamorouter.cn/v1", "https://router.teamolab.com:8443/v1",
  ])("keeps %s unchanged and skips router defaults, fallbacks and reasoning flags", async baseUrl => {
    vi.stubEnv("OPENAI_BASE_URL", baseUrl);
    vi.stubEnv("ANALYSIS_MODEL", "");
    vi.stubEnv("AGGREGATION_MODEL", "");
    vi.stubEnv("OPENAI_FALLBACK_MODELS", "unwanted");
    const { ANALYSIS_MODEL, AGGREGATION_MODEL } = await import("../../src/config/constants.js");
    expect(ANALYSIS_MODEL).toBe("gpt-4o-mini");
    expect(AGGREGATION_MODEL).toBe("gpt-4o");
    const request = vi.fn().mockRejectedValue(Object.assign(new Error("busy"), { status: 429 }));
    await expect(callStructuredWithMock({
      assertClientConfig: config => expect(config.baseURL).toBe(baseUrl),
      createImplementation: request,
    })).rejects.toThrow("busy");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).not.toHaveProperty("reasoning");
  });

  it("passes OpenRouter base URL and headers through the OpenAI-compatible client", async () => {
    vi.stubEnv("OPENAI_BASE_URL", "https://openrouter.ai/api/v1");
    vi.stubEnv("OPENROUTER_HTTP_REFERER", "https://readyourusers.test");
    vi.stubEnv("OPENROUTER_APP_TITLE", "ReadYourUsers");

    await callStructuredWithMock({
      assertClientConfig: (config) => {
        expect(config.apiKey).toBe("sk-test");
        expect(config.baseURL).toBe("https://openrouter.ai/api/v1");
        expect(config.defaultHeaders).toMatchObject({
          "HTTP-Referer": "https://readyourusers.test",
          "X-Title": "ReadYourUsers",
        });
      },
    });
  });

  it("uses the new endpoint and its own headers when the configured provider changes", async () => {
    vi.stubEnv("OPENAI_BASE_URL", "https://openrouter.ai/api/v1");
    vi.stubEnv("OPENROUTER_APP_TITLE", "ReadYourUsers");
    const config = vi.fn();
    await callStructuredWithMock({ assertClientConfig: config });
    vi.stubEnv("OPENAI_BASE_URL", "http://localhost:11434/v1");
    const { callStructured } = await import("../../src/llm/client.js");
    const { z } = await import("zod");
    await callStructured({
      model: "test", userPrompt: "", systemPrompt: "", schemaName: "test",
      schema: z.object({ value: z.number() }),
    });
    expect(config.mock.calls.map(([{ baseURL, defaultHeaders }]) => [baseURL, defaultHeaders])).toEqual([
      ["https://openrouter.ai/api/v1", expect.objectContaining({ "X-Title": "ReadYourUsers" })],
      ["http://localhost:11434/v1", undefined],
    ]);
  });

  it.each(["https://api.openai.com/v1", "https://openrouter.ai:8443/v1", "https://api.teamorouter.com/v1"])(
    "keeps OpenRouter attribution headers off %s", async baseUrl => {
      vi.stubEnv("OPENAI_BASE_URL", baseUrl);
      vi.stubEnv("OPENROUTER_HTTP_REFERER", "https://readyourusers.test");
      vi.stubEnv("OPENROUTER_APP_TITLE", "ReadYourUsers");
      await callStructuredWithMock({
        assertClientConfig: (config) => {
          expect(config.apiKey).toBe("sk-test");
          expect(config.baseURL).toBe(baseUrl);
          expect(config.defaultHeaders).toBeUndefined();
        },
      });
    }
  );

  it("retries OpenRouter requests with configured fallback models on retryable errors", async () => {
    vi.stubEnv("OPENAI_BASE_URL", "https://openrouter.ai/api/v1");
    vi.stubEnv("OPENAI_FALLBACK_MODELS", "openai/gpt-oss-120b:free,z-ai/glm-4.5-air:free");

    const attemptedModels: string[] = [];
    const rateLimitError = Object.assign(new Error("rate limited"), { status: 429 });
    let callCount = 0;

    await callStructuredWithMock({
      expectedCreateCalls: 2,
      createImplementation: (request) => {
        attemptedModels.push(request.model);
        callCount += 1;
        if (callCount === 1) {
          return Promise.reject(rateLimitError);
        }
        return Promise.resolve({
          choices: [{ message: { content: "{\"value\":1}" } }],
        });
      },
    });

    expect(attemptedModels).toEqual([
      "test-model",
      "openai/gpt-oss-120b:free",
    ]);
  });

  it("does not use free-model fallbacks for non-OpenRouter endpoints", async () => {
    vi.stubEnv("OPENAI_BASE_URL", "https://api.openai.com/v1");
    vi.stubEnv("OPENAI_FALLBACK_MODELS", "openai/gpt-oss-120b:free");

    let callCount = 0;
    await expect(
      callStructuredWithMock({
        createImplementation: () => {
          callCount += 1;
          return Promise.reject(Object.assign(new Error("rate limited"), { status: 429 }));
        },
      })
    ).rejects.toMatchObject({ status: 429 });

    expect(callCount).toBe(1);
  });

  it("does not retry non-retryable errors even on OpenRouter", async () => {
    vi.stubEnv("OPENAI_BASE_URL", "https://openrouter.ai/api/v1");
    vi.stubEnv("OPENAI_FALLBACK_MODELS", "openai/gpt-oss-120b:free");

    let callCount = 0;
    await expect(
      callStructuredWithMock({
        createImplementation: () => {
          callCount += 1;
          return Promise.reject(Object.assign(new Error("bad request"), { status: 400 }));
        },
      })
    ).rejects.toMatchObject({ status: 400 });

    expect(callCount).toBe(1);
  });

  it("uses only the configured backup for promotional quota exhaustion", async () => {
    vi.stubEnv("OPENAI_BASE_URL", "https://api.teamorouter.com/v1");
    vi.stubEnv("OPENAI_FALLBACK_MODELS", "gpt-6-luna");
    await callStructuredWithMock({
      expectedCreateCalls: 2,
      createImplementation: async ({ model }) => {
        if (model === "test-model") {
          throw Object.assign(new Error("quota"), { status: 402, type: "free_request_quota_exhausted" });
        }
        expect(model).toBe("gpt-6-luna");
        return { choices: [{ message: { content: '{"value":1}' } }] };
      },
    });
  });

  it.each([401, 402, 403])("never falls back on access or billing error %i", async status => {
    vi.stubEnv("OPENAI_BASE_URL", "https://api.teamorouter.com/v1");
    vi.stubEnv("OPENAI_FALLBACK_MODELS", "gpt-6-luna");
    const create = vi.fn().mockRejectedValue(Object.assign(new Error("denied"), { status }));
    await expect(callStructuredWithMock({ createImplementation: create })).rejects.toMatchObject({ status });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([
    "api.teamorouter.cn", "router.teamolab.com", "www.router.teamolab.com",
    "teamorouter.cn:443", "www.teamorouter.cn",
  ])("uses the same Teamo defaults and endpoint for %s", async host => {
    vi.stubEnv("OPENAI_BASE_URL", `https://${host}/v1`);
    vi.stubEnv("ANALYSIS_MODEL", "");
    const { ANALYSIS_MODEL } = await import("../../src/config/constants.js");
    expect(ANALYSIS_MODEL).toBe("gpt-5.6-sol");

    await callStructuredWithMock({
      assertClientConfig: (config) => {
        expect(config.baseURL).toBe("https://api.teamorouter.cn/v1");
      },
      createImplementation: (request) => {
        expect(request).toMatchObject({
          model: "test-model",
          reasoning: { enabled: false },
        });
        return Promise.resolve({
          choices: [{ message: { content: "{\"value\":1}" } }],
        });
      },
    });
  });

});

describe("resolveOpenAIBaseUrl", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("rejects empty queries, empty fragments and control characters before URL normalization", async () => {
    const { resolveOpenAIBaseUrl } = await import("../../src/llm/client.js");
    for (const suffix of ["?", "#", "\x00", "\x1f", "\x7f", "/a\x00b", "/a\x1fb", "/a\x7fb"]) {
      expect(() => resolveOpenAIBaseUrl("https://host/v1" + suffix)).toThrow(/OPENAI_BASE_URL/);
    }
  });

  it("rewrites the retired Teamo host and trims whitespace", async () => {
    const { resolveOpenAIBaseUrl } = await import("../../src/llm/client.js");
    expect(resolveOpenAIBaseUrl("  https://router.teamolab.com/v1/  ")).toBe(
      "https://api.teamorouter.cn/v1"
    );
    expect(resolveOpenAIBaseUrl("https://teamorouter.cn/v1")).toBe(
      "https://api.teamorouter.cn/v1"
    );
    expect(resolveOpenAIBaseUrl("https://api.teamorouter.cn/v1")).toBe(
      "https://api.teamorouter.cn/v1"
    );
  });

  it("returns undefined for empty values", async () => {
    const { resolveOpenAIBaseUrl } = await import("../../src/llm/client.js");
    expect(resolveOpenAIBaseUrl(undefined)).toBeUndefined();
    expect(resolveOpenAIBaseUrl("   ")).toBeUndefined();
  });

  it("rejects API keys and other non-URL values with a clear error", async () => {
    const { resolveOpenAIBaseUrl } = await import("../../src/llm/client.js");
    expect(() => resolveOpenAIBaseUrl("sk-or-v1-not-a-url")).toThrow(
      /OPENAI_BASE_URL is not a valid http\(s\) URL/
    );
  });

  it("rejects non-http protocols", async () => {
    const { resolveOpenAIBaseUrl } = await import("../../src/llm/client.js");
    expect(() => resolveOpenAIBaseUrl("ftp://example.com/v1")).toThrow(
      /must start with http:\/\/ or https:\/\//
    );
  });
});

it("rejects ambiguous endpoints and rewrites only exact legacy hosts", async () => {
  const { resolveOpenAIBaseUrl } = await import("../../src/llm/client.js");
  for (const url of ["https:host", "https://me:pass@host/v1", "https://host/?k=test", "http://host/#bad"]) {
    expect(() => resolveOpenAIBaseUrl(url)).toThrow(/OPENAI_BASE_URL/);
  }
  expect(resolveOpenAIBaseUrl("https://TEAMOROUTER.cn/v1")).toBe("https://api.teamorouter.cn/v1");
  expect(resolveOpenAIBaseUrl("https://teamorouter.cn.example.org")).toBe("https://teamorouter.cn.example.org");
});

it("only accepts the requested Anthropic tool and validates its input", async () => {
  vi.resetModules();
  vi.stubEnv("LLM_PROVIDER", "anthropic");
  vi.stubEnv("ANTHROPIC_API_KEY", "offline");
  const wrong = { type: "tool_use", name: "other", input: { value: 0 } };
  const create = vi.fn().mockResolvedValueOnce({ content: [wrong] }).mockResolvedValueOnce({
    content: [wrong, { ...wrong, name: "wanted", input: { value: 1 } }],
  }).mockResolvedValueOnce({ content: [{ ...wrong, name: "wanted", input: { value: "private text" } }] });
  vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
  try {
    const { callStructured } = await import("../../src/llm/client.js");
    const { z } = await import("zod");
    const request = { model: "test", userPrompt: "", systemPrompt: "", schemaName: "wanted",
      schema: z.object({ value: z.number() }) };
    await expect(callStructured(request)).rejects.toThrow(/tool_use/);
    await expect(callStructured(request)).resolves.toEqual({ value: 1 });
    await expect(callStructured({ ...request, schema: z.object({ value: z.enum(["yes", "no"]) }) }))
      .rejects.toThrow(/^Invalid LLM response for wanted at value \(invalid_enum_value\)$/);
  } finally {
    vi.doUnmock("@anthropic-ai/sdk");
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});
