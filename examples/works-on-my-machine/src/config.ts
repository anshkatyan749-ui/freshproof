import "./env.ts";

export interface AppConfig {
  apiBaseUrl: string;
  logLevel: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const apiBaseUrl = env.API_BASE_URL;
  if (!apiBaseUrl) {
    throw new Error("Missing required environment variable: API_BASE_URL");
  }
  return { apiBaseUrl, logLevel: env.LOG_LEVEL ?? "info" };
}
