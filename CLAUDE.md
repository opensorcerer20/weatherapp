# Weather app

Standalone browser app that graphs Open-Meteo forecasts and highlights hours by temperature, cloud, rain and wind conditions.

Current work is on **v3 only**: `index_v3.html` and `weatherapp_v3.js`. Leave v1 (`index.html`, `weatherapp.js`) and v2 (`index_v2.html`, `weatherapp_v2.js`) alone unless asked.

## Working rules

- Work incrementally: do only the step the user asked for, and don't start roadmap items early.
- The app must stay standalone, with no build step or runtime dependencies. npm is for dev and testing only.
- After every change to v3, including its tests, add an entry at the end of the `## v3` changelog in `README.md`, in the order changes were made. Include changes the user made that aren't listed yet. Format:
  `- **brief summary**: one sentence summary of changes`
- During v3 work, only update the `## v3` section of the changelog. Leave the other sections alone, including the user's potential v4 notes, and don't start on v4 ideas.
- When a step is finished or plans change, update the status and roadmap below.

## How v3 works

- `index_v3.html` calls `createWeatherGraphs([{ title, data, rules, note }, ...])`, which builds one graph per item in `#weather-graphs`, with its title and list of rules above it. `data` is `"live"` or an object shaped like `sampleData`.
- `drawLiveGraphs(lat, lon)` fetches the weather once and draws every live graph. It runs on page load, on location change and hourly, and ignores responses made outdated by a newer request.
- `drawTemperatureGraph({ divId, times, temps, cloudCover, precipProb, windSpeed, windGusts, humidity, rules })` draws one graph into one div.
- A rule is `{ metric, color, min, max, minTime, maxTime, label }`. Only `metric` and `color` are required. Limits are inclusive, and `null` or omitted means no limit on that side. A metric can be used in several rules.
- **Rules are in priority order:** the first rule in the list that matches an hour sets its color, whatever the metric. Problem rules come first and the yellow "Ideal" rule last, so yellow only shows when no problem rule matches.
- If a rule's value is missing for an hour, that hour gets no highlight, so it can't fall through to "Ideal".
- Times are 24-hour `"HHMM"` strings. There is no default time limit, and a `minTime` later than `maxTime` runs overnight. Put time limits on the "Ideal" rule rather than on problem rules: outside its hours a problem rule is skipped.
- Mistakes in a rule (unknown metric, invalid color or time, missing data) throw, so that graph shows an error.
- Metrics: `temp`, `cloud`, `precip`, `wind`, `gust`, `humidity`. Gust and humidity lines only appear on graphs with rules for them, and graphs with gusts use a 0-40 mph wind scale instead of 0-20.

## Tests

- `npm test` runs the Playwright tests in `tests/`. First-time setup: `npm install`, then `npx playwright install chromium`.
- `npm run test:update` re-saves the reference images. Use it only for intentional visual changes, and look at the new images. They are macOS-specific.
- `tests/draw-graph.spec.js` covers drawing one graph; `tests/multiple-graphs.spec.js` covers the page's list of graphs with a fake weather service. Shared code is in `tests/helpers.js`.
- Tests use their own data (`tests/fixtures/sample-data.json`) and rules, not the app's.

## v3 status

Done:
1. Hard-coded min/max highlight ranges; old highlight fields and checkboxes removed
2. Sample data with its own ranges, behind a `showSampleData` flag (since replaced by step 4)
3. Playwright tests for `drawTemperatureGraph`
4. Multiple visuals, configured in `index_v3.html`
5. Optional `minTime`/`maxTime` for each highlight
6. Visuals for the phase 1 trades in `temp/weathergo_use_cases.md` (not in git): roofing, exterior painting, landscaping
7. Rules in priority order with their own colors, replacing `highlightRanges`; yellow marks ideal hours

Next (wait for the user to ask):
- Show overlapping problems: only one highlight shows per hour, so an hour that breaks several limits only shows the highest-priority one. The user wants this addressed soon.

Later:
- Let people specify the min and max values to highlight
- Severe weather alerts (listed in the README under "potential future versions"). They need a second source such as api.weather.gov (US only, no key, callable from the browser), their own error handling, and a display for events with start and end times. If alerts can't load, say so rather than look all clear. Until then, roofing and landscaping carry a note that alerts aren't included.

Known issues:
- "Ideal" only considers the rules above it. It ignores metrics without a rule (such as wind for landscaping), severe weather alerts and rain later in the day.
- The app always requests Central time but finds the current hour in the browser's time zone, so graphs can be wrong or fail to load elsewhere.
- The last hour on the graph is never highlighted because its highlight has a width of 0. The user chose to leave this for now; it is recorded as a `test.fail()` test. Remove that marker when fixing it.
