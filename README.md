# Weather App (or, Is It Good Weather For Cycling)

I used Github Copilot to code a weather graph using data from [Open-Meteo](https://open-meteo.com/) so I could determine when in the near future I can plan to go cycling.

My conditions are:
- maximum cloud cover: 80%
- maximum wind speed: 17 mph
- maximum precipitation chance: 40%
- minimum temperature: 70 deg F

Open-Meteo requires longitude and latitude, so I included a couple of form fields to change the values as needed. I also included a field for minimum "OK" temperature.

<img width="729" height="201" alt="Screenshot 2025-12-08 at 10 30 07" src="https://github.com/user-attachments/assets/e7e208a1-0bd8-41ee-a129-bdd72b18d5b5" />

I did originally make some weather tiles for each day, but wanted to see the conditions in a graph so I could better gauge conditions.

Here is the graph using sample data to show off what it does in varied situations. Note that for wind speed, I omitted axis labels since 3 were already in use; it goes from 0 to 20 mph:

<img width="1288" height="466" alt="Screenshot 2025-12-08 at 10 10 03" src="https://github.com/user-attachments/assets/20cb7271-fded-4fd3-836e-65ee2fa17f53" />

And here is one using current data:

<img width="1245" height="363" alt="Screenshot 2025-12-08 at 10 18 08" src="https://github.com/user-attachments/assets/0c8ad754-52d9-4a68-b64a-8998e03012a3" />

# Changelog

## v2

- A quick split off v1 removing the sample data, a setup for v3

## v3 (shift to use Claude Code)

- Working on making a separate visual for each set of highlights
- Future desire: someone can input whatever weather data and highlight needs to see when weather is favorable for their conditions
- **Min/max highlight ranges**: Temperature, cloud, rain and wind highlights now each use a hard-coded minimum and maximum, passed into the graph function, instead of only a minimum.
- **Simpler controls**: Removed the minimum temperature and wind fields and all of the highlight and line checkboxes, so only the location fields remain.
- **Sample data option**: Added built-in sample data and a `showSampleData` flag (currently on) that draws it in place of live weather, to show the min/max ranges working.
- **Separate sample ranges**: Gave the sample data its own highlight ranges and restored the live weather ranges to minimums only.
- **Automated graph tests**: Added Playwright tests, run with `npm test`, that check the graph's highlights and appearance for different inputs, while the app itself still needs no install.
- **Multiple visuals**: `index_v3.html` now lists the visuals to show, each with its own title, data (live or supplied) and highlight ranges, replacing the `showSampleData` flag and bringing back live weather.
- **Highlight settings shown**: Each visual now lists its min/max highlight settings below its title.
- **Time limits**: Each highlight can now have its own `minTime` and `maxTime` in 24-hour format (such as "0800" and "1800"), replacing the built-in 8am to 6pm limit on temperature.
- **More time limit tests**: Added tests for setting only one of `minTime` and `maxTime` while the other is `null`.
- **Visuals for trades**: Added live visuals for roofing, exterior painting and landscaping, with support for wind gusts, humidity and more than one range per metric.
- **Highlight rules**: Each visual now takes a list of rules in priority order, each with its own range and color, and yellow marks ideal hours when no problem rule above it matches.
- **Ideal and limit ranges**: Each rule now has an ideal range and an acceptable limit, and every hour is shown as ideal, marginal, blocked or unknown based on its worst condition.
- **Rule tables**: Each visual's conditions are now listed in a small table below its title, one per row with the color on the left.
- **Cycling temperature**: Removed the 70°F limit from cycling, so only 75 to 95°F is ideal and other temperatures show as marginal during the day.
- **Fewer visuals**: Reduced the page to cycling, roofing and sample data, with roofing set to 7am to 5pm and a gust range based on the new data requirements.
- **Shading within hours**: Every kind of shading, including blocked and unknown, now only shows during each visual's hours.
- **Stricter image tests**: The reference image tests now notice changes in the faint hour shading, which the default settings missed.
- **Only relevant lines**: Each visual now only draws the weather conditions in its rules, including their legend entries and axis labels.
- **Painting visual**: Brought back the live exterior painting visual, with its earlier rain, wind, humidity and temperature settings and new tests.
- **Landscaping visual**: Brought back the live landscaping visual, with its earlier rain and temperature settings, severe weather note and new tests.
- **Unknown metrics skipped**: A rule whose metric isn't in the list of expected metrics is now skipped with a warning in the console, instead of stopping its graph from loading.
- **Unknown metrics note**: A red note below a visual's rules now lists any metrics that were skipped because they aren't recognized.

## potential v4

- Make it so house contractors can input weather conditions to know which days are favorable for the work they need to do, including: construction, painting, yard work

## potential future versions

- **Severe weather alerts**: Show severe weather alerts for roofers and landscapers, which needs a second data source such as the National Weather Service (US only).
