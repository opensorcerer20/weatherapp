const { test, expect } = require("@playwright/test");
const {
  APP_URL,
  MIN_ONLY_RANGES,
  MIN_ONLY_RANGES_HIGHLIGHTS,
  NO_MATCH_RANGES,
  SAMPLE_RANGES,
  SAMPLE_RANGES_HIGHLIGHTS,
  draw,
  expandRuns,
  highlightsOf,
  sampleData,
} = require("./helpers");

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
    windGusts: values("gust"),
    humidity: values("humidity"),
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
  test("highlights the expected hours with min and max", async ({ page }) => {
    await draw(page, sampleData, SAMPLE_RANGES);
    expect(await highlightsOf(page, 96)).toEqual(
      SAMPLE_RANGES_HIGHLIGHTS,
    );
  });

  test("highlights the expected hours with minimums only", async ({ page }) => {
    await draw(page, sampleData, MIN_ONLY_RANGES);
    expect(await highlightsOf(page, 96)).toEqual(
      MIN_ONLY_RANGES_HIGHLIGHTS,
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
    { metric: "gust", name: "gust", min: 25, max: 35 },
    { metric: "humidity", name: "humidity", min: 60, max: 85 },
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

test.describe("time limits", () => {
  const hoursOfDay = [0, 7, 8, 12, 18, 19, 22];

  for (const { metric, name } of [
    { metric: "temp", name: "temp" },
    { metric: "cloud", name: "cloud" },
    { metric: "precip", name: "rain" },
    { metric: "wind", name: "wind" },
    { metric: "gust", name: "gust" },
    { metric: "humidity", name: "humidity" },
  ]) {
    test(`${metric}: only highlights within its time limits`, async ({
      page,
    }) => {
      const hours = hoursOfDay.map((hour) => ({ hour, [metric]: 50 }));
      const highlightedHours = async (times) => {
        const ranges = { [metric]: { min: 40, max: 60, ...times } };
        const result = await highlightsFor(page, hours, ranges);
        return hoursOfDay.filter((_, i) => result[i] === name);
      };

      // Both limits are inclusive
      expect(
        await highlightedHours({ minTime: "0800", maxTime: "1800" }),
      ).toEqual([8, 12, 18]);
      expect(
        await highlightedHours({ minTime: "0801", maxTime: "1759" }),
      ).toEqual([12]);
      expect(await highlightedHours({ minTime: "0800" })).toEqual([
        8, 12, 18, 19, 22,
      ]);
      expect(await highlightedHours({ maxTime: "1800" })).toEqual([
        0, 7, 8, 12, 18,
      ]);
      // null works the same as leaving a limit out
      expect(
        await highlightedHours({ minTime: "0800", maxTime: null }),
      ).toEqual([8, 12, 18, 19, 22]);
      expect(
        await highlightedHours({ minTime: null, maxTime: "1800" }),
      ).toEqual([0, 7, 8, 12, 18]);
      // Overnight
      expect(
        await highlightedHours({ minTime: "1900", maxTime: "0700" }),
      ).toEqual([0, 7, 19, 22]);
      // There is no default time limit
      expect(await highlightedHours({})).toEqual(hoursOfDay);
      expect(await highlightedHours({ minTime: null, maxTime: null })).toEqual(
        hoursOfDay,
      );
    });
  }

  test("outside its hours, a condition lets the next one show", async ({
    page,
  }) => {
    const hours = [7, 8].map((hour) => ({ hour, precip: 50, wind: 15 }));
    const ranges = {
      precip: { min: 40, minTime: "0800" },
      wind: { min: 12 },
    };
    expect(await highlightsFor(page, hours, ranges)).toEqual(["wind", "rain"]);
  });

  for (const badTime of ["8am", "800", "2400", 800]) {
    test(`rejects an invalid time: ${JSON.stringify(badTime)}`, async ({
      page,
    }) => {
      const ranges = { temp: { min: 70, minTime: badTime } };
      await expect(
        draw(page, buildData([{ temp: 75 }]), ranges),
      ).rejects.toThrow(`Invalid time "${badTime}"`);
    });
  }
});

test.describe("wind gusts and humidity", () => {
  const ranges = { gust: { min: 25 }, humidity: { min: 85 } };
  const data = {
    ...sampleData,
    windGusts: sampleData.windSpeed.map((wind) => wind * 1.5),
    humidity: sampleData.temps.map((temp) => 135 - temp),
  };

  test("match the reference image", async ({ page }) => {
    await draw(page, data, ranges);
    await expect(page.locator("#test-graph canvas")).toHaveScreenshot(
      "gusts-and-humidity.png",
    );
  });

  test("are not shown on graphs that don't highlight them", async ({
    page,
  }) => {
    await draw(page, data, SAMPLE_RANGES);
    await expect(page.locator("#test-graph canvas")).toHaveScreenshot(
      "min-and-max.png",
    );
  });

  test("gusts rank between rain and wind, humidity between cloud and temp", async ({
    page,
  }) => {
    const all = { precip: 50, gust: 30, wind: 15, cloud: 60, humidity: 90 };
    const hours = [
      { ...all, temp: 75 },
      { ...all, temp: 75, precip: 0 },
      { ...all, temp: 75, precip: 0, gust: 0 },
      { ...all, temp: 75, precip: 0, gust: 0, wind: 0 },
      { ...all, temp: 75, precip: 0, gust: 0, wind: 0, cloud: 0 },
      { temp: 75 },
    ];
    expect(
      await highlightsFor(page, hours, { ...SAMPLE_RANGES, ...ranges }),
    ).toEqual(["rain", "gust", "wind", "cloud", "humidity", "temp"]);
  });

  for (const [metric, field] of [
    ["gust", "windGusts"],
    ["humidity", "humidity"],
  ]) {
    test(`${metric}: fails instead of looking clear without data`, async ({
      page,
    }) => {
      await expect(
        draw(page, sampleData, { [metric]: { min: 25 } }),
      ).rejects.toThrow(`Missing ${field} data`);
    });
  }
});

test("a list of ranges highlights values in any of them", async ({ page }) => {
  const hours = [49.9, 50, 50.1, 70, 89.9, 90, 90.1].map((temp) => ({ temp }));
  expect(
    await highlightsFor(page, hours, { temp: [{ max: 50 }, { min: 90 }] }),
  ).toEqual(["temp", "temp", null, null, null, "temp", "temp"]);
  expect(await highlightsFor(page, hours, { temp: [] })).toEqual(
    hours.map(() => null),
  );
});

test("each range in a list has its own time limits", async ({ page }) => {
  const hours = [7, 12].flatMap((hour) => [
    { hour, temp: 40 },
    { hour, temp: 95 },
  ]);
  const temp = [{ max: 50, maxTime: "0800" }, { min: 90, minTime: "0900" }];
  expect(await highlightsFor(page, hours, { temp })).toEqual([
    "temp",
    null,
    null,
    "temp",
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
