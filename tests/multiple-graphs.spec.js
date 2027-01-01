const { test, expect } = require("@playwright/test");
const {
  APP_URL,
  SAMPLE_HIGHLIGHTS,
  SAMPLE_SETTINGS,
  expandRuns,
  highlightsOf,
  sampleData,
} = require("./helpers");

const HOURS = sampleData.times.length;
const NO_HIGHLIGHTS = expandRuns(HOURS, []);
// Simpler settings, to tell graphs apart
const RAIN_SETTINGS = { rules: [{ metric: "precip", limit: { max: 40 } }] };
// Everything is ideal except for the rain on hours 54 to 65
const RAIN_HIGHLIGHTS = expandRuns(HOURS, [
  ["ideal", 0, 94],
  ["rain", 54, 65],
]);
const CALM = Array(HOURS).fill(0);

let requests; // URLs requested from the weather service
let serviceMode; // "ok", "offline" or "error"
let forecast; // when set, replaces these fields of the default forecast
let holdDefault; // when set, default-location responses wait for this promise

// Stands in for Open-Meteo: the sample data for the default location, and all
// zeros for anywhere else, so it is dry, calm and 0°F.
async function fakeWeatherService(route) {
  const url = new URL(route.request().url());
  requests.push(url);
  if (serviceMode === "offline") return route.abort();
  // The headers let a page opened from disk read the response
  const headers = { "access-control-allow-origin": "*" };
  if (serviceMode === "error") {
    return route.fulfill({ status: 500, headers, json: { error: true } });
  }
  const isDefault = url.searchParams.get("latitude") === "30.27";
  if (isDefault && holdDefault) await holdDefault;
  return route.fulfill({
    headers,
    json: {
      hourly: {
        time: sampleData.times,
        temperature_2m: isDefault ? sampleData.temps : CALM,
        cloud_cover: isDefault ? sampleData.cloudCover : CALM,
        precipitation_probability: isDefault ? sampleData.precipProb : CALM,
        wind_speed_10m: isDefault ? sampleData.windSpeed : CALM,
        wind_gusts_10m: isDefault ? sampleData.windSpeed : CALM,
        relative_humidity_2m: CALM,
        ...forecast,
      },
    },
  });
}

// Replaces the page's graphs and draws them, as a page load would
async function createGraphs(page, graphs) {
  await page.evaluate(async (graphs) => {
    createWeatherGraphs(graphs);
    await drawLiveGraphs(LOCATION.lat, LOCATION.lon);
  }, graphs);
}

const live = (title, settings) => ({ title, data: "live", ...settings });
const sample = (title, settings) => ({
  title,
  data: sampleData,
  ...settings,
});

test.beforeEach(async ({ page }) => {
  requests = [];
  serviceMode = "ok";
  holdDefault = null;
  forecast = {};
  // Half an hour before the first hour of the sample data
  await page.clock.setFixedTime(new Date("2025-12-08T02:30:00-06:00"));
  await page.route(/^https?:/, fakeWeatherService);
});

test("the page shows every graph", async ({ page }) => {
  await page.goto(APP_URL);
  await expect(page.locator("#weather-graphs h2")).toHaveText([
    "Cycling (live weather)",
    "Roofing",
    "Exterior painting",
    "Landscaping",
    "Sample data",
  ]);
  await expect(page.locator("#weather-graphs canvas")).toHaveCount(5);
  expect(await highlightsOf(page, HOURS, "weather-graph-1")).toEqual(
    expandRuns(HOURS, [
      ["ideal", 5, 15],
      ["temp?", 29, 32],
      ["cloud", 33, 38],
      ["temp?", 39, 39],
      ["temp?", 53, 53],
      ["rain", 54, 65],
      ["temp?", 77, 79],
      ["wind", 80, 87],
    ]),
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-5")).toEqual(
    SAMPLE_HIGHLIGHTS,
  );
});

test("each trade's graph shows its ideal, marginal and blocked hours", async ({
  page,
}) => {
  // Mild weather, except for one condition in each of these hours on the
  // second day. Hour 29 is 8am.
  const hours = {
    29: { wind_gusts_10m: 15 },
    30: { wind_gusts_10m: 25 },
    31: { wind_gusts_10m: 25.1, wind_speed_10m: 14 },
    32: { wind_speed_10m: 15.1 },
    33: { precipitation_probability: 40 },
    34: { precipitation_probability: 41 },
    35: { precipitation_probability: 61 },
    36: { relative_humidity_2m: 80 },
    37: { relative_humidity_2m: 86 },
    38: { temperature_2m: 91 },
    39: { temperature_2m: 52 },
    // At night, only blocked hours show
    40: { temperature_2m: 33 },
    41: { temperature_2m: 31.9 },
    42: { temperature_2m: 27.9 },
  };
  const mild = {
    temperature_2m: 65,
    cloud_cover: 100,
    precipitation_probability: 0,
    wind_speed_10m: 5,
    wind_gusts_10m: 10,
    relative_humidity_2m: 50,
  };
  for (const [field, value] of Object.entries(mild)) {
    forecast[field] = sampleData.times.map((_, i) => hours[i]?.[field] ?? value);
  }
  await page.goto(APP_URL);
  await expect(page.locator("#weather-graphs canvas")).toHaveCount(5);
  expect(requests).toHaveLength(1);
  const allDaysIdeal = [
    ["ideal", 5, 15],
    ["ideal", 29, 39],
    ["ideal", 53, 63],
    ["ideal", 77, 87],
  ];

  expect(await highlightsOf(page, HOURS, "weather-graph-2")).toEqual(
    expandRuns(HOURS, [
      ...allDaysIdeal,
      ["gust?", 30, 30],
      ["gust", 31, 31],
      ["rain?", 33, 33],
      ["rain", 34, 35],
      ["cold", 41, 42],
    ]),
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-3")).toEqual(
    expandRuns(HOURS, [
      ...allDaysIdeal,
      ["wind?", 31, 31],
      ["wind", 32, 32],
      ["rain?", 33, 33],
      ["rain", 34, 35],
      ["humidity?", 36, 36],
      ["humidity", 37, 37],
      ["temp", 38, 38],
      ["cold?", 39, 39],
      ["cold", 40, 42],
    ]),
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-4")).toEqual(
    expandRuns(HOURS, [
      ...allDaysIdeal,
      ["rain", 35, 35],
      ["cold", 42, 42],
    ]),
  );
});

test("gaps in the forecast show as unknown", async ({ page }) => {
  forecast.precipitation_probability = sampleData.precipProb.map((value, i) =>
    i < 10 ? null : value,
  );
  await page.goto(APP_URL);
  await expect(page.locator("#weather-graphs canvas")).toHaveCount(5);
  await createGraphs(page, [live("A", RAIN_SETTINGS)]);
  expect(await highlightsOf(page, HOURS, "weather-graph-1")).toEqual(
    expandRuns(HOURS, [
      ["unknown", 0, 9],
      ["ideal", 10, 94],
      ["rain", 54, 65],
    ]),
  );
});

test("roofing and landscaping say that alerts are not included", async ({
  page,
}) => {
  await page.goto(APP_URL);
  const note = "Severe weather alerts not included";
  await expect(page.locator(".graph-note")).toHaveText([note, note]);
  for (const title of ["Roofing", "Landscaping"]) {
    await expect(
      page.locator(`h2:text-is("${title}") + .highlight-settings + .graph-note`),
    ).toHaveCount(1);
  }
});

test("weather saved by v1 or v2 is not reused", async ({ page }) => {
  await page.addInitScript(() => {
    const saved = {
      timestamp: Date.now(),
      location: { lat: 30.27, lon: -97.74 },
      temperatureData: { hourly: { time: [] } },
    };
    localStorage.setItem("weatherCache", JSON.stringify(saved));
  });
  await page.goto(APP_URL);
  await expect(page.locator("#weather-graphs canvas")).toHaveCount(5);
  expect(requests).toHaveLength(1);
});

test("several live graphs share one request and keep their own ranges", async ({
  page,
}) => {
  await page.goto(APP_URL);
  await expect(page.locator("#weather-graphs canvas")).toHaveCount(5);
  await page.evaluate(() => weatherCache.clear());
  requests = [];

  await createGraphs(page, [
    live("A", RAIN_SETTINGS),
    live("B", SAMPLE_SETTINGS),
    live("C", {}),
  ]);
  expect(requests).toHaveLength(1);
  expect(await highlightsOf(page, HOURS, "weather-graph-1")).toEqual(
    RAIN_HIGHLIGHTS,
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-2")).toEqual(
    SAMPLE_HIGHLIGHTS,
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-3")).toEqual(
    NO_HIGHLIGHTS,
  );
});

test("graphs with their own data make no request", async ({ page }) => {
  await page.goto(APP_URL);
  await expect(page.locator("#weather-graphs canvas")).toHaveCount(5);
  await page.evaluate(() => weatherCache.clear());
  requests = [];

  await createGraphs(page, [sample("A", SAMPLE_SETTINGS)]);
  await expect(page.locator("#weather-graphs canvas")).toHaveCount(1);
  expect(requests).toHaveLength(0);
});

test("changing the location redraws every live graph only", async ({ page }) => {
  await page.goto(APP_URL);
  await createGraphs(page, [
    live("A", RAIN_SETTINGS),
    live("B", SAMPLE_SETTINGS),
    sample("C", SAMPLE_SETTINGS),
  ]);
  requests = [];

  await page.fill("#latitude", "40");
  await page.click("#submit-location");
  await expect
    .poll(() => highlightsOf(page, HOURS, "weather-graph-2"))
    .toEqual(expandRuns(HOURS, [["temp", 0, 94]]));
  expect(await highlightsOf(page, HOURS, "weather-graph-1")).toEqual(
    expandRuns(HOURS, [["ideal", 0, 94]]),
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-3")).toEqual(
    SAMPLE_HIGHLIGHTS,
  );
  expect(requests).toHaveLength(1);
});

test("a slow response for an old location is ignored", async ({ page }) => {
  let release;
  holdDefault = new Promise((resolve) => (release = resolve));
  await page.goto(APP_URL);

  // Move to a new location while the first request is still waiting
  await page.fill("#latitude", "40");
  await page.click("#submit-location");
  await expect(page.locator("#weather-graph-1 canvas")).toHaveCount(1);

  const oldResponse = page.waitForResponse(/latitude=30\.27/);
  release();
  await (await oldResponse).finished();
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
  // Cycling has no temperature limit, so 0°F is marginal, in the daytime only
  expect(await highlightsOf(page, HOURS, "weather-graph-1")).toEqual(
    expandRuns(HOURS, [
      ["temp?", 5, 15],
      ["temp?", 29, 39],
      ["temp?", 53, 63],
      ["temp?", 77, 87],
    ]),
  );
});

for (const mode of ["offline", "error"]) {
  test(`a failed request (${mode}) only affects live graphs, which recover`, async ({
    page,
  }) => {
    serviceMode = mode;
    await page.goto(APP_URL);
    const liveGraph = page.locator("#weather-graph-1");
    await expect(liveGraph).toHaveText("Error loading graph");
    expect(await highlightsOf(page, HOURS, "weather-graph-5")).toEqual(
      SAMPLE_HIGHLIGHTS,
    );

    serviceMode = "ok";
    await page.click("#submit-location");
    await expect(liveGraph.locator("canvas")).toHaveCount(1);
    await expect(liveGraph).toHaveText("");
  });
}

test("graphs without rules are not shaded", async ({ page }) => {
  await page.goto(APP_URL);
  await createGraphs(page, [
    sample("No rules", { rules: [] }),
    sample("Rules left out", {}),
  ]);
  for (const id of ["weather-graph-1", "weather-graph-2"]) {
    expect(await highlightsOf(page, HOURS, id)).toEqual(NO_HIGHLIGHTS);
  }
});

test.describe("rules listed below each title", () => {
  const rulesOf = (page, graphNumber) =>
    page.locator("#weather-graphs h2 + .highlight-settings").nth(graphNumber - 1);
  // The text of each row below the headings, without the color column
  const rowsOf = (page, graphNumber) =>
    rulesOf(page, graphNumber)
      .locator("tbody tr")
      .evaluateAll((rows) =>
        rows.map((row) =>
          [...row.cells].slice(1).map((cell) => cell.textContent),
        ),
      );

  test("match the page's settings", async ({ page }) => {
    await page.goto(APP_URL);
    for (const [i, rules] of [
      [
        ["Rain", "–", "40% or less"],
        ["Wind", "–", "17 mph or less"],
        ["Clouds", "–", "80% or less"],
        ["Temperature", "75 to 95°F", "–"],
      ],
      [
        ["Rain", "36% or less", "40% or less"],
        ["Wind gusts", "15 mph or less", "25 mph or less"],
        ["Temperature", "35°F or more", "32°F or more"],
      ],
      [
        ["Rain", "36% or less", "40% or less"],
        ["Wind", "13 mph or less", "15 mph or less"],
        ["Humidity", "76% or less", "85% or less"],
        ["Temperature", "55°F or more", "50°F or more"],
        ["Temperature", "81°F or less", "90°F or less"],
      ],
      [
        ["Rain", "54% or less", "60% or less"],
        ["Temperature", "31°F or more", "28°F or more"],
      ],
      [
        ["Rain", "30% or less", "80% or less"],
        ["Wind", "12 mph or less", "18 mph or less"],
        ["Clouds", "50% or less", "80% or less"],
        ["Temperature", "70 to 90°F", "50°F or more"],
      ],
    ].entries()) {
      expect(await rowsOf(page, i + 1)).toEqual([
        ...rules,
        ["All ideal", "8am to 6pm"],
      ]);
    }
  });

  test("describe each kind of range, color and time limit", async ({
    page,
  }) => {
    await page.goto(APP_URL);
    const rules = [{ metric: "temp", limit: { min: 50 } }];
    await createGraphs(page, [
      sample("Ranges", {
        rules: [
          { metric: "temp", ideal: { min: 0, max: 10 }, color: "blue" },
          { metric: "wind", limit: { min: null, max: null } },
        ],
      }),
      sample("No rules", { rules: [] }),
      sample("Rules left out", {}),
      sample("From", { rules, minTime: "0830" }),
      sample("From, null", { rules, minTime: "0830", maxTime: null }),
      sample("Until", { rules, maxTime: "1200" }),
      sample("Until, null", { rules, minTime: null, maxTime: "1200" }),
      sample("Overnight", { rules, minTime: "2000", maxTime: "0000" }),
    ]);
    expect(await rowsOf(page, 1)).toEqual([
      ["Temperature", "0 to 10°F", "–"],
      ["Wind", "–", "any value"],
      ["All ideal", "any time"],
    ]);
    const swatches = rulesOf(page, 1).locator(".swatch");
    await expect(swatches.nth(0)).toHaveCSS("color", "rgb(0, 0, 255)");
    await expect(swatches.nth(1)).toHaveCSS("color", "rgb(255, 107, 107)");
    await expect(rulesOf(page, 2)).toHaveText("No highlights");
    await expect(rulesOf(page, 3)).toHaveText("No highlights");
    for (const [graphNumber, text] of [
      [4, "from 8:30am"],
      [5, "from 8:30am"],
      [6, "until 12pm"],
      [7, "until 12pm"],
      [8, "8pm to 12am"],
    ]) {
      const rows = await rowsOf(page, graphNumber);
      expect(rows.at(-1)).toEqual(["All ideal", text]);
    }
  });

  test("have one row each, with the colors lined up on the left", async ({
    page,
  }) => {
    await page.goto(APP_URL);
    const boxes = await rulesOf(page, 1)
      .locator(".swatch")
      .evaluateAll((swatches) =>
        swatches.map((swatch) => swatch.getBoundingClientRect().toJSON()),
      );
    expect(boxes).toHaveLength(5);
    const { left: textLeft } = await rulesOf(page, 1)
      .locator("tbody td:nth-child(2)")
      .first()
      .evaluate((cell) => cell.getBoundingClientRect().toJSON());
    boxes.forEach((box, i) => {
      expect(box.left).toBe(boxes[0].left);
      expect(box.right).toBeLessThanOrEqual(textLeft);
      if (i > 0) expect(box.top).toBeGreaterThan(boxes[i - 1].bottom);
    });
  });
});

test("a graph with a bad rule shows an error and doesn't stop the others", async ({
  page,
}) => {
  await page.goto(APP_URL);
  await createGraphs(page, [
    sample("Bad metric", {
      rules: [{ metric: "rain", limit: { max: 40 } }],
    }),
    sample("Bad color", {
      rules: [{ metric: "temp", limit: { min: 40 }, color: "bleu" }],
    }),
    sample("Good", SAMPLE_SETTINGS),
  ]);
  for (const id of ["#weather-graph-1", "#weather-graph-2"]) {
    await expect(page.locator(id)).toHaveText("Error loading graph");
  }
  expect(await highlightsOf(page, HOURS, "weather-graph-3")).toEqual(
    SAMPLE_HIGHLIGHTS,
  );
});

test("a graph with bad data doesn't stop the others", async ({ page }) => {
  await page.goto(APP_URL);
  await createGraphs(page, [
    { title: "Bad", data: {}, ...SAMPLE_SETTINGS },
    sample("Good", SAMPLE_SETTINGS),
  ]);
  await expect(page.locator("#weather-graph-1")).toHaveText(
    "Error loading graph",
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-2")).toEqual(
    SAMPLE_HIGHLIGHTS,
  );
});
