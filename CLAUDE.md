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

- `drawTemperatureGraph({ divId, times, temps, cloudCover, precipProb, windSpeed, highlightRanges })` draws one graph into one div. Ranges are passed in so each visual can have its own.
- Ranges are `{ min, max }`, inclusive; `null` means no limit on that side. `HIGHLIGHT_RANGES` is for live data and `HIGHLIGHT_RANGES_SAMPLE` for sample data.
- Each hour gets one highlight, in priority order: rain, wind, cloud, temperature. Temperature only highlights from 8:00 to 18:00.
- `showSampleData` in `fetchTemperatureGraph` switches between sample data and live weather.

## Tests

- `npm test` runs the Playwright tests in `tests/`. First-time setup: `npm install`, then `npx playwright install chromium`.
- `npm run test:update` re-saves the reference images. Use it only for intentional visual changes, and look at the new images. They are macOS-specific.
- Tests use their own data (`tests/fixtures/sample-data.json`) and ranges, not the app's.

## v3 status

Done:
1. Hard-coded min/max highlight ranges; old highlight fields and checkboxes removed
2. Sample data with its own ranges, behind `showSampleData`
3. Playwright tests for `drawTemperatureGraph`

Next (wait for the user to ask):
- Pass data and highlight preferences from `index_v3.html` to create multiple visuals

Later:
- Let people specify the min and max values to highlight
- Let people highlight favorable conditions
- Give each visual its own specifications, rather than one visual whose specifications vary

Known issues:
- The last hour on the graph is never highlighted because its highlight has a width of 0. The user chose to leave this for now; it is recorded as a `test.fail()` test. Remove that marker when fixing it.
- `showSampleData` is `true`, so the app shows sample data instead of live weather.
