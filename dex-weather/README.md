# Dex Weather

**Live:** https://tryyentaai.github.io/other/dex-weather/ (open in Safari › Share › Add to Home Screen)

Dex Gale finds your spot on the paper map taped to the studio glass, highlights it, and walks you through the
forecast: right now, rain timing, what to wear, tonight, the week, and the best window to be outside. You can also
ask him: umbrella, jacket, tomorrow, weekend, golf, park with the kids, run.

## Where the numbers come from
| What | Source |
|---|---|
| Forecast (default) | Open-Meteo `best_match`: blends NOAA models (HRRR, GFS) in the US and the best regional models elsewhere. 15-minute precip for the next 3 hours |
| Forecast (optional) | **Apple Weather (WeatherKit)** through the Cloudflare Worker in `worker/`. Setup: `worker/README.md` |
| Alerts | National Weather Service (US) / WeatherKit alerts elsewhere |
| Air quality | Open-Meteo / CAMS (US AQI) |
| Search | Open-Meteo geocoding, falling back to OpenStreetMap Nominatim |
| Map + outlines | © OpenStreetMap contributors, © CARTO; town outlines from Nominatim |

Everything Dex says comes from `script.js`, a deterministic template engine. It doesn't use a language model, so
it can't invent numbers, and every figure he says is printed on the card under his speech bubble
(`node --test tests/` enforces that). Times are always in the searched place's own time zone.

## Files
`app.js` journey + UI · `dex.js` the character · `script.js` what he says · `providers.js` data ·
`map.js` paper map · `fx.js` rain/snow/sun effects · `fmt.js` units/time · `conditions.js` condition codes ·
`worker/` Apple WeatherKit proxy · `tests/` script-engine tests.
