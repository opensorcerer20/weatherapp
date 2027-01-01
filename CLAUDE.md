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

- `index_v3.html` calls `createWeatherGraphs([{ title, data, rules, minTime, maxTime, note }, ...])`, which builds one graph per item in `#weather-graphs`, with its title and a table of its rules above it. `data` is `"live"` or an object shaped like `sampleData`.
- `drawLiveGraphs(lat, lon)` fetches the weather once and draws every live graph. It runs on page load, on location change and hourly, and ignores responses made outdated by a newer request.
- `drawTemperatureGraph({ divId, times, temps, cloudCover, precipProb, windSpeed, windGusts, humidity, rules, minTime, maxTime })` draws one graph into one div.
- A rule is `{ metric, ideal, limit, color }`. `ideal` and `limit` are `{ min, max }` ranges of good and acceptable values (not problem values). They are inclusive, and `null` or omitted means no limit on that side. A rule needs at least one of them. A metric can be used in several rules, and `color` is optional.
- `evaluateHour(rules, data, i)` checks every rule and returns `{ state, causes }`. **The worst state wins:** blocked (outside `limit`), unknown (missing value), marginal (outside `ideal`), ideal. `causes` lists every rule in that state.
- Shading: blocked is solid and marginal is striped, in the color of the first cause listed. Unknown is gray hatching and ideal is yellow. Rule order only matters for which color shows when causes tie.
- `minTime` and `maxTime` belong to the whole visual and only limit ideal and marginal shading; blocked and unknown hours always show. They are 24-hour `"HHMM"` strings with no default, and a `minTime` later than `maxTime` runs overnight.
- Mistakes in a rule (unknown metric or option, invalid color or time, missing data) throw, so that graph shows an error.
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
8. Ideal and limit ranges with four states per hour (step 1 of `temp/plan_v3_01_revamp_input_vars.txt`, not in git), replacing the ordered min/max rules

Next (wait for the user to ask):
- The rest of `temp/plan_v3_01_revamp_input_vars.txt`: 2. work windows (minimum length, work hours, consecutive days), 3. rules that look before or after the work, 4. other views (heatmap, best-window finder, margin score, toggle)
- Show overlapping problems: `evaluateHour` finds every cause, but the graph only shows the first one's color. The user wants this addressed soon; the heatmap in step 4 would do it.
- Confirm the trades' ideal ranges with the user. Except for roofing gusts (15 mph, from the plan), they are placeholders about 10% inside each limit.

Later:
- Let people specify the min and max values to highlight
- Severe weather alerts (listed in the README under "potential future versions"). They need a second source such as api.weather.gov (US only, no key, callable from the browser), their own error handling, and a display for events with start and end times. If alerts can't load, say so rather than look all clear. Until then, roofing and landscaping carry a note that alerts aren't included.

Known issues:
- "Ideal" only considers the visual's own rules. It ignores metrics without a rule (such as wind for landscaping), severe weather alerts and rain later in the day.
- The app always requests Central time but finds the current hour in the browser's time zone, so graphs can be wrong or fail to load elsewhere.
- The last hour on the graph is never highlighted because its highlight has a width of 0. The user chose to leave this for now; it is recorded as a `test.fail()` test. Remove that marker when fixing it.
