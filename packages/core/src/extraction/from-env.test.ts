import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL } from "./claude.ts";
import { createExtractorFromEnv } from "./from-env.ts";

describe("createExtractorFromEnv", () => {
  it("uses Claude by default", () => {
    const extractor = createExtractorFromEnv({ ANTHROPIC_API_KEY: "test-key" });

    expect(extractor.model).toBe(DEFAULT_MODEL);
  });

  it("still needs the API key for Claude", () => {
    expect(() => createExtractorFromEnv({ EXTRACTOR: "claude" })).toThrow(/ANTHROPIC_API_KEY/);
  });

  it("uses Ollama without an API key, with its defaults", () => {
    const extractor = createExtractorFromEnv({ EXTRACTOR: "ollama" });

    expect(extractor.model).toBe("ollama/qwen3-vl:8b");
  });

  it("reads the Ollama address and model", () => {
    const extractor = createExtractorFromEnv({
      EXTRACTOR: " ollama ",
      OLLAMA_BASE_URL: "http://192.168.0.10:11434/",
      OLLAMA_MODEL: "gemma3:12b",
    });

    expect(extractor.model).toBe("ollama/gemma3:12b");
  });

  it("rejects an Ollama address that is not an http URL", () => {
    expect(() =>
      createExtractorFromEnv({ EXTRACTOR: "ollama", OLLAMA_BASE_URL: "192.168.0.10:11434" }),
    ).toThrow(/OLLAMA_BASE_URL/);
  });

  it("rejects an Ollama address with a user or password, without repeating them", () => {
    const withCredentials = () =>
      createExtractorFromEnv({
        EXTRACTOR: "ollama",
        OLLAMA_BASE_URL: "https://admin:s3cret@gpu.example.test/ollama",
      });

    expect(withCredentials).toThrow(/OLLAMA_BASE_URL must not contain a user name or password/);
    expect(withCredentials).not.toThrow(/s3cret/);
  });

  it("rejects an unknown extractor and names the valid ones", () => {
    expect(() => createExtractorFromEnv({ EXTRACTOR: "gpt" })).toThrow(
      'Unknown EXTRACTOR "gpt". Use "claude" or "ollama".',
    );
  });
});
