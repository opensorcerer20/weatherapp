const { test, expect } = require("@playwright/test");
const {
  APP_URL,
  MIN_ONLY_HIGHLIGHTS,
  MIN_ONLY_RULES,
  NO_MATCH_RULES,
  SAMPLE_HIGHLIGHTS,
  SAMPLE_RANGES,
  SAMPLE_RULES,
  draw,
  expandRuns,
  highlightsOf,
  sampleData,
  toRules,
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

async function highlightsFor(page, hours, rules) {
  const data = buildData(hours);
  await draw(page, data, rules);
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
    await draw(page, sampleData, SAMPLE_RULES);
    expect(await highlightsOf(page, 96)).toEqual(SAMPLE_HIGHLIGHTS);
  });

  test("highlights the expected hours with minimums only", async ({ page }) => {
    await draw(page, sampleData, MIN_ONLY_RULES);
    expect(await highlightsOf(page, 96)).toEqual(MIN_ONLY_HIGHLIGHTS);
  });

  for (const [name, rules] of [
    ["min-and-max", SAMPLE_RULES],
    ["minimums-only", MIN_ONLY_RULES],
    ["no-highlights", NO_MATCH_RULES],
  ]) {
    test(`matches the reference image: ${name}`, async ({ page }) => {
      await draw(page, sampleData, rules);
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
      const rules = toRules({ [metric]: { min, max } });
      expect(await highlightsFor(page, hours, rules)).toEqual([
        null,
        name,
        name,
        name,
        null,
      ]);
    });

    test(`${metric}: null means no limit on that side`, async ({ page }) => {
      const hours = [min - 0.1, min, max, max + 0.1].map(at);
      const noMax = toRules({ [metric]: { min, max: null } });
      const noMin = toRules({ [metric]: { min: null, max } });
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
      const rules = toRules({ [metric]: { min: null, max: null } });
      expect(
        await highlightsFor(page, [at(min), at(null), at(min)], rules),
      ).toEqual([name, null, name]);
    });
  }
});

test.describe("rule order", () => {
  const all = {
    hour: 12,
    precip: 50,
    gust: 30,
    wind: 15,
    cloud: 60,
    humidity: 90,
    temp: 75,
  };
  const ranges = {
    precip: { min: 40, max: 80 },
    gust: { min: 25 },
    wind: { min: 12 },
    cloud: { min: 50 },
    humidity: { min: 85 },
    temp: { min: 70 },
  };

  test("the first matching rule wins", async ({ page }) => {
    const hours = [
      all,
      { ...all, precip: 0 },
      { ...all, precip: 0, gust: 0 },
      { ...all, precip: 0, gust: 0, wind: 0 },
      { ...all, precip: 0, gust: 0, wind: 0, cloud: 0 },
      { hour: 12, temp: 75 },
      { hour: 12 },
      { ...all, precip: 95 }, // above the rain max, so gusts show instead
    ];
    expect(await highlightsFor(page, hours, toRules(ranges))).toEqual([
      "rain",
      "gust",
      "wind",
      "cloud",
      "humidity",
      "temp",
      null,
      "gust",
    ]);
  });

  test("the order comes from the list, not the metric", async ({ page }) => {
    const hours = [all, { ...all, temp: 0 }, { ...all, temp: 0, humidity: 0 }];
    expect(
      await highlightsFor(page, hours, toRules(ranges).reverse()),
    ).toEqual(["temp", "humidity", "cloud"]);
  });

  test("a metric can have several rules with their own colors", async ({
    page,
  }) => {
    const rules = [
      { metric: "temp", max: 50, color: "white" },
      { metric: "temp", min: 90, color: "#ff9f43" },
      { metric: "temp", min: 50, max: 90, color: "#ebe834" },
    ];
    const hours = [32, 50, 50.1, 89.9, 90, 100].map((temp) => ({ temp }));
    // 50 and 90 are in two rules each: the first one wins
    expect(await highlightsFor(page, hours, rules)).toEqual([
      "white",
      "white",
      "temp",
      "temp",
      "orange",
      "orange",
    ]);
    // With the wide rule first, it takes the shared values
    expect(
      await highlightsFor(page, hours, [rules[2], rules[0], rules[1]]),
    ).toEqual(["white", "temp", "temp", "temp", "temp", "orange"]);
  });

  test("each rule has its own time limits", async ({ page }) => {
    const hours = [7, 12].flatMap((hour) => [
      { hour, temp: 40 },
      { hour, temp: 95 },
    ]);
    const rules = [
      { metric: "temp", max: 50, maxTime: "0800", color: "white" },
      { metric: "temp", min: 90, minTime: "0900", color: "#ff9f43" },
    ];
    expect(await highlightsFor(page, hours, rules)).toEqual([
      "white",
      null,
      null,
      "orange",
    ]);
  });

  test("a missing value doesn't fall through to a later rule", async ({
    page,
  }) => {
    const hours = [
      { hour: 12, temp: 75 },
      { hour: 12, temp: 75, precip: null },
      { hour: 12, temp: 75, precip: undefined },
      { hour: 7, temp: 75, precip: null }, // outside the rain rule's hours
    ];
    const rules = toRules({
      precip: { min: 40, minTime: "0800" },
      temp: { min: 70 },
    });
    expect(await highlightsFor(page, hours, rules)).toEqual([
      "temp",
      null,
      null,
      "temp",
    ]);
  });
});

test.describe("colors", () => {
  test("accepts any CSS color", async ({ page }) => {
    const colors = ["white", "#fff", "rgb(255, 255, 255)", "hsl(0 0% 100%)"];
    for (const color of colors) {
      const rules = [{ metric: "temp", min: 70, color }];
      expect(await highlightsFor(page, [{ temp: 75 }], rules)).toEqual([
        "white",
      ]);
    }
  });

  for (const color of ["whiet", "#12", "", undefined]) {
    test(`rejects an invalid color: ${JSON.stringify(color)}`, async ({
      page,
    }) => {
      // Rejected even when no hour matches the rule
      const rules = [{ metric: "temp", min: 1000, color }];
      await expect(
        draw(page, buildData([{ temp: 75 }]), rules),
      ).rejects.toThrow(`Invalid color "${color}"`);
    });
  }
});

test("rejects an unknown metric", async ({ page }) => {
  const rules = [{ metric: "rain", min: 40, color: "white" }];
  await expect(draw(page, buildData([{}]), rules)).rejects.toThrow(
    'Unknown metric "rain"',
  );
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
        const rules = toRules({ [metric]: { min: 40, max: 60, ...times } });
        const result = await highlightsFor(page, hours, rules);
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
    const rules = toRules({
      precip: { min: 40, minTime: "0800" },
      wind: { min: 12 },
    });
    expect(await highlightsFor(page, hours, rules)).toEqual(["wind", "rain"]);
  });

  for (const badTime of ["8am", "800", "2400", 800]) {
    test(`rejects an invalid time: ${JSON.stringify(badTime)}`, async ({
      page,
    }) => {
      const rules = toRules({ temp: { min: 70, minTime: badTime } });
      await expect(
        draw(page, buildData([{ temp: 75 }]), rules),
      ).rejects.toThrow(`Invalid time "${badTime}"`);
    });
  }
});

test.describe("wind gusts and humidity", () => {
  const rules = toRules({ gust: { min: 25 }, humidity: { min: 85 } });
  const data = {
    ...sampleData,
    windGusts: sampleData.windSpeed.map((wind) => wind * 1.5),
    humidity: sampleData.temps.map((temp) => 135 - temp),
  };

  test("match the reference image", async ({ page }) => {
    await draw(page, data, rules);
    await expect(page.locator("#test-graph canvas")).toHaveScreenshot(
      "gusts-and-humidity.png",
    );
  });

  test("are not shown on graphs that don't highlight them", async ({
    page,
  }) => {
    await draw(page, data, SAMPLE_RULES);
    await expect(page.locator("#test-graph canvas")).toHaveScreenshot(
      "min-and-max.png",
    );
  });

  for (const [metric, field] of [
    ["gust", "windGusts"],
    ["humidity", "humidity"],
  ]) {
    test(`${metric}: fails instead of looking clear without data`, async ({
      page,
    }) => {
      await expect(
        draw(page, sampleData, toRules({ [metric]: { min: 25 } })),
      ).rejects.toThrow(`Missing ${field} data`);
    });
  }
});

test("redrawing replaces the previous graph", async ({ page }) => {
  await draw(page, sampleData, SAMPLE_RULES);
  await draw(page, sampleData, []);
  await expect(page.locator("#test-graph canvas")).toHaveCount(1);
  expect(await highlightsOf(page, 96)).toEqual(expandRuns(96, []));
});

test("two graphs on one page keep their own highlights", async ({ page }) => {
  const data = buildData([{ temp: 75 }, { wind: 15 }]);
  await draw(page, data, toRules({ temp: SAMPLE_RANGES.temp }), "a");
  await draw(page, data, toRules({ wind: SAMPLE_RANGES.wind }), "b");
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
  await draw(page, data, SAMPLE_RULES);
  expect(await highlightsOf(page, 2)).toEqual(["wind", "wind"]);
});
