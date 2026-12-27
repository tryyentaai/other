# Looper

A caddie in your ear for the driving range. It calls a shot over your music, you hit it, you say or tap how it went, and it uses your misses to pick what comes next.

Open it: https://tryyentaai.github.io/other/looper/ (Safari, Share, Add to Home Screen)

## Music and voice: which version does what

| | Web app | iPhone app (`ios/`) |
|---|---|---|
| Calls shots over Spotify | Yes, silent mode must be off | Yes |
| Log by tap | Yes | Yes |
| Log by voice | Yes, but iPhone Safari can pause Spotify while the mic is open | Yes, with the audio session set to mix with other apps |
| AirPods mic with full-quality music | No | Requested on iOS 26 or later; needs supported AirPods. Otherwise pick the iPhone mic in Setup |

This is an iOS rule, not a setting: a web page can't open the mic in "mix with others" mode.

### Put the iPhone app on your phone
1. On a Mac with Xcode 16 or later, open `ios/Looper.xcodeproj`.
2. Target Looper, Signing & Capabilities, pick your Apple ID team. Change the bundle ID if Xcode says it's taken.
3. Plug in the iPhone and press Run. A free Apple ID build lasts 7 days, a paid developer account lasts a year.

It bundles the web app, so it works with no signal. Data does not carry over from the web version by itself: use Back up and Restore.

## Games
- **Shuffle**: random club, shape, height and number. Never the same club twice. Weak clubs and shapes come up more, and it gets tighter or easier every few balls.
- **Nine Windows**: low, stock and high by fade, straight and draw, with one club.
- **Nine Holes**: each result sets up the next shot. Missed greens count as a chip and two putts.
- **Three Lives**: tightens every three hits until you miss three.
- **Combine**: the same 30 calls every time, so scores compare. Changing your bag changes the test.

A hit is an ellipse around the target sized by carry and handicap. Score is 70% position and 30% shape when the shape is known, otherwise position only. The sizes are Looper's own, not an industry standard.

## GC3
Foresight doesn't publish a public connection for the GC3, so Looper doesn't pair with the unit directly. Three routes work around that:

1. **Read it off the screen.** Tap *GC3 numbers*, or say "carried 148, six left".
2. **Import a CSV** from FSX Pro or FSX 2020. Shots are lined up with your calls by club, order and distance, and you check the match before saving.
3. **Live bridge** on the computer running the simulator software. Needs Node 18 or later and this folder.
   ```
   node bridge/looper-bridge.mjs --csv "C:\...\FSX 2020\System\LastShot.CSV"
   node bridge/looper-bridge.mjs --openconnect   # software that sends GSPro Open Connect messages to port 921
   node bridge/looper-bridge.mjs --demo          # fake shots to test the link
   ```
   For the first, turn on *Write Shots CSV* in FSX 2020. Then set the bridge address in Setup: `ws://localhost:8787` in a browser on that computer, or the `ws://192.168...` address it prints for the iPhone app. The web version on a phone can't use a Wi-Fi bridge, because browsers block it from secure pages.

The parsers were written from published column names and tested on sample files, not on an export from a real GC3. If a file fails, the header row is what's needed to fix it. If a feed has no carry, Looper estimates it from launch numbers and labels it estimated.

## Development
No build step. `npm test` runs the engine, voice, parser and bridge tests. Bump the cache name in `sw.js` when you change voice, font or vendor files. Caddie voices were generated with Kokoro (Apache 2.0). GSAP uses its standard license, IBM Plex is OFL.
