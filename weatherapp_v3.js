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
};

// Highlight an hour when min <= value <= max. null = no limit on that side.
const HIGHLIGHT_RANGES = {
  temp: { min: 70, max: null }, // °F, daytime hours only
  cloud: { min: 80, max: null }, // %
  precip: { min: 40, max: null }, // % probability
  wind: { min: 17, max: null }, // mph
};

function isInRange(value, { min, max }) {
  if (value == null) return false;
  return (min === null || value >= min) && (max === null || value <= max);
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

  fetchTemperatureGraph(lat, lon, 96);
}

// Cache for weather data with 15-minute expiration using localStorage
const weatherCache = {
  _loadFromStorage() {
    try {
      const cached = localStorage.getItem("weatherCache");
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
      localStorage.setItem("weatherCache", JSON.stringify(data));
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

async function fetchTemperatureGraph(latitude, longitude, hours) {
  // Check cache first
  const cachedData = weatherCache.getTemperature(latitude, longitude);
  let data;

  if (cachedData) {
    console.log("Using cached temperature data");
    data = cachedData;
  } else {
    console.log("Fetching fresh temperature data");
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&hourly=temperature_2m,cloud_cover,precipitation_probability,wind_speed_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America/Chicago`;

    try {
      incrementApiCounter();
      const response = await fetch(url);
      data = await response.json();

      // Store in cache
      weatherCache.setTemperature(data, latitude, longitude);
    } catch (error) {
      console.error("Error fetching temperature graph:", error);
      document.querySelector("#weather-graph").textContent =
        "Error loading graph";
      return;
    }
  }

  try {
    // Get current time and find next hour in local timezone
    const now = new Date();
    const nextHour = new Date(now);
    nextHour.setHours(nextHour.getHours() + 1, 0, 0, 0);
    const nextHourTime = formatDateForAPI(nextHour);

    const startIndex = data.hourly.time.indexOf(nextHourTime);

    if (startIndex !== -1 && startIndex + hours <= data.hourly.time.length) {
      // Get hours of data starting from next hour
      const times = data.hourly.time.slice(startIndex, startIndex + hours);
      const temps = data.hourly.temperature_2m.slice(
        startIndex,
        startIndex + hours,
      );
      const cloudCover = data.hourly.cloud_cover.slice(
        startIndex,
        startIndex + hours,
      );
      const precipProb = data.hourly.precipitation_probability.slice(
        startIndex,
        startIndex + hours,
      );
      const windSpeed = data.hourly.wind_speed_10m.slice(
        startIndex,
        startIndex + hours,
      );

      // Create the graph. Example of the data passed in:
      /*
        {
          "times": [
            "2025-12-08T03:00"
          ],
          "temps": [
            45.4
          ],
          "cloudCover": [
            0
          ],
          "precipProb": [
            0
          ],
          "windSpeed": [
            13.1
          ]
        }
      */
      drawTemperatureGraph({
        divId: "#weather-graph",
        times,
        temps,
        cloudCover,
        precipProb,
        windSpeed,
        highlightRanges: HIGHLIGHT_RANGES,
      });
    } else {
      document.querySelector("#weather-graph").textContent =
        "Graph data not available";
    }
  } catch (error) {
    console.error("Error processing temperature graph:", error);
    document.querySelector("#weather-graph").textContent =
      "Error loading graph";
  }
}

function drawTemperatureGraph({
  divId,
  times,
  temps,
  cloudCover,
  precipProb,
  windSpeed,
  highlightRanges,
}) {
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
    const temp = maxTemp - (tempRange / 5) * i;
    ctx.fillStyle = "#eeeeee";
    ctx.font = "12px Arial";
    ctx.textAlign = "right";
    ctx.fillText(Math.round(temp) + "\u00b0F", padding - 5, y + 4);
  }

  // Draw percentage labels (right side)
  ctx.textAlign = "left";
  for (let i = 0; i <= 5; i++) {
    const y = padding + (graphHeight / 5) * i;
    const percent = 100 - (100 / 5) * i;
    ctx.fillStyle = "#eeeeee";
    ctx.fillText(Math.round(percent) + "%", canvas.width - padding + 5, y + 4);
  }

  // Highlight rules in priority order: the first match wins for each hour
  const highlightConfig = [
    {
      metric: "precip",
      valueAt: (i) => precipProb[i],
      range: highlightRanges.precip,
      color: GRAPH_COLORS.precip,
    },
    {
      metric: "wind",
      valueAt: (i) => windSpeed[i],
      range: highlightRanges.wind,
      color: GRAPH_COLORS.wind,
    },
    {
      metric: "cloud",
      valueAt: (i) => cloudCover[i],
      range: highlightRanges.cloud,
      color: GRAPH_COLORS.cloud,
    },
    {
      metric: "temp",
      valueAt: (i) => temps[i],
      range: highlightRanges.temp,
      color: GRAPH_COLORS.temp,
    },
  ];

  temps.forEach((_, i) => {
    const x = padding + (graphWidth / (dataPoints - 1)) * i;
    const width = i < dataPoints - 1 ? graphWidth / (dataPoints - 1) : 0;
    const time = new Date(times[i]);
    const hour = time.getHours();
    const isWithinHighlightWindow = hour >= 8 && hour <= 18; // 7:30am to 6:30pm

    for (const cfg of highlightConfig) {
      // Temperature only highlights during the daytime window; other metrics can show anytime
      if (cfg.metric === "temp" && !isWithinHighlightWindow) continue;

      if (isInRange(cfg.valueAt(i), cfg.range)) {
        ctx.fillStyle = cfg.color + "33";
        ctx.fillRect(x - width / 2, padding, width, graphHeight);
        break; // only one highlight per column
      }
    }
  });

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

  // Config-driven line drawing
  const lineConfigs = [
    {
      data: cloudCover,
      color: GRAPH_COLORS.cloud,
      scale: (cloud) => padding + graphHeight - (cloud / 100) * graphHeight,
    },
    {
      data: precipProb,
      color: GRAPH_COLORS.precip,
      scale: (precip) => padding + graphHeight - (precip / 100) * graphHeight,
    },
    {
      data: temps,
      color: GRAPH_COLORS.temp,
      scale: (temp) =>
        padding + graphHeight - ((temp - minTemp) / tempRange) * graphHeight,
    },
    {
      data: windSpeed,
      color: GRAPH_COLORS.wind,
      scale: (wind) =>
        padding + graphHeight - (Math.min(wind, 20) / 20) * graphHeight,
    },
  ];

  lineConfigs.forEach((cfg) => {
    drawLine(cfg.data, cfg.color, cfg.scale);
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

  // Config-driven points drawing at 3-hour intervals
  const pointConfigs = [
    {
      data: cloudCover,
      color: GRAPH_COLORS.cloud,
      scale: (cloud) => padding + graphHeight - (cloud / 100) * graphHeight,
    },
    {
      data: precipProb,
      color: GRAPH_COLORS.precip,
      scale: (precip) => padding + graphHeight - (precip / 100) * graphHeight,
    },
    {
      data: temps,
      color: GRAPH_COLORS.temp,
      scale: (temp) =>
        padding + graphHeight - ((temp - minTemp) / tempRange) * graphHeight,
    },
    {
      data: windSpeed,
      color: GRAPH_COLORS.wind,
      scale: (wind) =>
        padding + graphHeight - (Math.min(wind, 20) / 20) * graphHeight,
    },
  ];

  pointConfigs.forEach((cfg) => {
    drawPointsAtHours(cfg.data, cfg.color, cfg.scale);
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
  const legendSpacing = 150;
  const legendItems = [
    { color: GRAPH_COLORS.temp, label: "Temperature" },
    { color: GRAPH_COLORS.cloud, label: "Cloud Cover" },
    { color: GRAPH_COLORS.precip, label: "Precipitation %" },
    { color: GRAPH_COLORS.wind, label: "Wind Speed" },
  ];

  ctx.font = "12px Arial";
  ctx.textAlign = "left";
  legendItems.forEach((item, i) => {
    const x = padding + legendSpacing * i;
    ctx.fillStyle = item.color;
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

  fetchTemperatureGraph(LOCATION.lat, LOCATION.lon, 96);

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

      // Refresh graph with current values
      fetchTemperatureGraph(currentLat, currentLon, 96);
    },
    60 * 60 * 1000,
  );
});
