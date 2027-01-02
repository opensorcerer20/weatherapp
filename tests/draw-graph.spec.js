const { test, expect } = require("@playwright/test");
const {
  APP_URL,
  SAMPLE_HIGHLIGHTS,
  SAMPLE_SETTINGS,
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

async function highlightsFor(page, hours, rules, times = {}) {
  const data = buildData(hours);
  await draw(page, data, { rules, ...times });
  return (await highlightsOf(page, data.times.length)).slice(0, hours.length);
}

const METRICS = [
  { metric: "temp", name: "temp" },
  { metric: "cloud", name: "cloud" },
  { metric: "precip", name: "rain" },
  { metric: "wind", name: "wind" },
  { metric: "gust", name: "gust" },
  { metric: "humidity", name: "humidity" },
];

test.beforeEach(async ({ page }) => {
  // Never contact the weather service; tests draw their own graphs.
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(APP_URL);
});

// ---------- Tests ----------

test.describe("sample data", () => {
  test("highlights the expected hours", async ({ page }) => {
    await draw(page, sampleData, SAMPLE_SETTINGS);
    expect(await highlightsOf(page, 96)).toEqual(SAMPLE_HIGHLIGHTS);
  });

  test("matches the reference image", async ({ page }) => {
    await draw(page, sampleData, SAMPLE_SETTINGS);
    await expect(page.locator("#test-graph canvas")).toHaveScreenshot(
      "sample-states.png",
    );
  });
});

test.describe("metrics shown", () => {
  const data = {
    ...sampleData,
    windGusts: sampleData.windSpeed.map((wind) => wind * 1.5),
    humidity: sampleData.temps.map((temp) => 135 - temp),
  };

  // Reads which metrics have a line in the plot area, which are in the legend,
  // and whether each side has axis labels
  const drawnOn = (page) =>
    page.evaluate(() => {
      const canvas = document.querySelector("#test-graph canvas");
      const ctx = canvas.getContext("2d");
      const count = (x, y, width, height, isMatch) => {
        const { data } = ctx.getImageData(x, y, width, height);
        let total = 0;
        for (let p = 0; p < data.length; p += 4) {
          if (isMatch(data[p], data[p + 1], data[p + 2])) total++;
        }
        return total;
      };
      const metricsIn = (x, y, width, height, minimum) =>
        Object.keys(GRAPH_COLORS).filter((metric) => {
          const rgb = GRAPH_COLORS[metric]
            .match(/[0-9a-f]{2}/g)
            .map((hex) => parseInt(hex, 16));
          return (
            count(x, y, width, height, (...pixel) =>
              pixel.every((channel, c) => channel === rgb[c]),
            ) >= minimum
          );
        });
      const isLight = (r, g, b) => r > 150 && g > 150 && b > 150;
      return {
        lines: metricsIn(40, 36, 1120, 268, 200),
        legend: metricsIn(40, 334, 1120, 6, 40),
        leftAxis: count(0, 30, 34, 280, isLight) > 0,
        rightAxis: count(1166, 30, 34, 280, isLight) > 0,
      };
    });

  for (const [metrics, leftAxis, rightAxis] of [
    [["temp"], true, false],
    [["cloud"], false, true],
    [["precip"], false, true],
    [["wind"], false, false],
    [["gust"], false, false],
    [["humidity"], false, true],
    [["precip", "gust", "temp"], true, true], // roofing
    [["temp", "cloud", "precip", "wind", "gust", "humidity"], true, true],
    [[], false, false],
  ]) {
    test(`are only those in the rules: ${metrics.join(", ") || "none"}`, async ({
      page,
    }) => {
      // White limits nothing reaches, so shading can't be mistaken for a line
      const rules = metrics.map((metric) => ({
        metric,
        limit: { max: 1000 },
        color: "white",
      }));
      await draw(page, data, { rules });
      const drawn = await drawnOn(page);
      expect(drawn.lines.sort()).toEqual([...metrics].sort());
      expect(drawn.legend.sort()).toEqual([...metrics].sort());
      expect(drawn.leftAxis).toBe(leftAxis);
      expect(drawn.rightAxis).toBe(rightAxis);
    });
  }
});

test.describe("states", () => {
  for (const { metric, name } of METRICS) {
    const at = (value) => ({ hour: 12, [metric]: value });

    test(`${metric}: ideal, marginal, blocked and unknown`, async ({
      page,
    }) => {
      const rules = [
        { metric, ideal: { min: 40, max: 60 }, limit: { min: 30, max: 70 } },
      ];
      // Both ranges include their min and max
      const values = [29.9, 30, 39.9, 40, 50, 60, 60.1, 70, 70.1, null];
      expect(await highlightsFor(page, values.map(at), rules)).toEqual([
        name,
        `${name}?`,
        `${name}?`,
        "ideal",
        "ideal",
        "ideal",
        `${name}?`,
        `${name}?`,
        name,
        "unknown",
      ]);
    });
  }

  const at = (temp) => ({ hour: 12, temp });

  test("without an ideal range, everything within the limit is ideal", async ({
    page,
  }) => {
    const rules = [{ metric: "temp", limit: { min: 30, max: 70 } }];
    expect(
      await highlightsFor(page, [29.9, 30, 70, 70.1].map(at), rules),
    ).toEqual(["temp", "ideal", "ideal", "temp"]);
  });

  test("without a limit, nothing is blocked", async ({ page }) => {
    const rules = [{ metric: "temp", ideal: { min: 30, max: 70 } }];
    expect(
      await highlightsFor(page, [-50, 30, 70, 150].map(at), rules),
    ).toEqual(["temp?", "ideal", "ideal", "temp?"]);
  });

  test("min and max can be left out or null", async ({ page }) => {
    const hours = [20, 35, 50].map(at);
    for (const extra of [{}, { max: null }]) {
      const rules = [
        {
          metric: "temp",
          ideal: { min: 40, ...extra },
          limit: { min: 30, ...extra },
        },
      ];
      expect(await highlightsFor(page, hours, rules)).toEqual([
        "temp",
        "temp?",
        "ideal",
      ]);
    }
    for (const extra of [{}, { min: null }]) {
      const rules = [
        {
          metric: "temp",
          ideal: { max: 30, ...extra },
          limit: { max: 40, ...extra },
        },
      ];
      expect(await highlightsFor(page, hours, rules)).toEqual([
        "ideal",
        "temp?",
        "temp",
      ]);
    }
  });

  test("a missing value is unknown, even when undefined", async ({ page }) => {
    const rules = [{ metric: "temp", ideal: { min: null, max: null } }];
    expect(
      await highlightsFor(page, [at(50), at(null), at(undefined)], rules),
    ).toEqual(["ideal", "unknown", "unknown"]);
  });
});

test.describe("combining rules", () => {
  const rules = [
    { metric: "precip", ideal: { max: 20 }, limit: { max: 40 } },
    { metric: "wind", ideal: { max: 10 }, limit: { max: 15 } },
    { metric: "temp", ideal: { min: 60 }, limit: { min: 50 } },
  ];
  const good = { hour: 12, precip: 0, wind: 5, temp: 70 };

  test("the worst state wins, whatever the rule order", async ({ page }) => {
    const hours = [
      good,
      { ...good, precip: 30 }, // marginal
      { ...good, precip: 30, wind: null }, // marginal and unknown
      { ...good, precip: 30, temp: 40 }, // marginal and blocked
      { ...good, precip: null, temp: 40 }, // unknown and blocked
      { ...good, precip: 30, wind: null, temp: 40 },
    ];
    const expected = ["ideal", "rain?", "unknown", "temp", "temp", "temp"];
    expect(await highlightsFor(page, hours, rules)).toEqual(expected);
    expect(await highlightsFor(page, hours, [...rules].reverse())).toEqual(
      expected,
    );
  });

  test("the first rule listed sets the color when several tie", async ({
    page,
  }) => {
    const hours = [
      { hour: 12, precip: 50, wind: 20, temp: 40 }, // all blocked
      { hour: 12, precip: 30, wind: 12, temp: 55 }, // all marginal
    ];
    expect(await highlightsFor(page, hours, rules)).toEqual(["rain", "rain?"]);
    expect(await highlightsFor(page, hours, [...rules].reverse())).toEqual([
      "temp",
      "temp?",
    ]);
  });

  test("evaluateHour lists every rule that causes the state", async ({
    page,
  }) => {
    const data = buildData([
      good,
      { ...good, precip: 50, wind: 20 },
      { ...good, wind: 12, temp: 55 },
    ]);
    const results = await page.evaluate(
      ({ rules, data }) =>
        [0, 1, 2].map((i) => {
          const { state, causes } = evaluateHour(rules, data, i);
          return [state, causes.map((rule) => rule.metric)];
        }),
      { rules, data },
    );
    expect(results).toEqual([
      ["ideal", ["precip", "wind", "temp"]],
      ["blocked", ["precip", "wind"]],
      ["marginal", ["wind", "temp"]],
    ]);
  });

  test("a metric can have several rules with their own colors", async ({
    page,
  }) => {
    const rules = [
      {
        metric: "temp",
        ideal: { min: 55 },
        limit: { min: 50 },
        color: "white",
      },
      { metric: "temp", ideal: { max: 81 }, limit: { max: 90 } },
    ];
    const hours = [49, 50, 55, 81, 90, 91].map((temp) => ({ temp }));
    expect(await highlightsFor(page, hours, rules)).toEqual([
      "cold",
      "cold?",
      "ideal",
      "ideal",
      "temp?",
      "temp",
    ]);
  });

  test("nothing is shaded without rules", async ({ page }) => {
    expect(await highlightsFor(page, [good], [])).toEqual([null]);
  });
});

test.describe("time limits", () => {
  const rules = [{ metric: "temp", ideal: { min: 60 }, limit: { min: 50 } }];
  const hoursOfDay = [0, 7, 8, 12, 18, 19, 22];

  test("apply to every state", async ({ page }) => {
    const times = { minTime: "0800", maxTime: "1800" };
    for (const [temp, state] of [
      [70, "ideal"],
      [55, "temp?"],
      [40, "temp"],
      [null, "unknown"],
    ]) {
      const hours = [7, 8, 18, 19].map((hour) => ({ hour, temp }));
      expect(await highlightsFor(page, hours, rules, times)).toEqual([
        null,
        state,
        state,
        null,
      ]);
    }
  });

  for (const [times, expected] of [
    [{ minTime: "0800", maxTime: "1800" }, [8, 12, 18]],
    [{ minTime: "0801", maxTime: "1759" }, [12]],
    [{ minTime: "0800" }, [8, 12, 18, 19, 22]],
    [{ maxTime: "1800" }, [0, 7, 8, 12, 18]],
    // null works the same as leaving a limit out
    [{ minTime: "0800", maxTime: null }, [8, 12, 18, 19, 22]],
    [{ minTime: null, maxTime: "1800" }, [0, 7, 8, 12, 18]],
    // Overnight
    [{ minTime: "1900", maxTime: "0700" }, [0, 7, 19, 22]],
    // There is no default time limit
    [{}, hoursOfDay],
    [{ minTime: null, maxTime: null }, hoursOfDay],
  ]) {
    test(`shows ideal hours for ${JSON.stringify(times)}`, async ({ page }) => {
      const hours = hoursOfDay.map((hour) => ({ hour, temp: 70 }));
      const result = await highlightsFor(page, hours, rules, times);
      expect(hoursOfDay.filter((_, i) => result[i] === "ideal")).toEqual(
        expected,
      );
    });
  }

  for (const badTime of ["8am", "800", "2400", 800]) {
    test(`rejects an invalid time: ${JSON.stringify(badTime)}`, async ({
      page,
    }) => {
      for (const option of ["minTime", "maxTime"]) {
        await expect(
          draw(page, buildData([{}]), { rules, [option]: badTime }),
        ).rejects.toThrow(`Invalid time "${badTime}"`);
      }
    });
  }
});

test.describe("rule mistakes", () => {
  const limit = { max: 40 };
  for (const [name, rule, message] of [
    ["unknown metric", { metric: "rain", limit }, 'Unknown metric "rain"'],
    ["no ranges", { metric: "precip" }, "needs an ideal or limit range"],
    [
      "the old format, where min and max marked a problem",
      { metric: "precip", min: 40, color: "blue" },
      'Unknown option "min" in the precip rule',
    ],
    [
      "time limits on a rule",
      { metric: "precip", limit, minTime: "0800" },
      'Unknown option "minTime" in the precip rule',
    ],
    [
      "a misspelled color",
      { metric: "precip", limit, color: "bleu" },
      'Invalid color "bleu"',
    ],
    [
      "an empty color",
      { metric: "precip", limit, color: "" },
      'Invalid color ""',
    ],
  ]) {
    test(`rejects ${name}`, async ({ page }) => {
      await expect(
        draw(page, buildData([{}]), { rules: [rule] }),
      ).rejects.toThrow(message);
    });
  }

  for (const [metric, field] of [
    ["gust", "windGusts"],
    ["humidity", "humidity"],
  ]) {
    test(`rejects a ${metric} rule without ${metric} data`, async ({
      page,
    }) => {
      await expect(
        draw(page, sampleData, { rules: [{ metric, limit }] }),
      ).rejects.toThrow(`Missing ${field} data`);
    });
  }
});

test("accepts any CSS color", async ({ page }) => {
  const colors = ["white", "#fff", "rgb(255, 255, 255)", "hsl(0 0% 100%)"];
  for (const color of colors) {
    const rules = [{ metric: "temp", limit: { min: 50 }, color }];
    expect(await highlightsFor(page, [{ temp: 40 }], rules)).toEqual(["cold"]);
  }
});

test.describe("wind gusts and humidity", () => {
  const data = {
    ...sampleData,
    windGusts: sampleData.windSpeed.map((wind) => wind * 1.5),
    humidity: sampleData.temps.map((temp) => 135 - temp),
  };

  test("match the reference image", async ({ page }) => {
    await draw(page, data, {
      rules: [
        { metric: "gust", ideal: { max: 15 }, limit: { max: 25 } },
        { metric: "humidity", ideal: { max: 76 }, limit: { max: 85 } },
      ],
    });
    await expect(page.locator("#test-graph canvas")).toHaveScreenshot(
      "gusts-and-humidity.png",
    );
  });

  test("are not shown on graphs without rules for them", async ({ page }) => {
    await draw(page, data, SAMPLE_SETTINGS);
    await expect(page.locator("#test-graph canvas")).toHaveScreenshot(
      "sample-states.png",
    );
  });
});

test("redrawing replaces the previous graph", async ({ page }) => {
  await draw(page, sampleData, SAMPLE_SETTINGS);
  await draw(page, sampleData, {});
  await expect(page.locator("#test-graph canvas")).toHaveCount(1);
  expect(await highlightsOf(page, 96)).toEqual(expandRuns(96, []));
});

test("two graphs on one page keep their own highlights", async ({ page }) => {
  const data = buildData([{ temp: 75 }, { temp: 40, wind: 20 }]);
  const temp = { metric: "temp", limit: { min: 50 } };
  const wind = { metric: "wind", limit: { max: 15 } };
  await draw(page, data, { rules: [temp] }, "a");
  await draw(page, data, { rules: [wind] }, "b");
  expect((await highlightsOf(page, 3, "a")).slice(0, 2)).toEqual([
    "ideal",
    "temp",
  ]);
  expect((await highlightsOf(page, 3, "b")).slice(0, 2)).toEqual([
    "ideal",
    "wind",
  ]);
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
      { hour: 12, wind: 20 },
      { hour: 13, wind: 20 },
    ],
    { addBlankHour: false },
  );
  await draw(page, data, { rules: [{ metric: "wind", limit: { max: 15 } }] });
  expect(await highlightsOf(page, 2)).toEqual(["wind", "wind"]);
});
