# Lake Como to Rome

Interactive planner for a three-day drive from Lake Como to Rome: seven ready-made routes, a route map, 58 towns, 77 hotels with price ranges, driving rules and a checklist.

Plain HTML, CSS and JavaScript. No build step, no API keys. Open `index.html` through any static server.

| File | What |
|---|---|
| `data.js` | Towns, hotels, routes, history, phrases, quiz, checklist |
| `geo.js` | Map outlines and the road network (km, minutes, road type) |
| `app.js` | Routing, planner, map, filters |
| `sw.js` | Offline copy |

Hotel ranges were gathered 26 December 2026. `src: 1` means the range came from live listings, `src: 0` is an estimate. Drive times are planning estimates without traffic.

Plans are saved on the device. "Copy link to this plan" puts the plan in the URL so someone else can open it.

Map data: Natural Earth (public domain) and [openpolis/geojson-italy](https://github.com/openpolis/geojson-italy), based on ISTAT boundaries.
