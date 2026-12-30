import { existsSync } from "node:fs";
import { defineConfig, chromium } from "@playwright/test";

const systemChromium = !existsSync(chromium.executablePath()) && existsSync("/usr/bin/chromium");
const executablePath = process.env.CHROMIUM_PATH || (systemChromium ? "/usr/bin/chromium" : undefined);
const baseURL = "http://127.0.0.1:4173";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.mjs",
  use: { baseURL, launchOptions: { executablePath }, trace: "retain-on-failure" },
  workers: 1,
  timeout: 60000,
  expect: { timeout: 8000 },
  webServer: {
    command: "node serve.mjs --production",
    url: baseURL,
    timeout: 20000,
    env: {
      PORT: "4173",
      HOST: "127.0.0.1",
      UNOROUTER_API_KEY: "",
      APP_ACCESS_TOKEN: "",
      UNOROUTER_BASE_URL: "https://api.unorouter.com/v1"
    }
  }
});
