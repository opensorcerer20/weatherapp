const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./tests",
  reporter: "list",
  use: {
    browserName: "chromium",
    viewport: { width: 1300, height: 900 },
    deviceScaleFactor: 1,
    timezoneId: "America/Chicago",
  },
});
