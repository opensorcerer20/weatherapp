// Cookie helper functions with localStorage fallback
function setCookie(name, value, days = 365) {
  const date = new Date();
  date.setTime(date.getTime() + days * 24 * 60 * 60 * 1000);
  const expires = "expires=" + date.toUTCString();
  document.cookie = name + "=" + value + ";" + expires + ";path=/";

  // Fallback to localStorage (works with file:// protocol)
  try {
    localStorage.setItem(name, value);
    console.log(`Saved ${name} = ${value}`);
  } catch (e) {
    console.error("Error saving to localStorage:", e);
  }
}

function getCookie(name) {
  // Try cookie first
  const nameEQ = name + "=";
  const ca = document.cookie.split(";");
  for (let i = 0; i < ca.length; i++) {
    let c = ca[i];
    while (c.charAt(0) === " ") c = c.substring(1, c.length);
    if (c.indexOf(nameEQ) === 0) {
      const value = c.substring(nameEQ.length, c.length);
      console.log(`Loaded ${name} = ${value} from cookie`);
      return value;
    }
  }

  // Fallback to localStorage
  try {
    const value = localStorage.getItem(name);
    if (value !== null) {
      console.log(`Loaded ${name} = ${value} from localStorage`);
    }
    return value;
  } catch (e) {
    console.error("Error reading from localStorage:", e);
    return null;
  }
}

// Constants
let DEFAULT_LOCATION = { lat: 30.27, lon: -97.74 };
let LOCATION = DEFAULT_LOCATION;
let apiCallCount = 0;

function incrementApiCounter() {
  apiCallCount++;
  document.getElementById("api-counter").textContent =
    `API Calls: ${apiCallCount}`;
}

const DAYS_OF_WEEK = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const DAYS_OF_WEEK_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const GRAPH_COLORS = {
  temp: "#ebe834",
  cloud: "#888888",
  precip: "#4da6ff",
  wind: "#ff6b6b",
  gust: "#c77dff",
  humidity: "#2ed9a3",
};

const IDEAL_COLOR = "#ebe834";
const UNKNOWN_COLOR = "#bbbbbb";

// Hours of live weather shown on each graph
const LIVE_GRAPH_HOURS = 96;

// Metrics a rule can use. field is the name of the metric's data, and color is
// the default highlight for hours that are marginal or blocked because of it.
const METRICS = {
  temp: {
    label: "Temperature",
    unit: "°F",
    field: "temps",
    color: "#ff9f43", // not the line's yellow, which marks ideal hours
  },
  cloud: {
    label: "Clouds",
    unit: "%",
    field: "cloudCover",
    color: GRAPH_COLORS.cloud,
  },
  precip: {
    label: "Rain",
    unit: "%",
    field: "precipProb",
    color: GRAPH_COLORS.precip,
  },
  wind: {
    label: "Wind",
    unit: " mph",
    field: "windSpeed",
    color: GRAPH_COLORS.wind,
  },
  gust: {
    label: "Wind gusts",
    unit: " mph",
    field: "windGusts",
    color: GRAPH_COLORS.gust,
  },
  humidity: {
    label: "Humidity",
    unit: "%",
    field: "humidity",
    color: GRAPH_COLORS.humidity,
  },
};

// True when min <= value <= max. A null or omitted min or max means no limit on
// that side.
function isInRange(value, { min = null, max = null }) {
  return (min === null || value >= min) && (max === null || value <= max);
}

const TIME_FORMAT = /^([01]\d|2[0-3])[0-5]\d$/; // "0000" to "2359"

// True when time is from minTime to maxTime, inclusive. All are 24-hour strings
// such as "0800". A null or omitted limit means no limit on that side. When
// minTime is later than maxTime the range runs overnight, e.g. "2000" to "0600".
function isInTimeRange(time, { minTime = null, maxTime = null }) {
  const afterMin = minTime === null || time >= minTime;
  const beforeMax = maxTime === null || time <= maxTime;
  const isOvernight = minTime !== null && maxTime !== null && minTime > maxTime;
  return isOvernight ? afterMin || beforeMax : afterMin && beforeMax;
}

function checkTimes({ minTime = null, maxTime = null }) {
  for (const limit of [minTime, maxTime]) {
    if (limit !== null && !TIME_FORMAT.test(limit)) {
      throw new Error(`Invalid time "${limit}": use 24-hour "HHMM"`);
    }
  }
}

// Metrics a rule can use
const EXPECTED_METRICS = Object.keys(METRICS);

// Returns the rules with an expected metric, and logs a warning for each of the
// others. name says which graph the rules belong to.
function skipUnknownMetrics(rules, name) {
  return rules.filter(({ metric }) => {
    if (EXPECTED_METRICS.includes(metric)) return true;
    console.warn(
      `Skipped a rule in "${name}": unknown metric "${metric}". ` +
        `Expected one of: ${EXPECTED_METRICS.join(", ")}`,
    );
    return false;
  });
}

const RULE_OPTIONS = ["metric", "ideal", "limit", "color"];

// Throws an error for any other mistake in a rule
function checkRule(rule, data) {
  const { metric, ideal, limit } = rule;
  for (const option of Object.keys(rule)) {
    if (!RULE_OPTIONS.includes(option)) {
      throw new Error(`Unknown option "${option}" in the ${metric} rule`);
    }
  }
  if (!ideal && !limit) {
    throw new Error(`The ${metric} rule needs an ideal or limit range`);
  }
  if (!CSS.supports("color", ruleColor(rule))) {
    throw new Error(`Invalid color "${rule.color}"`);
  }
  const { field } = METRICS[metric];
  if (!data[field]) throw new Error(`Missing ${field} data`);
}

function ruleColor({ metric, color }) {
  return color ?? METRICS[metric].color;
}

// States from worst to best
const STATES = ["blocked", "unknown", "marginal", "ideal"];

// Without a limit, a value is never blocked. Without an ideal range, everything
// within the limit is ideal.
function evaluateRule({ ideal, limit }, value) {
  if (value == null) return "unknown";
  if (limit && !isInRange(value, limit)) return "blocked";
  if (ideal && !isInRange(value, ideal)) return "marginal";
  return "ideal";
}

// Checks every rule for hour i. The hour's state is its worst rule's state, and
// causes are the rules in that state, in the order they were listed.
// Returns null when there are no rules.
function evaluateHour(rules, data, i) {
  if (rules.length === 0) return null;
  const results = rules.map((rule) =>
    evaluateRule(rule, data[METRICS[rule.metric].field][i]),
  );
  const state = STATES.find((state) => results.includes(state));
  return { state, causes: rules.filter((_, r) => results[r] === state) };
}

// Utility function to format date for API
function formatDateForAPI(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  return `${year}-${month}-${day}T${hour}:00`;
}

// Function to update weather data for new location
function updateLocation(lat, lon) {
  // Only clear cache if location has changed
  const locationChanged = LOCATION.lat !== lat || LOCATION.lon !== lon;

  LOCATION = { lat, lon };

  // Save latitude and longitude to cookies
  setCookie("latitude", lat);
  setCookie("longitude", lon);

  if (locationChanged) {
    weatherCache.clear();
  }

  drawLiveGraphs(lat, lon);
}

// Cache for weather data with 15-minute expiration using localStorage
// v1 and v2 use "weatherCache", which doesn't have all the data v3 needs
const WEATHER_CACHE_KEY = "weatherCacheV3";
const weatherCache = {
  _loadFromStorage() {
    try {
      const cached = localStorage.getItem(WEATHER_CACHE_KEY);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (e) {
      console.error("Error loading cache from localStorage:", e);
    }
    return {
      forecastData: null,
      temperatureData: null,
      timestamp: null,
      location: null,
    };
  },
  _saveToStorage(data) {
    try {
      localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(data));
    } catch (e) {
      console.error("Error saving cache to localStorage:", e);
    }
  },
  isValid(lat, lon) {
    const cached = this._loadFromStorage();
    if (!cached.timestamp || !cached.location) {
      console.log("Cache invalid: No timestamp or location");
      return false;
    }
    const now = Date.now();
    const fifteenMinutes = 15 * 60 * 1000;
    const timeValid = now - cached.timestamp < fifteenMinutes;

    // Use Number() to ensure proper comparison and round to avoid floating point issues
    const latMatch = Math.abs(Number(cached.location.lat) - Number(lat)) < 0.01;
    const lonMatch = Math.abs(Number(cached.location.lon) - Number(lon)) < 0.01;
    const locationMatch = latMatch && lonMatch;

    if (!timeValid) {
      console.log(
        `Cache expired (${Math.round(
          (now - cached.timestamp) / 1000 / 60,
        )} minutes old)`,
      );
    }
    if (!locationMatch) {
      console.log(
        `Location mismatch: cached (${cached.location.lat}, ${cached.location.lon}) vs requested (${lat}, ${lon})`,
      );
    }
    if (timeValid && locationMatch) {
      console.log(
        `Cache is valid (${Math.round(
          (fifteenMinutes - (now - cached.timestamp)) / 1000 / 60,
        )} minutes remaining)`,
      );
    }

    return timeValid && locationMatch;
  },
  setForecast(data, lat, lon) {
    const cached = this._loadFromStorage();
    // Always update location and timestamp when saving new data
    cached.location = { lat, lon };
    cached.timestamp = Date.now();
    cached.forecastData = data;
    this._saveToStorage(cached);
    console.log("Forecast data cached with new timestamp");
  },
  setTemperature(data, lat, lon) {
    const cached = this._loadFromStorage();
    // Always update location and timestamp when saving new data
    cached.location = { lat, lon };
    cached.timestamp = Date.now();
    cached.temperatureData = data;
    this._saveToStorage(cached);
    console.log("Temperature data cached with new timestamp");
  },
  getForecast(lat, lon) {
    if (!this.isValid(lat, lon)) {
      // Clear expired cache as a safeguard
      const cached = this._loadFromStorage();
      if (cached.timestamp) {
        console.log("Clearing expired/invalid cache");
        this.clear();
      }
      return null;
    }
    const cached = this._loadFromStorage();
    return cached.forecastData;
  },
  getTemperature(lat, lon) {
    if (!this.isValid(lat, lon)) {
      // Clear expired cache as a safeguard
      const cached = this._loadFromStorage();
      if (cached.timestamp) {
        console.log("Clearing expired/invalid cache");
        this.clear();
      }
      return null;
    }
    const cached = this._loadFromStorage();
    return cached.temperatureData;
  },
  clear() {
    this._saveToStorage({
      forecastData: null,
      temperatureData: null,
      timestamp: null,
      location: null,
    });
    console.log("Weather cache cleared");
  },
};

const directions = {
  N: [337.5, 22.5],
  NE: [22.5, 67.5],
  E: [67.5, 112.5],
  SE: [112.5, 157.5],
  S: [157.5, 202.5],
  SW: [202.5, 247.5],
  W: [247.5, 292.5],
  NW: [292.5, 337.5],
};

function degreeToDirection(degrees) {
  for (direction in directions) {
    if (
      (direction === "N" && degrees > directions[direction][0]) ||
      degrees <= directions[direction][1]
    ) {
      return direction;
    } else if (
      direction !== "N" &&
      degrees > directions[direction][0] &&
      degrees <= directions[direction][1]
    ) {
      return direction;
    }
  }
  throw new Error("could not determine direction");
}

// "0800" -> "8am", "1830" -> "6:30pm"
function formatTime(time) {
  if (!TIME_FORMAT.test(time)) return time;
  const hour = Number(time.slice(0, 2));
  const minutes = time.slice(2);
  return `${hour % 12 || 12}${minutes === "00" ? "" : `:${minutes}`}${hour < 12 ? "am" : "pm"}`;
}

function describeValues({ min = null, max = null }, unit) {
  if (min !== null && max !== null) return `${min} to ${max}${unit}`;
  if (min !== null) return `${min}${unit} or more`;
  if (max !== null) return `${max}${unit} or less`;
  return "any value";
}

function describeTimes({ minTime, maxTime }) {
  if (minTime && maxTime) {
    return `${formatTime(minTime)} to ${formatTime(maxTime)}`;
  }
  if (minTime) return `from ${formatTime(minTime)}`;
  if (maxTime) return `until ${formatTime(maxTime)}`;
  return "any time";
}

// Builds the table of rules shown below a graph's title, one rule per row
function createRuleTable({ rules = [], minTime, maxTime }) {
  const table = document.createElement("table");
  table.className = "highlight-settings";
  if (rules.length === 0) {
    table.createCaption().textContent = "No highlights";
    return table;
  }

  const headings = table.createTHead().insertRow();
  for (const text of ["", "Condition", "Ideal", "Limit"]) {
    const heading = document.createElement(text ? "th" : "td");
    heading.textContent = text;
    headings.append(heading);
  }

  const body = table.createTBody();
  const addRow = (color, ...texts) => {
    const row = body.insertRow();
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.color = color;
    row.insertCell().append(swatch);
    texts.forEach((text) => {
      row.insertCell().textContent = text;
    });
    return row;
  };
  rules.forEach((rule) => {
    const { metric, ideal, limit } = rule;
    const { label, unit } = METRICS[metric];
    addRow(
      ruleColor(rule),
      label,
      ideal ? describeValues(ideal, unit) : "–",
      limit ? describeValues(limit, unit) : "–",
    );
  });
  addRow(IDEAL_COLOR, "All ideal").lastElementChild.colSpan = 3;

  // No color for the last row, which applies to all of the shading
  const hours = body.insertRow();
  hours.insertCell();
  hours.insertCell().textContent = "Hours";
  const times = hours.insertCell();
  times.textContent = describeTimes({ minTime, maxTime });
  times.colSpan = 2;
  return table;
}

// Graphs on the page, set by createWeatherGraphs
let weatherGraphs = [];
// Goes up with each live redraw, so a slow, outdated response can be ignored
let latestLiveDraw = 0;

/*
  Builds one graph per item inside #weather-graphs, with its title and rules
  above it. Called from the HTML:

    createWeatherGraphs([
      {
        title: "Cycling",
        data: "live", // or an object with the same fields as sampleData
        minTime: "0800",
        maxTime: "1800",
        rules: [
          { metric: "precip", limit: { max: 40 } },
          { metric: "temp", ideal: { min: 75, max: 95 }, limit: { min: 70 } },
        ],
      },
    ]);

  Every rule is checked for every hour, and the worst state wins:

    blocked   a value is outside its limit: solid, in the rule's color
    unknown   a value is missing: gray hatching
    marginal  a value is within its limit but not ideal: striped, in the rule's
              color
    ideal     every value is in its ideal range: yellow

  When several rules cause the state, the first one listed sets the color.

  Hours are only shaded from minTime to maxTime (24-hour "HHMM", both optional).

  Rule options:
    metric  temp (°F), cloud (%), precip (% probability), wind (mph),
            gust (mph) or humidity (%). Can be used in more than one rule.
    ideal   { min, max }, the best values. Without it, everything within the
            limit is ideal.
    limit   { min, max }, the acceptable values. Without it, the rule never
            blocks an hour.
    color   optional, any CSS color

  A rule needs ideal, limit or both. min and max are inclusive and optional.
  A rule with an unknown metric is skipped, with a warning in the console.

  Only metrics with a rule are drawn: their lines, legend entries and axis labels.

  An optional note is shown below the rules.

  Graphs with their own data are drawn right away. Live graphs are drawn by
  drawLiveGraphs, which runs when the page loads, when the location changes and
  every hour.
*/
function createWeatherGraphs(graphs) {
  const container = document.querySelector("#weather-graphs");
  container.replaceChildren();
  latestLiveDraw++; // ignore responses meant for the previous graphs

  weatherGraphs = graphs.map((item, i) => {
    const rules = skipUnknownMetrics(item.rules ?? [], item.title);
    const graph = { ...item, rules };

    const title = document.createElement("h2");
    title.textContent = graph.title;

    const div = document.createElement("div");
    div.id = `weather-graph-${i + 1}`;
    div.className = "weather-graph";

    container.append(title, createRuleTable(graph));
    if (graph.note) {
      const note = document.createElement("p");
      note.className = "graph-note";
      note.textContent = graph.note;
      container.append(note);
    }
    const skipped = (item.rules ?? []).filter((rule) => !rules.includes(rule));
    if (skipped.length > 0) {
      const names = new Set(skipped.map(({ metric }) => String(metric)));
      const note = document.createElement("p");
      note.className = "graph-note unknown-metrics";
      note.textContent = `Unknown metrics skipped: ${[...names].join(", ")}`;
      container.append(note);
    }
    container.append(div);
    return { ...graph, divId: `#${div.id}` };
  });

  weatherGraphs
    .filter((graph) => graph.data !== "live")
    .forEach((graph) => drawGraph(graph, graph.data));
}

function showGraphMessage(graph, message) {
  document.querySelector(graph.divId).textContent = message;
}

// Draws one graph. An error in one graph doesn't affect the others.
function drawGraph(graph, data) {
  try {
    // Clear any earlier message
    document.querySelector(graph.divId).replaceChildren();
    drawTemperatureGraph({
      divId: graph.divId,
      ...data,
      rules: graph.rules,
      minTime: graph.minTime,
      maxTime: graph.maxTime,
    });
  } catch (error) {
    console.error(`Error drawing graph "${graph.title}":`, error);
    showGraphMessage(graph, "Error loading graph");
  }
}

// Gets the weather once and draws every live graph with it
async function drawLiveGraphs(latitude, longitude) {
  const liveGraphs = weatherGraphs.filter((graph) => graph.data === "live");
  if (liveGraphs.length === 0) return;

  const thisDraw = ++latestLiveDraw;
  let data;
  try {
    const forecast = await fetchWeather(latitude, longitude);
    data = selectUpcomingHours(forecast, LIVE_GRAPH_HOURS);
  } catch (error) {
    if (thisDraw !== latestLiveDraw) return;
    console.error("Error loading live weather:", error);
    liveGraphs.forEach((graph) =>
      showGraphMessage(graph, "Error loading graph"),
    );
    return;
  }

  if (thisDraw !== latestLiveDraw) return;
  liveGraphs.forEach((graph) => {
    if (data) drawGraph(graph, data);
    else showGraphMessage(graph, "Graph data not available");
  });
}

// Returns the Open-Meteo forecast, from the cache when possible
async function fetchWeather(latitude, longitude) {
  const cachedData = weatherCache.getTemperature(latitude, longitude);
  if (cachedData) {
    console.log("Using cached temperature data");
    return cachedData;
  }

  console.log("Fetching fresh temperature data");
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&hourly=temperature_2m,cloud_cover,precipitation_probability,wind_speed_10m,wind_gusts_10m,relative_humidity_2m&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America/Chicago`;

  incrementApiCounter();
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Weather service returned status ${response.status}`);
  }
  const data = await response.json();
  weatherCache.setTemperature(data, latitude, longitude);
  return data;
}

// Picks the given number of hours starting from the next hour, in the format
// drawTemperatureGraph expects. Returns null if the forecast doesn't cover them.
function selectUpcomingHours({ hourly }, hours) {
  const nextHour = new Date();
  nextHour.setHours(nextHour.getHours() + 1, 0, 0, 0);

  const start = hourly.time.indexOf(formatDateForAPI(nextHour));
  const end = start + hours;
  if (start === -1 || end > hourly.time.length) return null;

  return {
    times: hourly.time.slice(start, end),
    temps: hourly.temperature_2m.slice(start, end),
    cloudCover: hourly.cloud_cover.slice(start, end),
    precipProb: hourly.precipitation_probability.slice(start, end),
    windSpeed: hourly.wind_speed_10m.slice(start, end),
    windGusts: hourly.wind_gusts_10m.slice(start, end),
    humidity: hourly.relative_humidity_2m.slice(start, end),
  };
}

// Makes a repeating 8x8 pixel fill. isFilled(x, y) says which pixels to color.
function createPattern(ctx, color, isFilled) {
  const size = 8;
  const tile = document.createElement("canvas");
  tile.width = size;
  tile.height = size;
  const tileCtx = tile.getContext("2d");
  tileCtx.fillStyle = color;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      if (isFilled(x, y)) tileCtx.fillRect(x, y, 1, 1);
    }
  }
  return ctx.createPattern(tile, "repeat");
}

// Returns the fill for an evaluated hour
function stateFill(ctx, { state, causes }) {
  if (state === "ideal") return IDEAL_COLOR;
  if (state === "unknown") {
    return createPattern(
      ctx,
      UNKNOWN_COLOR,
      (x, y) => (x + y) % 8 < 2 || (x - y + 8) % 8 < 2,
    );
  }
  const color = ruleColor(causes[0]);
  if (state === "blocked") return color;
  return createPattern(ctx, color, (x, y) => (x + y) % 8 < 4);
}

function drawTemperatureGraph({
  divId,
  times,
  temps,
  cloudCover,
  precipProb,
  windSpeed,
  windGusts,
  humidity,
  rules = [],
  minTime,
  maxTime,
}) {
  const data = {
    times,
    temps,
    cloudCover,
    precipProb,
    windSpeed,
    windGusts,
    humidity,
  };
  checkTimes({ minTime, maxTime });
  rules = skipUnknownMetrics(rules, divId);
  rules.forEach((rule) => checkRule(rule, data));

  const isShown = (metric) => rules.some((rule) => rule.metric === metric);
  // Top of the graph for wind speed and gusts, in mph
  const windScaleMax = isShown("gust") ? 40 : 20;

  const graphContainer = document.querySelector(divId);

  // Remove the previous canvas before redrawing
  const existingCanvas = graphContainer.querySelector("canvas");
  if (existingCanvas) {
    existingCanvas.remove();
  }

  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 400;
  graphContainer.insertBefore(canvas, graphContainer.firstChild);

  const ctx = canvas.getContext("2d");
  const padding = 40;
  const graphWidth = canvas.width - 2 * padding;
  const graphHeight = canvas.height - 2 * padding - 60; // Extra space for legend
  const dataPoints = temps.length;

  // Find min and max temps for scaling
  const minTemp = Math.floor(Math.min(...temps) - 5);
  const maxTemp = Math.ceil(Math.max(...temps) + 5);
  const tempRange = maxTemp - minTemp;

  // Clear canvas
  ctx.fillStyle = "#1e1e1e";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Draw grid lines and temperature labels
  ctx.strokeStyle = "#444";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 5; i++) {
    const y = padding + (graphHeight / 5) * i;
    ctx.beginPath();
    ctx.moveTo(padding, y);
    ctx.lineTo(canvas.width - padding, y);
    ctx.stroke();

    // Temperature labels (left side)
    if (!isShown("temp")) continue;
    const temp = maxTemp - (tempRange / 5) * i;
    ctx.fillStyle = "#eeeeee";
    ctx.font = "12px Arial";
    ctx.textAlign = "right";
    ctx.fillText(Math.round(temp) + "\u00b0F", padding - 5, y + 4);
  }

  // Draw percentage labels (right side)
  const hasPercentages = ["cloud", "precip", "humidity"].some(isShown);
  ctx.textAlign = "left";
  for (let i = 0; i <= 5 && hasPercentages; i++) {
    const y = padding + (graphHeight / 5) * i;
    const percent = 100 - (100 / 5) * i;
    ctx.fillStyle = "#eeeeee";
    ctx.fillText(Math.round(percent) + "%", canvas.width - padding + 5, y + 4);
  }

  // Shade each hour by its state
  ctx.globalAlpha = 0.2;
  temps.forEach((_, i) => {
    const result = evaluateHour(rules, data, i);
    if (!result) return;
    const time = times[i].slice(11, 16).replace(":", ""); // "0800"
    if (!isInTimeRange(time, { minTime, maxTime })) return;

    const x = padding + (graphWidth / (dataPoints - 1)) * i;
    const width = i < dataPoints - 1 ? graphWidth / (dataPoints - 1) : 0;
    ctx.fillStyle = stateFill(ctx, result);
    ctx.fillRect(x - width / 2, padding, width, graphHeight);
  });
  ctx.globalAlpha = 1;

  // Draw vertical grid lines at midnight, 6am, 12pm, and 6pm
  ctx.strokeStyle = "#195117ff";
  ctx.lineWidth = 1;
  for (let i = 0; i < dataPoints; i++) {
    const time = new Date(times[i]);
    const hour = time.getHours();
    if (hour === 0 || hour === 6 || hour === 12 || hour === 18) {
      if (hour === 0) ctx.lineWidth = 3;
      else ctx.lineWidth = 1;
      const x = padding + (graphWidth / (dataPoints - 1)) * i;
      ctx.beginPath();
      ctx.moveTo(x, padding);
      ctx.lineTo(x, padding + graphHeight);
      ctx.stroke();
    }
  }

  // Helper function to draw lines
  function drawLine(data, color, scaleFunction) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    data.forEach((value, i) => {
      const x = padding + (graphWidth / (dataPoints - 1)) * i;
      const y = scaleFunction(value);
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();
  }

  const windScale = (wind) =>
    padding +
    graphHeight -
    (Math.min(wind, windScaleMax) / windScaleMax) * graphHeight;

  const percentScale = (percent) =>
    padding + graphHeight - (percent / 100) * graphHeight;

  // Lines for the metrics in the rules
  const lineConfigs = [
    { metric: "cloud", data: cloudCover, scale: percentScale },
    { metric: "precip", data: precipProb, scale: percentScale },
    {
      metric: "temp",
      data: temps,
      scale: (temp) =>
        padding + graphHeight - ((temp - minTemp) / tempRange) * graphHeight,
    },
    { metric: "wind", data: windSpeed, scale: windScale },
    { metric: "gust", data: windGusts, scale: windScale },
    { metric: "humidity", data: humidity, scale: percentScale },
  ].filter(({ metric }) => isShown(metric));

  lineConfigs.forEach((cfg) => {
    drawLine(cfg.data, GRAPH_COLORS[cfg.metric], cfg.scale);
  });

  // Helper function to draw points at specified hours
  function drawPointsAtHours(data, color, scaleFunction) {
    ctx.fillStyle = color;
    data.forEach((value, i) => {
      const time = new Date(times[i]);
      const hour = time.getHours();
      if (hour % 3 === 0) {
        const x = padding + (graphWidth / (dataPoints - 1)) * i;
        const y = scaleFunction(value);
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, 2 * Math.PI);
        ctx.fill();
      }
    });
  }

  // Points at 3-hour intervals on the same lines
  lineConfigs.forEach((cfg) => {
    drawPointsAtHours(cfg.data, GRAPH_COLORS[cfg.metric], cfg.scale);
  });

  // Draw time labels at midnight, 6am, 12pm, and 6pm
  temps.forEach((temp, i) => {
    const time = new Date(times[i]);
    const hour = time.getHours();
    if (hour === 0 || hour === 6 || hour === 12 || hour === 18) {
      const x = padding + (graphWidth / (dataPoints - 1)) * i;
      const day = time.getDate();
      const label =
        hour === 0
          ? "12am"
          : hour < 12
            ? hour + "am"
            : hour === 12
              ? "12pm"
              : hour - 12 + "pm";
      ctx.fillStyle = "#eeeeee";
      ctx.font = "10px Arial";
      ctx.textAlign = "center";
      ctx.fillText(label, x, padding + graphHeight + 15);
      // Add day marker at midnight
      if (hour === 0) {
        const dayName = DAYS_OF_WEEK_SHORT[time.getDay()];
        ctx.fillText(dayName, x, padding + graphHeight + 28);
      }
    }
  });

  // Draw legend
  const legendY = padding + graphHeight + 35;
  const hasGusts = isShown("gust");
  const windLabel = hasGusts ? ` (0-${windScaleMax} mph)` : "";
  const legendItems = [
    { metric: "temp", label: "Temperature" },
    { metric: "cloud", label: "Cloud Cover" },
    { metric: "precip", label: "Precipitation %" },
    { metric: "wind", label: `Wind Speed${windLabel}` },
    { metric: "gust", label: `Wind Gusts${windLabel}` },
    { metric: "humidity", label: "Humidity" },
  ].filter(({ metric }) => isShown(metric));
  const legendSpacing = hasGusts ? 180 : 150; // room for the longer labels

  ctx.font = "12px Arial";
  ctx.textAlign = "left";
  legendItems.forEach((item, i) => {
    const x = padding + legendSpacing * i;
    ctx.fillStyle = GRAPH_COLORS[item.metric];
    ctx.fillRect(x, legendY, 20, 3);
    ctx.fillStyle = "#eeeeee";
    ctx.fillText(item.label, x + 25, legendY + 4);
  });
}

window.addEventListener("DOMContentLoaded", () => {
  // Load saved values from cookies
  const savedLat = getCookie("latitude");
  const savedLon = getCookie("longitude");

  // Update input fields with saved values if they exist
  if (savedLat !== null) {
    document.getElementById("latitude").value = savedLat;
    LOCATION.lat = parseFloat(savedLat);
  }
  if (savedLon !== null) {
    document.getElementById("longitude").value = savedLon;
    LOCATION.lon = parseFloat(savedLon);
  }

  drawLiveGraphs(LOCATION.lat, LOCATION.lon);

  // Add event listener for location update
  const submitButton = document.getElementById("submit-location");
  submitButton.addEventListener("click", () => {
    const lat = parseFloat(document.getElementById("latitude").value);
    const lon = parseFloat(document.getElementById("longitude").value);

    if (
      !isNaN(lat) &&
      !isNaN(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      updateLocation(lat, lon);
    } else {
      alert(
        "Please enter valid latitude (-90 to 90) and longitude (-180 to 180)",
      );
    }
  });

  // Refresh graph data every 60 minutes
  setInterval(
    () => {
      const currentLat = parseFloat(document.getElementById("latitude").value);
      const currentLon = parseFloat(document.getElementById("longitude").value);

      // Clear cache to force fresh data
      weatherCache.clear();

      // Refresh live graphs with current values
      drawLiveGraphs(currentLat, currentLon);
    },
    60 * 60 * 1000,
  );
});

const sampleData = {
  times: [
    "2025-12-08T03:00",
    "2025-12-08T04:00",
    "2025-12-08T05:00",
    "2025-12-08T06:00",
    "2025-12-08T07:00",
    "2025-12-08T08:00",
    "2025-12-08T09:00",
    "2025-12-08T10:00",
    "2025-12-08T11:00",
    "2025-12-08T12:00",
    "2025-12-08T13:00",
    "2025-12-08T14:00",
    "2025-12-08T15:00",
    "2025-12-08T16:00",
    "2025-12-08T17:00",
    "2025-12-08T18:00",
    "2025-12-08T19:00",
    "2025-12-08T20:00",
    "2025-12-08T21:00",
    "2025-12-08T22:00",
    "2025-12-08T23:00",
    "2025-12-09T00:00",
    "2025-12-09T01:00",
    "2025-12-09T02:00",
    "2025-12-09T03:00",
    "2025-12-09T04:00",
    "2025-12-09T05:00",
    "2025-12-09T06:00",
    "2025-12-09T07:00",
    "2025-12-09T08:00",
    "2025-12-09T09:00",
    "2025-12-09T10:00",
    "2025-12-09T11:00",
    "2025-12-09T12:00",
    "2025-12-09T13:00",
    "2025-12-09T14:00",
    "2025-12-09T15:00",
    "2025-12-09T16:00",
    "2025-12-09T17:00",
    "2025-12-09T18:00",
    "2025-12-09T19:00",
    "2025-12-09T20:00",
    "2025-12-09T21:00",
    "2025-12-09T22:00",
    "2025-12-09T23:00",
    "2025-12-10T00:00",
    "2025-12-10T01:00",
    "2025-12-10T02:00",
    "2025-12-10T03:00",
    "2025-12-10T04:00",
    "2025-12-10T05:00",
    "2025-12-10T06:00",
    "2025-12-10T07:00",
    "2025-12-10T08:00",
    "2025-12-10T09:00",
    "2025-12-10T10:00",
    "2025-12-10T11:00",
    "2025-12-10T12:00",
    "2025-12-10T13:00",
    "2025-12-10T14:00",
    "2025-12-10T15:00",
    "2025-12-10T16:00",
    "2025-12-10T17:00",
    "2025-12-10T18:00",
    "2025-12-10T19:00",
    "2025-12-10T20:00",
    "2025-12-10T21:00",
    "2025-12-10T22:00",
    "2025-12-10T23:00",
    "2025-12-11T00:00",
    "2025-12-11T01:00",
    "2025-12-11T02:00",
    "2025-12-11T03:00",
    "2025-12-11T04:00",
    "2025-12-11T05:00",
    "2025-12-11T06:00",
    "2025-12-11T07:00",
    "2025-12-11T08:00",
    "2025-12-11T09:00",
    "2025-12-11T10:00",
    "2025-12-11T11:00",
    "2025-12-11T12:00",
    "2025-12-11T13:00",
    "2025-12-11T14:00",
    "2025-12-11T15:00",
    "2025-12-11T16:00",
    "2025-12-11T17:00",
    "2025-12-11T18:00",
    "2025-12-11T19:00",
    "2025-12-11T20:00",
    "2025-12-11T21:00",
    "2025-12-11T22:00",
    "2025-12-11T23:00",
    "2025-12-12T00:00",
    "2025-12-12T01:00",
    "2025-12-12T02:00",
  ],
  temps: [
    45.0, 45.65, 78.55, 78.55, 78.55, 78.55, 78.55, 78.55, 78.55, 78.55, 78.55,
    78.55, 78.55, 78.55, 78.55, 78.55, 78.55, 78.55, 78.55, 78.55, 78.55, 52,
    48, 45.0, 45.0, 45.65, 47.55, 50.56, 54.45, 58.94, 63.69, 68.36, 72.59,
    76.07, 78.55, 79.84, 79.84, 78.55, 76.07, 72.59, 68.36, 63.69, 58.94, 54.45,
    50.56, 47.55, 45.65, 45.0, 45.0, 45.65, 47.55, 50.56, 54.45, 58.94, 63.69,
    68.36, 72.59, 76.07, 78.55, 79.84, 79.84, 78.55, 76.07, 72.59, 68.36, 63.69,
    58.94, 54.45, 50.56, 47.55, 45.65, 45.0, 45.0, 45.65, 47.55, 50.56, 54.45,
    58.94, 63.69, 68.36, 72.59, 76.07, 78.55, 79.84, 79.84, 78.55, 76.07, 72.59,
    68.36, 63.69, 58.94, 54.45, 50.56, 47.55, 45.65, 45.0,
  ],
  cloudCover: [
    0, 0, 0, 2, 1, 2, 3, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0.0,
    1.85, 7.28, 15.87, 27.0, 39.83, 53.41, 66.74, 78.83, 88.79, 95.86, 99.53,
    99.53, 95.86, 88.79, 78.83, 66.74, 53.41, 39.83, 27.0, 15.87, 7.28, 1.85,
    0.0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 5, 7, 0, 0, 0, 7, 0, 7,
    0, 11, 21, 0, 0, 31, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ],
  precipProb: [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.0,
    1.85, 7.28, 15.87, 27.0, 39.83, 53.41, 66.74, 78.83, 88.79, 95.86, 99.53,
    99.53, 95.86, 88.79, 78.83, 66.74, 53.41, 39.83, 27.0, 15.87, 7.28, 1.85,
    0.0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ],
  windSpeed: [
    5, 13.5, 12.3, 9.7, 10.9, 11.6, 13, 13.5, 13.6, 12.5, 12.1, 11.5, 10, 10,
    7.7, 6.2, 6.8, 5.8, 4.3, 1.8, 1.6, 2.7, 4.9, 2.6, 5, 3.6, 3.2, 4.4, 6.8,
    5.2, 2, 5.5, 9.4, 10.5, 11.7, 11.7, 10, 11.3, 9.8, 8, 7.4, 6, 8.1, 7.8, 7.9,
    8.5, 8.7, 8.1, 5, 8.4, 7.3, 8, 7.1, 7.8, 9, 8.5, 6.5, 6.3, 5.8, 9.1, 10,
    14.5, 14.2, 11.4, 10.9, 12.5, 10.7, 9.6, 9.1, 8.9, 7.4, 7.4, 0.0, 0.5, 1.8,
    4.0, 6.7, 10.0, 13.4, 16.7, 19.7, 22.2, 24.0, 24.9, 24.9, 24.0, 22.2, 19.7,
    16.7, 13.4, 10.0, 6.7, 4.0, 1.8, 0.5, 0.0,
  ],
};
