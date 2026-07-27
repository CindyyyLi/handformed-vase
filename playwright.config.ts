import { defineConfig, devices } from "@playwright/test";

const desktopChrome = {
  ...devices["Desktop Chrome"],
  viewport: { width: 1440, height: 900 },
};

const groupedTests =
  /new Wheel|Draw Custom|Body Profile supports|Phase 2 saves|Transform, Surface|Independent Sides|Local Detail direct|landing morph|Review exposes|physical-only|checkout without/;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: true,
  // The editor is WebGL-heavy; serial browser workers avoid GPU-process stalls.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "editor-foundations",
      grep: /new Wheel|Draw Custom|Body Profile supports/,
      use: desktopChrome,
    },
    {
      name: "version-migration-and-flow",
      grep: /Phase 2 saves|Transform, Surface/,
      use: desktopChrome,
    },
    {
      name: "view-relative-editing",
      grep: /Independent Sides|Local Detail direct/,
      use: desktopChrome,
    },
    {
      name: "landing-and-commerce",
      grep: /landing morph|Review exposes/,
      use: desktopChrome,
    },
    {
      name: "commerce-readiness",
      grep: /physical-only|checkout without/,
      use: desktopChrome,
    },
    {
      name: "remaining-browser-tests",
      grepInvert: groupedTests,
      use: desktopChrome,
    },
  ],
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3100",
    url: "http://127.0.0.1:3100/studio",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
