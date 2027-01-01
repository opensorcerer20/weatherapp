const path = require("path");
const { pathToFileURL } = require("url");
const sampleData = require("./fixtures/sample-data.json");

const APP_URL = pathToFileURL(path.join(__dirname, "../index_v3.html")).href;

// Written out here, not read from the app, so changing the app's defaults
// doesn't change what these tests expect.
const COLORS = {
  precip: "#4da6ff",
  gust: "#c77dff",
  wind: "#ff6b6b",
  cloud: "#888888",
  humidity: "#2ed9a3",
  temp: "#ebe834",
};

// Turns { precip: { min: 40 }, ... } into a list of rules, in the order given
function toRules(ranges) {
  return Object.entries(ranges).map(([metric, range]) => ({
    metric,
    color: COLORS[metric],
    ...range,
  }));
}

const SAMPLE_RANGES = {
  precip: { min: 30, max: 80 },
  wind: { min: 12, max: 18 },
  cloud: { min: 50, max: 80 },
  temp: { min: 70, max: 90, minTime: "0800", maxTime: "1800" },
};
const SAMPLE_RULES = toRules(SAMPLE_RANGES);
const MIN_ONLY_RULES = toRules({
  precip: { min: 40, max: null },
  wind: { min: 17, max: null },
  cloud: { min: 80, max: null },
  temp: { min: 70, max: null, minTime: "0800", maxTime: "1800" },
});
// No weather value reaches these, so nothing is highlighted.
const NEVER = { min: 1000, max: null };
const NO_MATCH_RULES = toRules({
  precip: NEVER,
  wind: NEVER,
  cloud: NEVER,
  temp: NEVER,
});

// Draws a graph in its own div, separate from the app's own graphs.
async function draw(page, data, rules, id = "test-graph") {
  await page.evaluate(
    ({ data, rules, id }) => {
      if (!document.getElementById(id)) {
        const div = document.createElement("div");
        div.id = id;
        div.className = "weather-graph";
        document.body.appendChild(div);
      }
      drawTemperatureGraph({ divId: `#${id}`, ...data, rules });
    },
    { data, rules, id },
  );
}

// Reads the drawn pixels and returns one entry per hour:
// "rain", "gust", "wind", "cloud", "humidity", "temp", "white", "orange" or null (no highlight).
async function highlightsOf(page, hourCount, id = "test-graph") {
  return page.evaluate(
    ({ hourCount, id }) => {
      // Each highlight color at 20% opacity over the #1e1e1e background
      const colors = {
        rain: [39, 57, 75],
        gust: [64, 49, 75],
        wind: [75, 45, 45],
        cloud: [51, 51, 51],
        humidity: [33, 67, 57],
        temp: [71, 70, 34],
        white: [75, 75, 75],
        orange: [75, 56, 37], // #ff9f43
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

// Expected highlights for the sample data. Hour index 0 is Dec 8, 3am.
const SAMPLE_HIGHLIGHTS = expandRuns(96, [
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
]);
const MIN_ONLY_HIGHLIGHTS = expandRuns(96, [
  ["temp", 5, 15],
  ["temp", 32, 32],
  ["cloud", 33, 38],
  ["temp", 39, 39],
  ["rain", 54, 65],
  ["wind", 80, 87],
]);

module.exports = {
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
};
