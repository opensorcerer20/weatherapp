const path = require("path");
const { pathToFileURL } = require("url");
const sampleData = require("./fixtures/sample-data.json");

const APP_URL = pathToFileURL(path.join(__dirname, "../index_v3.html")).href;

// Written out here, not read from the app, so changing the app's defaults
// doesn't change what these tests expect.
const SAMPLE_SETTINGS = {
  minTime: "0800",
  maxTime: "1800",
  rules: [
    { metric: "precip", ideal: { max: 30 }, limit: { max: 80 } },
    { metric: "wind", ideal: { max: 12 }, limit: { max: 18 } },
    { metric: "cloud", ideal: { max: 50 }, limit: { max: 80 } },
    { metric: "temp", ideal: { min: 70, max: 90 }, limit: { min: 50 } },
  ],
};

// Draws a graph in its own div, separate from the app's own graphs.
// settings can have rules, minTime and maxTime.
async function draw(page, data, settings, id = "test-graph") {
  await page.evaluate(
    ({ data, settings, id }) => {
      if (!document.getElementById(id)) {
        const div = document.createElement("div");
        div.id = id;
        div.className = "weather-graph";
        document.body.appendChild(div);
      }
      drawTemperatureGraph({ divId: `#${id}`, ...data, ...settings });
    },
    { data, settings, id },
  );
}

// Reads the drawn pixels and returns one entry per hour:
//   "ideal"     solid yellow
//   "rain"      blocked, solid in the color of the cause: "rain", "gust",
//               "wind", "cloud", "humidity", "temp" or "cold" (white)
//   "rain?"     marginal, striped in the color of the cause
//   "unknown"   hatched in gray
//   null        not shaded
async function highlightsOf(page, hourCount, id = "test-graph") {
  return page.evaluate(
    ({ hourCount, id }) => {
      // Each highlight color at 20% opacity over the #1e1e1e background
      const colors = {
        ideal: [71, 70, 34],
        rain: [39, 57, 75],
        gust: [64, 49, 75],
        wind: [75, 45, 45],
        cloud: [51, 51, 51],
        humidity: [33, 67, 57],
        temp: [75, 56, 37],
        cold: [75, 75, 75],
        unknown: [61, 61, 61],
      };
      const background = [30, 30, 30];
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
        const count = ([r, g, b]) => {
          let total = 0;
          for (let p = 0; p < pixels.length; p += 4) {
            const isMatch =
              Math.abs(pixels[p] - r) <= 2 &&
              Math.abs(pixels[p + 1] - g) <= 2 &&
              Math.abs(pixels[p + 2] - b) <= 2;
            if (isMatch) total++;
          }
          return total;
        };

        // Graph lines crossing the strip only cover some of its pixels
        const empty = count(background);
        const [name, filled] = Object.entries(colors)
          .map(([name, color]) => [name, count(color)])
          .sort((a, b) => b[1] - a[1])[0];
        if (empty + filled < height / 2) {
          throw new Error(`Hour ${i}: unexpected colors`);
        }
        const share = filled / (empty + filled);
        if (share < 0.05) return null;
        if (share > 0.95) return name;
        return name === "unknown" ? "unknown" : `${name}?`;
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
  ["temp", 0, 1],
  ["ideal", 5, 5],
  ["wind?", 6, 10],
  ["ideal", 11, 15],
  ["temp", 22, 26],
  ["temp?", 29, 29],
  ["cloud?", 30, 32],
  ["cloud", 33, 38],
  ["cloud?", 39, 39],
  ["temp", 45, 50],
  ["rain?", 53, 56],
  ["rain", 57, 62],
  ["rain?", 63, 63],
  ["temp", 69, 74],
  ["temp?", 77, 77],
  ["wind?", 78, 79],
  ["wind", 80, 87],
  ["temp", 93, 94], // 95 should be too: see the last-hour known issue
]);

module.exports = {
  APP_URL,
  SAMPLE_HIGHLIGHTS,
  SAMPLE_SETTINGS,
  draw,
  expandRuns,
  highlightsOf,
  sampleData,
};
