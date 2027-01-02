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
- `minTime` and `maxTime` belong to the whole visual, and nothing is shaded outside them. They are 24-hour `"HHMM"` strings with no default, and a `minTime` later than `maxTime` runs overnight.
- A rule whose metric isn't in `EXPECTED_METRICS` (the keys of `METRICS`) is skipped with a console warning and a red note below the table, and isn't listed in the table. Other mistakes (unknown option, no range, invalid color or time, missing data) throw, so that graph shows an error.
- Metrics: `temp`, `cloud`, `precip`, `wind`, `gust`, `humidity`. Only metrics with a rule are drawn (line, legend entry and axis labels), and graphs with gusts use a 0-40 mph wind scale instead of 0-20.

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
9. Reduced to three visuals (cycling, roofing, sample data), with all shading limited to each visual's hours
10. Only metrics with a rule are drawn
11. Exterior painting visual back, with its settings from 74f1240 (done before the minimum window, at the user's request)
12. Landscaping visual back, with its settings from 74f1240

The user is reviewing how well each visual fits its use case, so its settings may change.

`temp/weathergo_visual_data_requirements.md` (not in git) is the current reference for signals, limits and rules. The ideal and limit model matches it.

Next (wait for the user to ask):
- Minimum window: the shortest useful run of good hours, about 2 for cycling and 6 for trades. Settle the default view first (good windows or hazards).

Set aside for now (the user wants to avoid jumping ahead):
- Showing every cause in an hour: `evaluateHour` finds them all, but the graph only shows the first one's color
- An automatic marginal buffer (such as 10%), marginal hours allowed in a window, day summaries, looking before or after the work, rain amounts, and other views such as a heatmap
- Letting people specify the values themselves
- Severe weather alerts (listed in the README under "potential future versions"). They need a second source such as api.weather.gov (US only, no key, callable from the browser), their own error handling, and a display for events with start and end times. If alerts can't load, say so rather than look all clear. Until then, roofing and landscaping carry a note that alerts aren't included.

Known issues:
- Painting only checks rain hour by hour. Its "no rain in the next 4 hours" requirement needs the look-ahead set aside above.
- Landscaping doesn't consider rain in the prior 24 hours (wet ground), a candidate requirement that needs the look-back set aside above.
- "Ideal" only considers the visual's own rules. It ignores metrics without a rule (such as wind speed for roofing), severe weather alerts and rain later in the day.
- The app always requests Central time but finds the current hour in the browser's time zone, so graphs can be wrong or fail to load elsewhere.
- The last hour on the graph is never highlighted because its highlight has a width of 0. The user chose to leave this for now; it is recorded as a `test.fail()` test. Remove that marker when fixing it.
