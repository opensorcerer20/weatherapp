const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./tests",
  reporter: "list",
  // The default (0.2) is too lenient to notice the graphs' faint shading
  expect: { toHaveScreenshot: { threshold: 0.02 } },
  use: {
    browserName: "chromium",
    viewport: { width: 1300, height: 900 },
    deviceScaleFactor: 1,
    timezoneId: "America/Chicago",
  },
});
