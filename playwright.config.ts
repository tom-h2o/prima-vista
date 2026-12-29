import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";

// Andere Ports, damit mehrere Läufe nebeneinander gehen
const PORT = Number(process.env.E2E_PORT ?? 3200);
const PFORTE_PORT = PORT + 500;
const localChromium = "/opt/pw-browsers/chromium";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices["iPhone 13 landscape"],
    browserName: "chromium",
    launchOptions: {
      ...(existsSync(localChromium) && !process.env.CI ? { executablePath: localChromium } : {}),
      // Ohne UTF-8 verlieren Downloads mit Umlauten ihren Namen
      env: { ...process.env, LC_ALL: "C.UTF-8" },
    },
  },
  webServer: [
    {
      command: "node tests/mock-pforte.mjs",
      port: PFORTE_PORT,
      reuseExistingServer: false,
      env: { MOCK_PFORTE_PORT: String(PFORTE_PORT), MOCK_PFORTE_APP: `http://localhost:${PORT}`, MOCK_PFORTE_SLUG: "prima-vista" },
    },
    {
      command: `npx next start -p ${PORT}`,
      port: PORT,
      reuseExistingServer: false,
      env: {
        PFORTE_URL: `http://localhost:${PFORTE_PORT}`,
        PGLITE_DIR: "memory",
        SONG_FILES_DIR: `test-results/songs-${PORT}`,
        // Die Tests starten hier einen Ersatz für die Claude-API
        ANTHROPIC_BASE_URL: "http://127.0.0.1:3299",
        ANTHROPIC_API_KEY: "test",
        ANTHROPIC_MODEL: "test-modell",
      },
    },
  ],
});
