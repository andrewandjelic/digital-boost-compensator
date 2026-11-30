# Digital boost compensator for the 300Tdi's Bosch VE pump

Concept study (2026-11-29). Pump: Bosch 0 460 414 098, VE4/11F2000R509, Land Rover ERR4419.

The idea: take the diaphragm, spring, star wheel and stop screw off the top of the pump, bolt an
adapter to the four cover screws, and drive a ramp pin in the stock bore with a linear stepper.
A controller reads boost, charge temperature, engine speed, EGT and a wideband, and sets the
full-load fuel limit from the air actually in the cylinder. Nothing is built or measured yet.

## Open it

- `index.html` opens straight from disk (needs internet for three.js and the fonts).
- The same page is published as a private Claude artifact; the link is in the chat that made it.
- In Claude Code the preview config `ve-pump-bench` (`.claude/launch.json`) serves this folder
  on port 8451.

## Files

| File | What it is |
|---|---|
| `page.html` | The page body as published (bench, theory, sensor plan, measurement list, sources) |
| `index.html` | `page.html` wrapped as a full document. Regenerate with `python build_local.py` |
| `sim.js` | Physics model: engine, turbo, governor, pump stop, vehicle, digital controller, scenarios |
| `view3d.js` | Cutaway 3D view of the stock compensator and the digital head (three.js r128) |
| `app.js` | Bench UI: runs both trucks, log charts, dyno, set-up panels, CSV copy |
| `track.js` | The drive view's road and land as plain data: 15.8 km loop, heights, city, look-ups (runs in Node) |
| `drive.js` | Drive view: low-poly world, the two trucks, smoke, cameras, W A S D driving, autopilot |
| `voice.js` | Engine and turbo sound, sample by sample (AudioWorklet module, script fallback, Node) |
| `audio.js` | Starts the voice, runs it through the impulse response, mixes turbo and road |
| `ir.js` | Impulse response derived from the tone balance of Andrew's truck recordings |
| `idle.js` | The truck's own idle: a 3.6 s loop from each microphone, and a cabin version. Made by `build_idle.py` |
| `build_idle.py` | Cuts those loops from the recordings on F: (constant speed, one-off sounds repaired, seamless) |
| `render_voice.js` | `node render_voice.js <dir>`: renders idle and a pull offline, to compare with the recordings |
| `validate.js` | `node validate.js stock t25` or `node validate.js tuned vnt`: checks the model against factory figures |

`tools/analysis/` holds the one-off scripts behind the checked-in sound data and the road: the
spectral fits that made `ir.js` (`design_ir.py`, `match2.py`) and the level table in `audio.js`
(`fit.py`, `tonality.py`, with `ltas2.json` and `positions.json` as their saved results), gear
spotting on the recordings (`gears.py`), the idle search and level match (`idle_find.py`,
`idle_render.js`, `idle_calib.py`), the hiss measurement (`hiss_check.js`) and the road checks
(`track_check.js`, `track_plot.py`). They were written to be run once; some expect files from
earlier steps beside them. The recordings themselves are not in the repository.

## Sound

Method after Ange Yaghi's open-source Engine Simulator (MIT, github.com/ange-yaghi/engine-sim):
per-cylinder exhaust pulses that also modulate noise, then an impulse response. Knock bursts and the
turbo (shaft whine, blade-pass tone, air hiss) are added here. Reference recordings: two DJI
microphone WAVs in `F:\Video Projects F\2026\New fuel pump test\Sources` (DJI_04 and DJI_05, March
2026). DJI_04 is the brighter one and carries the turbo's blade-pass tone at 15.5 to 16.6 kHz.
DJI_04 was in the engine bay by the wheel well and DJI_05 near the exhaust, so the bench has two
listening positions, each with its own impulse response and levels (`POSITIONS` in `audio.js`).
The levels of each part at idle and in a full-load pull were fitted band by band to each
recording, and the "steady" setting to how deeply the clatter band pulses. With the truck's exhaust
selected, each position is within about 1 dB of its recording in the low, mid and high bands.
It was matched by measurement, not by ear; Andrew said an earlier version sounded "a little off".

At tick-over the model is not used at all. Andrew found its idle "sounds too much like farts", so
below about 900 rpm with the pedal up the bench plays the recorded idle instead (`idle.js`), and
the model fades in by 1300 rpm or half pedal. The loops come from the five seconds of steady idle
right after the engine start (99.3 s in the engine-bay file, 89.3 s in the exhaust one). That
stretch has a latch click and a door thump in it (Andrew heard the click in the first loop);
`build_idle.py` finds anything that does not repeat with the engine cycle and replaces it with the
same moment from the next cycle. The loops play at the level of the model's idle, which is louder
against a pull than on the recordings (19 dB below instead of 24 to 28). The model's own low-load
exhaust was also made less raspy (`airNoise` and the puff-to-puff scatter in `voice.js`).

A third position, Cabin, has no recording behind it: it is the engine-bay sound through a bulkhead
model (flat below 160 Hz, then 7 dB per octave, with a boom near 80 Hz), with less air rush and
more wind, tyre and transfer-box noise. It is the default.

The recordings carry a lot of steady broadband noise under load. It is already there in first gear
at about 26 km/h, so it is mostly air rush (induction, turbo, gas flow), not wind. The voice keeps
it as a separate "rush" part, and wind and tyre noise as another part that follows road speed; the
"Air rush and wind" slider scales both (100 % = as recorded, default 50 %). Andrew found the
as-recorded amount sounded like wind noise.

The same slider also sets `hiss`: the steady part of the clatter band. Near the exhaust that band
is almost all a constant hiss (the microphone sat in the gas stream and the wind). It used to play
at the full recorded level whatever the sliders said, which Andrew found "terribly harsh" in the
chase view. Each position now has a `hiss50` (its level at the slider's default): 0.2 for the
exhaust, 0.6 for the engine bay, 1 for the cabin, with none at 0 % and the recorded level from
100 % up. At the default the exhaust position's hiss is 11 to 14 dB down on before.

The exhaust is a 3.1 m pipe model (length assumed) that rings at odd quarter-wave tones, which rise
with gas temperature, followed by a silencer low-pass. `EXHAUSTS` in `sim.js` holds three systems
(factory, no centre silencer = the truck, straight pipe) with their sound settings and an assumed
back-pressure that is worth about 1 % of power. Free drive has an automatic gearbox (`autoShift`).

## Drive view

Under the pump view. It shows the two trucks on a low-poly loop road: 4.5 km of dead-flat highway,
a 1.7 km ramp at a steady 7 %, switchbacks at 7 to 9 % to a pass 325 m up, the same back down, and a
city grid beside the highway. Scripted runs play on the stretch that matches them (flat runs on the
highway, towing on the ramp, the altitude pull on the pass). In Free drive the truck picked above
the pump view is driven here (click the view: W A S D, arrows for gears, Q auto, C camera, R back
on the road, G line the trucks up, F full window) and the land under it sets `env.grade`, extra
rolling resistance off the tarmac (`env.crrAdd`) and the height climbed (`env.altAdd`). Without the
focus an autopilot keeps to the loop, with the pedal where the Pedal slider is, so the pump settings
can be changed while it drives. The other truck gets the same pedal, gear and road and is drawn at
the distance it has gained or lost. The three cameras are tied to the three listening positions.
Smoke puffs follow the model's opacity figure, drawn darker than that figure alone would give.
The trucks are a low-poly Defender 90 station wagon shaped from Andrew's photos of his own (side
view above all: 3.72 m body, waist 1.30 m, gutter 1.86 m, roof 2.03 m, screen raked 24 degrees, cab
sides leaning in, deep white roof with sloped shoulders and alpine windows, 0.82 m tyres on black
alloys, black flares and chequer plate, snorkel on the right pillar, A-bar, light bar with four
spot lamps). The first version was boxes with an upright screen; he said it did not look right. The truck you sit in is green (`HERO` in `drive.js`) with its pump's colour on the
spare wheel; the other is orange (stock pump) or blue (digital head). Dragging the mouse looks
around in the cabin and hood views and swings the chase camera round the truck; the wheel zooms
once the view is clicked; double-click resets.
`index.html` stamps each script with its save time, so a plain refresh picks up edits.

## Where the model stands

With the factory set-up and the stock T25 it gives 266 N m at 1800 rpm, 83 kW at 4000 rpm,
720 rpm idle, 135 km/h top speed, and 10.6 L/100 km with 420 C EGT at a 100 km/h cruise.

The bench defaults to the truck's turbo: Allisport's Turbo Technics variable-vane unit (SKU ASE04;
Andrew gives it as TT10709). Published: boost-pressure vane actuator, pre-set to 1.25 bar. How
early it spools (`TURBOS.vnt` in `sim.js`) is an estimate; his boost gauge can correct it.
The governor can be switched between min-max and all-speed, and the digital controller has an
optional pedal map and spool assist.

Published or measured by others: pin travel about 10 mm, cone 9 to 5 mm and about 1 mm
off-centre, M17 x 1.0 star wheel, 70 mm diaphragm, boost 0.93 to 1.07 bar.

The main source is Ian Petersen's "Tdi VE Adjust Rev. 2", which is in Andrew's Chrome bookmarks
(folder "300tdi tuning") with the rest of his pump literature. The "Factory" and "Hand-tuned"
presets on the bench follow it. Two things in it disagree with other sources and are unresolved:
follower travel (its chart shows 4 mm; a 9 to 5 mm cone and a measured Peugeot pin give 2 mm;
the bench uses 2 mm) and the governor type (it describes all-speed behaviour; the workshop
manual says two-speed; the bench uses min-max).

Assumed, in `PUMP` at the top of `sim.js`: 10 mm3/stroke per mm of follower travel, spring
11 N/mm with 39 N preload, 50 mm effective diaphragm diameter. The smoke-against-lambda curve
and the turbo lag are generic shapes, not this engine's.

## Next: measure the real pump

The list is on the page under "Build and measure". The two that decide the design are how far
the follower can travel before the lever runs out, and the force needed to push the pin down
with the throttle lever held open. With those the adapter and pin can be modelled for real.
