const path = require("path");
const { pathToFileURL } = require("url");
const { test, expect } = require("@playwright/test");
const sampleData = require("./fixtures/sample-data.json");

const APP_URL = pathToFileURL(path.join(__dirname, "../index_v3.html")).href;

// Written out here, not read from the app, so changing the app's defaults
// doesn't change what these tests expect.
const SAMPLE_RANGES = {
  temp: { min: 70, max: 90 },
  cloud: { min: 50, max: 80 },
  precip: { min: 30, max: 80 },
  wind: { min: 12, max: 18 },
};
const MIN_ONLY_RANGES = {
  temp: { min: 70, max: null },
  cloud: { min: 80, max: null },
  precip: { min: 40, max: null },
  wind: { min: 17, max: null },
};
// No weather value reaches these, so nothing is highlighted.
const NEVER = { min: 1000, max: null };
const NO_MATCH_RANGES = { temp: NEVER, cloud: NEVER, precip: NEVER, wind: NEVER };

// ---------- Helpers ----------

// Draws a graph in its own div, separate from the app's #weather-graph.
async function draw(page, data, highlightRanges, id = "test-graph") {
  await page.evaluate(
    ({ data, highlightRanges, id }) => {
      if (!document.getElementById(id)) {
        const div = document.createElement("div");
        div.id = id;
        div.className = "weather-graph";
        document.body.appendChild(div);
      }
      drawTemperatureGraph({ divId: `#${id}`, ...data, highlightRanges });
    },
    { data, highlightRanges, id },
  );
}

// Reads the drawn pixels and returns one entry per hour:
// "rain", "wind", "cloud", "temp" or null (no highlight).
async function highlightsOf(page, hourCount, id = "test-graph") {
  return page.evaluate(
    ({ hourCount, id }) => {
      // Each highlight color at 20% opacity over the #1e1e1e background
      const colors = {
        rain: [39, 57, 75],
        wind: [75, 45, 45],
        cloud: [51, 51, 51],
        temp: [71, 70, 34],
        none: [30, 30, 30],
      };
      const canvas = document.querySelector(`#${id} canvas`);
      const ctx = canvas.getContext("2d");
      const left = 40; // plot area inside the canvas
      const top = 40;
      const height = 260;
      const columnWidth = (canvas.width - 2 * left) / (hourCount - 1);

      return Array.from({ length: hourCount }, (_, i) => {
        // Sample off-center to avoid the vertical grid lines, and stay inside
        // the plot area for the last hour.
        const offset = (i === hourCount - 1 ? -1 : 1) * (columnWidth / 4);
        const x = Math.round(left + columnWidth * i + offset);
        const pixels = ctx.getImageData(x, top, 1, height).data;

        // The most common color in the strip is the background; the graph
        // lines crossing it only cover a few pixels.
        const counts = {};
        for (let p = 0; p < pixels.length; p += 4) {
          const key = `${pixels[p]},${pixels[p + 1]},${pixels[p + 2]}`;
          counts[key] = (counts[key] || 0) + 1;
        }
        const [common] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
        const rgb = common.split(",").map(Number);
        const match = Object.entries(colors).find(([, color]) =>
          color.every((channel, c) => Math.abs(channel - rgb[c]) <= 2),
        );
        if (!match) throw new Error(`Hour ${i}: unexpected color ${common}`);
        return match[0] === "none" ? null : match[0];
      });
    },
    { hourCount, id },
  );
}

// Turns [["wind", 1, 2], ...] (first and last hour index) into one entry per hour.
function expandRuns(hourCount, runs) {
  const hours = Array(hourCount).fill(null);
  for (const [name, first, last] of runs) hours.fill(name, first, last + 1);
  return hours;
}

// Builds graph data from a few hours, e.g. [{ hour: 12, temp: 75 }].
// Unlisted values are 0. A blank hour is added at the end because the last
// hour is never highlighted (see the known issue below).
function buildData(hours, { addBlankHour = true } = {}) {
  const all = addBlankHour ? [...hours, { hour: 23 }] : hours;
  const values = (key) => all.map((h) => (key in h ? h[key] : 0));
  return {
    times: all.map(
      ({ hour = 12 }) => `2025-12-08T${String(hour).padStart(2, "0")}:00`,
    ),
    temps: values("temp"),
    cloudCover: values("cloud"),
    precipProb: values("precip"),
    windSpeed: values("wind"),
  };
}

async function highlightsFor(page, hours, ranges) {
  const data = buildData(hours);
  await draw(page, data, ranges);
  return (await highlightsOf(page, data.times.length)).slice(0, hours.length);
}

test.beforeEach(async ({ page }) => {
  // Never contact the weather service; tests draw their own graphs.
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(APP_URL);
});

// ---------- Tests ----------

test.describe("sample data", () => {
  // Hour index 0 is Dec 8, 3am
  test("highlights the expected hours with min and max", async ({ page }) => {
    await draw(page, sampleData, SAMPLE_RANGES);
    expect(await highlightsOf(page, 96)).toEqual(
      expandRuns(96, [
        ["wind", 1, 2],
        ["temp", 5, 5],
        ["wind", 6, 10],
        ["temp", 11, 15],
        ["cloud", 30, 32],
        ["temp", 33, 38],
        ["cloud", 39, 41],
        ["rain", 53, 56],
        ["temp", 57, 60],
        ["wind", 61, 62],
        ["rain", 63, 66],
        ["wind", 78, 79],
        ["temp", 80, 87],
        ["wind", 88, 89],
      ]),
    );
  });

  test("highlights the expected hours with minimums only", async ({ page }) => {
    await draw(page, sampleData, MIN_ONLY_RANGES);
    expect(await highlightsOf(page, 96)).toEqual(
      expandRuns(96, [
        ["temp", 5, 15],
        ["temp", 32, 32],
        ["cloud", 33, 38],
        ["temp", 39, 39],
        ["rain", 54, 65],
        ["wind", 80, 87],
      ]),
    );
  });

  for (const [name, ranges] of [
    ["min-and-max", SAMPLE_RANGES],
    ["minimums-only", MIN_ONLY_RANGES],
    ["no-highlights", NO_MATCH_RANGES],
  ]) {
    test(`matches the reference image: ${name}`, async ({ page }) => {
      await draw(page, sampleData, ranges);
      await expect(page.locator("#test-graph canvas")).toHaveScreenshot(
        `${name}.png`,
      );
    });
  }
});

test.describe("range limits", () => {
  for (const { metric, name, min, max } of [
    { metric: "temp", name: "temp", min: 70, max: 90 },
    { metric: "cloud", name: "cloud", min: 50, max: 80 },
    { metric: "precip", name: "rain", min: 30, max: 80 },
    { metric: "wind", name: "wind", min: 12, max: 18 },
  ]) {
    const at = (value) => ({ hour: 12, [metric]: value });

    test(`${metric}: includes min and max, excludes values outside`, async ({
      page,
    }) => {
      const hours = [min - 0.1, min, (min + max) / 2, max, max + 0.1].map(at);
      const ranges = { ...NO_MATCH_RANGES, [metric]: { min, max } };
      expect(await highlightsFor(page, hours, ranges)).toEqual([
        null,
        name,
        name,
        name,
        null,
      ]);
    });

    test(`${metric}: null means no limit on that side`, async ({ page }) => {
      const hours = [min - 0.1, min, max, max + 0.1].map(at);
      const noMax = { ...NO_MATCH_RANGES, [metric]: { min, max: null } };
      const noMin = { ...NO_MATCH_RANGES, [metric]: { min: null, max } };
      expect(await highlightsFor(page, hours, noMax)).toEqual([
        null,
        name,
        name,
        name,
      ]);
      expect(await highlightsFor(page, hours, noMin)).toEqual([
        name,
        name,
        name,
        null,
      ]);
    });

    test(`${metric}: missing values are not highlighted`, async ({ page }) => {
      const ranges = { ...NO_MATCH_RANGES, [metric]: { min: null, max: null } };
      expect(
        await highlightsFor(page, [at(min), at(null), at(min)], ranges),
      ).toEqual([name, null, name]);
    });
  }
});

test("when several conditions match, rain wins, then wind, cloud, temp", async ({
  page,
}) => {
  const all = { hour: 12, precip: 50, wind: 15, cloud: 60, temp: 75 };
  const hours = [
    all,
    { ...all, precip: 0 },
    { ...all, precip: 0, wind: 0 },
    { ...all, precip: 0, wind: 0, cloud: 0 },
    { ...all, precip: 0, wind: 0, cloud: 0, temp: 0 },
    { ...all, precip: 95 }, // above the rain max, so wind shows instead
  ];
  expect(await highlightsFor(page, hours, SAMPLE_RANGES)).toEqual([
    "rain",
    "wind",
    "cloud",
    "temp",
    null,
    "wind",
  ]);
});

test("temperature only highlights from 8:00 to 18:00", async ({ page }) => {
  const hours = [0, 7, 8, 18, 19].map((hour) => ({ hour, temp: 75 }));
  expect(await highlightsFor(page, hours, SAMPLE_RANGES)).toEqual([
    null,
    null,
    "temp",
    "temp",
    null,
  ]);
});

test("rain, wind and cloud highlight at night too", async ({ page }) => {
  const hours = [
    { hour: 2, precip: 50 },
    { hour: 2, wind: 15 },
    { hour: 2, cloud: 60 },
  ];
  expect(await highlightsFor(page, hours, SAMPLE_RANGES)).toEqual([
    "rain",
    "wind",
    "cloud",
  ]);
});

test("redrawing replaces the previous graph", async ({ page }) => {
  await draw(page, sampleData, SAMPLE_RANGES);
  await draw(page, sampleData, NO_MATCH_RANGES);
  await expect(page.locator("#test-graph canvas")).toHaveCount(1);
  expect(await highlightsOf(page, 96)).toEqual(expandRuns(96, []));
});

test("two graphs on one page keep their own highlights", async ({ page }) => {
  const data = buildData([{ temp: 75 }, { wind: 15 }]);
  await draw(page, data, { ...NO_MATCH_RANGES, temp: SAMPLE_RANGES.temp }, "a");
  await draw(page, data, { ...NO_MATCH_RANGES, wind: SAMPLE_RANGES.wind }, "b");
  expect(await highlightsOf(page, 3, "a")).toEqual(["temp", null, null]);
  expect(await highlightsOf(page, 3, "b")).toEqual([null, "wind", null]);
});

// Known issue: the last hour's highlight is drawn with a width of 0.
// test.fail() means this test is expected to fail. Once the bug is fixed,
// Playwright will report it as an error: remove test.fail() then.
test("known issue: the last hour is highlighted when it qualifies", async ({
  page,
}) => {
  test.fail();
  const data = buildData(
    [
      { hour: 12, wind: 15 },
      { hour: 13, wind: 15 },
    ],
    { addBlankHour: false },
  );
  await draw(page, data, SAMPLE_RANGES);
  expect(await highlightsOf(page, 2)).toEqual(["wind", "wind"]);
});
