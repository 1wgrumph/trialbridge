import { defineConfig, devices } from "@playwright/test";

const port = 3173;
export default defineConfig({
  testDir: "./tests/e2e",
  workers: 2,
  use: { baseURL: `http://127.0.0.1:${port}` },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"], defaultBrowserType: "chromium" } },
  ],
  webServer: {
    command: "pnpm start",
    url: `http://127.0.0.1:${port}/fixture`,
    reuseExistingServer: false,
    env: { PORT: String(port) },
  },
});
