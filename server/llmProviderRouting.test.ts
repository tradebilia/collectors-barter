import { afterEach, describe, expect, it, vi } from "vitest";
import { invokeLLM } from "./_core/llm";

describe("LLM provider routing", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("omits temperature for GPT-6 Luna but preserves it for Forge models", async () => {
    const responses = [
      { id: "luna", model: "gpt-6-luna", choices: [{ message: { role: "assistant", content: "{}" } }] },
      { id: "forge", model: "gpt-5-mini", choices: [{ message: { role: "assistant", content: "{}" } }] },
    ];
    const requests: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return {
        ok: true,
        status: 200,
        statusText: "OK",
        headers: new Headers(),
        body: null,
        json: async () => responses[requests.length - 1],
      } as Response;
    }));

    await invokeLLM({
      provider: "openai",
      model: "gpt-6-luna",
      messages: [{ role: "user", content: "test" }],
      temperature: 0,
    });
    await invokeLLM({
      provider: "manus_forge",
      model: "gpt-5-mini",
      messages: [{ role: "user", content: "test" }],
      temperature: 0,
    });

    expect(requests[0]).not.toHaveProperty("temperature");
    expect(requests[1]).toHaveProperty("temperature", 0);
  });

  it.each(["json_schema", "json_object"] as const)("uses native GPT-5 reasoning and default temperature for %s retries", async type => {
    let request: Record<string, unknown> = {};
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      request = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }] }), { status: 200 });
    }));
    await invokeLLM({ provider: "openai", model: "gpt-5", temperature: 0,
      reasoning: { effort: "low" }, maxCompletionTokens: 3000,
      messages: [{ role: "user", content: "Return JSON" }],
      response_format: type === "json_object" ? { type } : { type, json_schema: {
        name: "retry", strict: true, schema: { type: "object", properties: {}, required: [], additionalProperties: false },
      } },
    });
    expect(request).toMatchObject({ model: "gpt-5", reasoning_effort: "low", max_completion_tokens: 3000,
      response_format: { type } });
    expect(request).not.toHaveProperty("reasoning");
    expect(request).not.toHaveProperty("temperature");
  });

  it("retains Forge reasoning extensions and legacy OpenAI temperature", async () => {
    const requests: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }] }), { status: 200 });
    }));
    await invokeLLM({ provider: "manus_forge", model: "gpt-5-mini", reasoning: { effort: "low" },
      temperature: 0, messages: [{ role: "user", content: "test" }] });
    await invokeLLM({ provider: "openai", model: "gpt-4-turbo", temperature: 0,
      messages: [{ role: "user", content: "test" }] });
    expect(requests[0]).toMatchObject({ reasoning: { effort: "low" }, temperature: 0 });
    expect(requests[0]).not.toHaveProperty("reasoning_effort");
    expect(requests[1]).toHaveProperty("temperature", 0);
  });
});
