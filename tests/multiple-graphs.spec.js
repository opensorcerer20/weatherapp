const { test, expect } = require("@playwright/test");
const {
  APP_URL,
  MIN_ONLY_RANGES,
  MIN_ONLY_RANGES_HIGHLIGHTS,
  SAMPLE_RANGES,
  SAMPLE_RANGES_HIGHLIGHTS,
  expandRuns,
  highlightsOf,
  sampleData,
} = require("./helpers");

const HOURS = sampleData.times.length;
const NO_HIGHLIGHTS = expandRuns(HOURS, []);
const CALM = Array(HOURS).fill(0);

let requests; // URLs requested from the weather service
let serviceMode; // "ok", "offline" or "error"
let forecast; // when set, replaces these fields of the default forecast
let holdDefault; // when set, default-location responses wait for this promise

// Stands in for Open-Meteo: the sample data for the default location, and all
// zeros for anywhere else.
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

const live = (title, highlightRanges) => ({
  title,
  data: "live",
  highlightRanges,
});
const sample = (title, highlightRanges) => ({
  title,
  data: sampleData,
  highlightRanges,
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
    MIN_ONLY_RANGES_HIGHLIGHTS,
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-5")).toEqual(
    SAMPLE_RANGES_HIGHLIGHTS,
  );
});

test("each trade's graph highlights its own problem conditions", async ({
  page,
}) => {
  // Mild weather, except for one condition in each of the first hours
  const hours = [
    { wind_gusts_10m: 24.9 },
    { wind_gusts_10m: 25 },
    { wind_speed_10m: 15 },
    { precipitation_probability: 40 },
    { precipitation_probability: 60 },
    { relative_humidity_2m: 84 },
    { relative_humidity_2m: 85 },
    { temperature_2m: 90 },
    { temperature_2m: 50 },
    { temperature_2m: 32 },
    { temperature_2m: 28 },
  ];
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

  expect(await highlightsOf(page, HOURS, "weather-graph-2")).toEqual(
    expandRuns(HOURS, [
      ["gust", 1, 1],
      ["rain", 3, 4],
      ["temp", 9, 10],
    ]),
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-3")).toEqual(
    expandRuns(HOURS, [
      ["wind", 2, 2],
      ["rain", 3, 4],
      ["humidity", 6, 6],
      ["temp", 7, 10],
    ]),
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-4")).toEqual(
    expandRuns(HOURS, [
      ["rain", 4, 4],
      ["temp", 10, 10],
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
    live("A", MIN_ONLY_RANGES),
    live("B", SAMPLE_RANGES),
    live("C", {}),
  ]);
  expect(requests).toHaveLength(1);
  expect(await highlightsOf(page, HOURS, "weather-graph-1")).toEqual(
    MIN_ONLY_RANGES_HIGHLIGHTS,
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-2")).toEqual(
    SAMPLE_RANGES_HIGHLIGHTS,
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

  await createGraphs(page, [sample("A", SAMPLE_RANGES)]);
  await expect(page.locator("#weather-graphs canvas")).toHaveCount(1);
  expect(requests).toHaveLength(0);
});

test("changing the location redraws every live graph only", async ({ page }) => {
  await page.goto(APP_URL);
  await createGraphs(page, [
    live("A", MIN_ONLY_RANGES),
    live("B", SAMPLE_RANGES),
    sample("C", SAMPLE_RANGES),
  ]);
  requests = [];

  await page.fill("#latitude", "40");
  await page.click("#submit-location");
  await expect
    .poll(() => highlightsOf(page, HOURS, "weather-graph-2"))
    .toEqual(NO_HIGHLIGHTS);
  expect(await highlightsOf(page, HOURS, "weather-graph-1")).toEqual(
    NO_HIGHLIGHTS,
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-3")).toEqual(
    SAMPLE_RANGES_HIGHLIGHTS,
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
  expect(await highlightsOf(page, HOURS, "weather-graph-1")).toEqual(
    NO_HIGHLIGHTS,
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
      SAMPLE_RANGES_HIGHLIGHTS,
    );

    serviceMode = "ok";
    await page.click("#submit-location");
    await expect(liveGraph.locator("canvas")).toHaveCount(1);
    await expect(liveGraph).toHaveText("");
  });
}

test("metrics left out of highlightRanges are not highlighted", async ({
  page,
}) => {
  await page.goto(APP_URL);
  await createGraphs(page, [
    sample("Rain only", { precip: { min: 40 } }),
    { title: "No ranges", data: sampleData },
  ]);
  expect(await highlightsOf(page, HOURS, "weather-graph-1")).toEqual(
    expandRuns(HOURS, [["rain", 54, 65]]),
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-2")).toEqual(
    NO_HIGHLIGHTS,
  );
});

test("each graph lists its highlight settings below its title", async ({
  page,
}) => {
  await page.goto(APP_URL);
  const settings = page.locator("#weather-graphs h2 + .highlight-settings");
  await expect(settings).toHaveText([
    "Highlights: Temperature 70°F or more (8am to 6pm) · Clouds 80% or more · Rain 40% or more · Wind 17 mph or more",
    "Highlights: Temperature 32°F or less · Rain 40% or more · Wind gusts 25 mph or more",
    "Highlights: Temperature 50°F or less, or 90°F or more · Rain 40% or more · Wind 15 mph or more · Humidity 85% or more",
    "Highlights: Temperature 28°F or less · Rain 60% or more",
    "Highlights: Temperature 70 to 90°F (8am to 6pm) · Clouds 50 to 80% · Rain 30 to 80% · Wind 12 to 18 mph",
  ]);

  await createGraphs(page, [
    sample("Max only, and a limit of 0", {
      temp: { max: 32 },
      precip: { min: 0, max: 10 },
    }),
    sample("No limits", { wind: { min: null, max: null } }),
    sample("Times", {
      temp: { min: 70, minTime: "0830" },
      cloud: { max: 20, maxTime: "1200" },
      wind: { minTime: "2000", maxTime: "0000" },
    }),
    sample("One time set, the other null", {
      temp: { min: 70, minTime: "0830", maxTime: null },
      cloud: { max: 20, minTime: null, maxTime: "1200" },
    }),
    sample("Nothing highlighted", {}),
    { title: "No ranges", data: sampleData },
  ]);
  await expect(settings).toHaveText([
    "Highlights: Temperature 32°F or less · Rain 0 to 10%",
    "Highlights: Wind any value",
    "Highlights: Temperature 70°F or more (from 8:30am) · Clouds 20% or less (until 12pm) · Wind any value (8pm to 12am)",
    "Highlights: Temperature 70°F or more (from 8:30am) · Clouds 20% or less (until 12pm)",
    "Highlights: none",
    "Highlights: none",
  ]);
});

test("a graph with bad data doesn't stop the others", async ({ page }) => {
  await page.goto(APP_URL);
  await createGraphs(page, [
    { title: "Bad", data: {}, highlightRanges: SAMPLE_RANGES },
    sample("Good", SAMPLE_RANGES),
  ]);
  await expect(page.locator("#weather-graph-1")).toHaveText(
    "Error loading graph",
  );
  expect(await highlightsOf(page, HOURS, "weather-graph-2")).toEqual(
    SAMPLE_RANGES_HIGHLIGHTS,
  );
});
