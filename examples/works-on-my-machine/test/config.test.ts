import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../src/config.ts";

test("loads API_BASE_URL from the environment", () => {
  const config = loadConfig({ API_BASE_URL: "https://api.example.com", LOG_LEVEL: "debug" });
  assert.equal(config.apiBaseUrl, "https://api.example.com");
  assert.equal(config.logLevel, "debug");
});

test("defaults LOG_LEVEL to info", () => {
  const config = loadConfig({ API_BASE_URL: "https://api.example.com" });
  assert.equal(config.logLevel, "info");
});

test("app configuration resolves from .env", () => {
  const config = loadConfig();
  assert.match(config.apiBaseUrl, /^https:\/\//);
});
