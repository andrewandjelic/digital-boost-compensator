# Digital boost compensator for the Bosch VE pump

A concept study and a browser test bench for one question: what if the spring-and-diaphragm boost
compensator on a mechanical diesel injection pump were replaced by a small motor and a controller
that measures the air going into the engine?

The truck behind it is a 1995 Land Rover Defender 90 with the 300Tdi engine and its Bosch VE pump
(0 460 414 098, VE4/11F2000R509, Land Rover ERR4419).

![The drive view: two identical trucks on the mountain road, one on the stock pump and one with the digital head, with the pump's cutaway running in the corner](docs/img/drive-view.png)

**Status: an idea with a simulation.** Nothing has been built, and the pump has not been measured
yet. The numbers below come from a model that rests on published figures and on stated assumptions.

## The problem

On this pump the driver's pedal and the governor decide the fuel, up to a hard stop. The boost
compensator moves that stop: little fuel while the turbo is asleep, more as boost arrives. It does
this with a diaphragm, a spring and a tapered pin, so the full-load fuel is one straight ramp
against boost pressure.

That ramp knows gauge boost and nothing else. It does not know engine speed, charge temperature,
altitude or exhaust temperature, or whether the fuel it allows is burning clean. It is adjusted
with four screws and wheels that all interact, which is why these pumps are tuned by watching the
smoke and feeling the pull. A setting that is clean at sea level smokes on a mountain pass, and a
setting that is safe when towing leaves power on the table the rest of the time.

## The idea

Take the diaphragm, spring, star wheel and stop screw off the top of the pump. Bolt an adapter to
the same four cover screws and let a linear stepper move a ramp pin in the stock bore. The lever
inside the pump rides that pin exactly as it rode the old one. The boost hose goes to a pressure
sensor instead of the diaphragm.

<p>
  <img src="docs/img/pump-stock.png" width="49%" alt="Cutaway of the stock boost compensator: diaphragm, spring, star wheel and eccentric cone pin">
  <img src="docs/img/pump-digital.png" width="49%" alt="Cutaway of the digital head: linear stepper, lead screw, ramp pin, pressure and position sensors">
</p>

*Left: the stock compensator. Right: the digital head. Both are the bench's 3D cutaways, sized from
published measurements and photos, not from a measured pump.*

A controller then works out, a hundred times a second, the most fuel it will allow, and places the
pin to match. The lowest of these limits wins:

- **Smoke limit.** Air per stroke from boost, charge temperature and engine speed, divided by a
  chosen lambda floor. This is the diesel version of tuning to a target mixture.
- **Torque ceiling.** A flat cap for the clutch, gearbox and head gasket.
- **Exhaust temperature.** Fuel is pulled back as the probe nears its limit.
- **Lambda trim.** A wideband sensor shows what the pump really delivered, and the controller
  slowly corrects its table.

Everything upstream stays mechanical: the governor still holds idle and still cuts fuel at the top
end, and injection timing is untouched.

## What the simulation is for

The bench runs two copies of the same truck side by side: one with the mechanical compensator and
one with the digital head. Same engine, same turbo, same road, same pedal. It exists to answer
three things before any metal is cut:

1. **Is it worth building?** Where does measuring the air actually change anything, and by how much?
2. **What must the controller do?** Limits, modes, sensor list, and what happens when a sensor or
   the motor fails (there are fault buttons for both).
3. **What has to be measured on the real pump** before the adapter and pin can be drawn?

![The test bench: pump cutaway on the left, run controls and live readings for both trucks on the right](docs/img/bench.png)

What is in it:

- **Scripted runs** such as a third-gear pull, a standing start, an overtake in 5th, towing up a hot
  grade, and the same pull at 3000 m. Both trucks are logged on eight charts, and the log copies out
  as CSV in the columns a real logger would write.
- **Set-up panels** for the stock pump (the same adjustments you would turn by hand) and for the
  digital map (lambda floor, torque ceiling, EGT limit, modes, optional pedal map and spool assist).
- **A virtual dyno**: full pedal at each speed, held until boost and exhaust temperature settle.
- **A drive view**: a low-poly loop road with a flat highway, a 7 % ramp, switchbacks to a pass and a
  small city. In Free drive you take the wheel (W A S D), and the land under the truck sets the
  grade and altitude the engine model sees.
- **Sound**: the engine and turbo are synthesised from the model's state and shaped to recordings of
  the real truck. The idle is the truck's own.

![Data log of a third-gear pull at 3000 m: boost, fuel, lambda, smoke, EGT, torque, speed and pin position for both trucks](docs/img/log-3000m.png)

*The same third-gear pull at 3000 m. Orange is the stock pump, blue the digital head. The stock
pump gives its sea-level fuel into thin air and smokes until boost arrives; the digital head holds
the fuel to the air it measures.*

## What it could gain

Results from the model (`node validate.js tuned vnt`): a hand-tuned stock pump against the digital
head, both with the truck's variable-vane turbo. "Smoke" is exhaust opacity estimated from lambda;
it becomes visible at about 15 %.

| Run | Stock pump | Digital head |
|---|---|---|
| Third-gear pull, sea level, 1300 to 4000 rpm | 9.7 s, peak smoke 15 % | 9.3 s, peak smoke 4 % |
| Same pull at 3000 m | 10.4 s, peak smoke 96 % | 10.1 s, peak smoke 10 % |
| Towing up a hot mountain grade | peak smoke 76 %, 84.5 km/h at the end | peak smoke 4 %, 87.1 km/h at the end |

Read those as the kind of behaviour to expect, not as predictions. In words:

- **Clean at any altitude and temperature.** The limit follows the air that is really there, so the
  tune does not have to be a compromise between sea level and the mountains.
- **Protection on long climbs.** Fuel is trimmed against measured exhaust temperature instead of
  the driver watching a gauge.
- **A tune you can change from the seat.** Clean, Tow and Sport are different floors and ceilings in
  software, not a session with a screwdriver.
- **It adapts to hardware.** A bigger turbo or intercooler delivers more air, and a limit computed
  from measured air follows it, up to the mechanical ceiling.
- **The logging is useful without the motor.** The first stage is only sensors and a logger on an
  untouched pump, which already replaces smoke-and-feel tuning with numbers.

![Virtual dyno: torque, power, lambda and EGT at full load for both trucks](docs/img/dyno.png)

## Weaknesses and open questions

- **Nothing is built or measured.** Three things the design depends on are assumed: how much fuel
  each millimetre of follower travel is worth, how far the follower can travel, and how hard it
  pushes on the pin. The last one sets the motor size.
- **It only moves the full-load stop.** It will not change idle, cruise economy or part-throttle
  feel, and it does not touch injection timing.
- **It cannot make boost arrive sooner.** At sea level, against a well set-up pump, the bench shows
  nearly the same acceleration with less smoke. The clear gains are in thin air, on long hot climbs
  and in being able to change the tune.
- **It fails less gently than a spring.** If boost is lost, the stock spring lifts the pin to low
  fuel. A lead screw stays where it was when power went. The design answers this with hard
  mechanical stops at both ends, a position sensor on the pin, a max-fuel screw set as a fixed
  ceiling, and the stop solenoid kept as an independent shut-off. None of that has been tested.
- **Heat.** The motor sits on the pump, in a 90 to 110 &deg;C soak. Of the actuators looked at so far,
  only one automotive unit has a published rating that covers it.
- **It is only as good as its calibration.** The fuel the controller thinks it commands comes from a
  table, which is why the wideband sensor matters.
- **No finished build of this was found.** The nearest relatives are pneumatic bleed controllers
  and one forum project that stopped at the parts-ordering stage.
- **The model is simple.** It is a mean-value engine model. The smoke-against-lambda curve and the
  turbo lag are generic shapes, and how early the variable-vane turbo spools is an estimate.
- **How it was made.** The research, the model and the code were produced with an AI assistant
  (Claude) from published sources. Anything listed as assumed has not been checked on a real pump.

This is not a kit or a set of instructions. Changing the fuelling of a diesel can run it away or
overheat it.

## Try it

Download the repository (Code, then Download ZIP) and open `index.html` in a browser. There is no
install or build step. It needs an internet connection for three.js and the fonts.

To serve it locally instead:

```
python -m http.server 8451
```

In the drive view, click the picture to take the wheel: W A S D to drive, arrow keys for gears,
Q for the automatic gearbox, C for the camera (cabin, hood, chase), R to get back on the road,
F for the full window. Drag to look around and use the wheel to zoom.

![The cabin view on the mountain ramp](docs/img/drive-cabin.png)

## The plan

1. **Log first.** Fit the sensors and a logger with the pump untouched.
2. **Pneumatic trim.** A solenoid that bleeds the hose to the stock diaphragm can only take fuel
   away, for example at high exhaust temperature, and keeps every stock fail-safe.
3. **Stepper head.** The full concept.

Before any of that: measure the real pump. The list is on the page under "Build and measure". The
two measurements that decide the design are how far the follower can travel before the lever runs
out, and the force needed to push the pin down with the throttle lever held open.

The page's other tabs go deeper: how the compensator works and what each adjuster does, the full
sensor plan, what is known against what is guessed, and the sources.

---

# Technical notes

## Files

| File | What it is |
|---|---|
| `page.html` | The page body (bench, theory, sensor plan, measurement list, sources) |
| `index.html` | `page.html` wrapped as a full document. Regenerate with `python build_local.py` |
| `sim.js` | Physics model: engine, turbo, governor, pump stop, vehicle, digital controller, scenarios |
| `view3d.js` | Cutaway 3D view of the stock compensator and the digital head (three.js r128) |
| `app.js` | Bench UI: runs both trucks, log charts, dyno, set-up panels, CSV copy |
| `track.js` | The drive view's road and land as plain data: 15.8 km loop, heights, city, look-ups (runs in Node) |
| `drive.js` | Drive view: low-poly world, the two trucks, smoke, cameras, driving, autopilot |
| `voice.js` | Engine and turbo sound, sample by sample (AudioWorklet module, script fallback, Node) |
| `audio.js` | Starts the voice, runs it through the impulse response, mixes turbo and road |
| `ir.js` | Impulse response derived from the tone balance of the truck recordings |
| `idle.js` | The truck's own idle: a 3.6 s loop from each microphone, and a cabin version. Made by `build_idle.py` |
| `build_idle.py` | Cuts those loops from the recordings (constant speed, one-off sounds repaired, seamless) |
| `render_voice.js` | `node render_voice.js <dir>`: renders idle and a pull offline, to compare with the recordings |
| `validate.js` | `node validate.js stock t25` or `node validate.js tuned vnt`: checks the model against factory figures |
| `docs/img/` | The pictures on this page |

`tools/analysis/` holds the one-off scripts behind the checked-in sound data and the road: the
spectral fits that made `ir.js` (`design_ir.py`, `match2.py`) and the level table in `audio.js`
(`fit.py`, `tonality.py`, with `ltas2.json` and `positions.json` as their saved results), gear
spotting on the recordings (`gears.py`), the idle search and level match (`idle_find.py`,
`idle_render.js`, `idle_calib.py`), the hiss measurement (`hiss_check.js`) and the road checks
(`track_check.js`, `track_plot.py`). They were written to be run once; some expect files from
earlier steps beside them. The recordings themselves are not in the repository.

`index.html` stamps each script with its save time, so a plain refresh picks up edits.

## Where the model stands

Both trucks are the same mean-value model: a 2495 cc engine with speed-density air, a turbo whose
boost follows exhaust energy with a lag, the governor, the pump's full-load stop, and a 1850 kg
Defender 90. With the factory set-up and the stock T25 turbo it gives 266 N m at 1800 rpm, 83 kW at
4000 rpm, a 720 rpm idle, 135 km/h top speed, and 10.6 L/100 km with 420 &deg;C EGT at a 100 km/h
cruise, which match the factory figures and owners' reports.

The bench defaults to the truck's turbo: Allisport's Turbo Technics variable-vane unit (SKU ASE04).
Published: boost-pressure vane actuator, pre-set to 1.25 bar. How early it spools (`TURBOS.vnt` in
`sim.js`) is an estimate that a boost gauge reading can correct. The governor can be switched
between min-max and all-speed, and the digital controller has an optional pedal map and spool
assist. `EXHAUSTS` in `sim.js` holds three exhaust systems (factory, no centre silencer, straight
pipe) with their sound settings and an assumed back-pressure worth about 1 % of power.

Published or measured by others: pin travel about 10 mm, cone 9 to 5 mm and about 1 mm off-centre,
M17 x 1.0 star wheel, 70 mm diaphragm, boost 0.93 to 1.07 bar.

The main source is Ian Petersen's "Tdi VE Adjust Rev. 2". The "Factory" and "Hand-tuned" presets
on the bench follow it. Two things in it disagree with other sources and are unresolved: follower
travel (its chart shows 4 mm; a 9 to 5 mm cone and a measured Peugeot pin give 2 mm; the bench uses
2 mm) and the governor type (it describes all-speed behaviour; the workshop manual says two-speed;
the bench uses min-max).

Assumed, in `PUMP` at the top of `sim.js`: 10 mm3/stroke per mm of follower travel, spring 11 N/mm
with 39 N preload, 50 mm effective diaphragm diameter.

## Sound

Method after Ange Yaghi's open-source Engine Simulator (MIT, github.com/ange-yaghi/engine-sim):
per-cylinder exhaust pulses that also modulate noise, then an impulse response. Knock bursts and the
turbo (shaft whine, blade-pass tone, air hiss) are added here.

The reference is two microphone recordings of the truck on one drive, one in the engine bay by the
wheel well and one near the exhaust. So the bench has two listening positions, each with its own
impulse response and levels (`POSITIONS` in `audio.js`). The level of each part at idle and in a
full-load pull was fitted band by band to each recording, and the "steady" setting to how deeply
the clatter band pulses. With the truck's exhaust selected, each position is within about 1 dB of
its recording in the low, mid and high bands. It was matched by measurement, not by ear.

A third position, Cabin, has no recording behind it: it is the engine-bay sound through a bulkhead
model (flat below 160 Hz, then 7 dB per octave, with a boom near 80 Hz), with less air rush and
more wind, tyre and transfer-box noise. It is the default.

At tick-over the model is not used. Below about 900 rpm with the pedal up the bench plays the
recorded idle (`idle.js`), and the model fades in by 1300 rpm or half pedal. The loops come from
five seconds of steady idle right after the engine start. `build_idle.py` re-times them to a
constant speed, finds anything that does not repeat with the engine cycle (a latch click and a door
thump, in this case) and replaces it with the same moment from the next cycle.

The recordings carry a lot of steady broadband noise under load. It is already there in first gear
at about 26 km/h, so it is mostly air rush (induction, turbo, gas flow), not wind. The voice keeps
it as a separate "rush" part, and wind and tyre noise as another part that follows road speed. The
"Air rush and wind" slider scales both (100 % = as recorded, default 50 %), and also sets `hiss`,
the steady part of the clatter band, which near the exhaust is almost all a constant hiss from the
gas stream. Each position has a `hiss50` (its level at the slider's default): 0.2 for the exhaust,
0.6 for the engine bay, 1 for the cabin.

The exhaust is a 3.1 m pipe model (length assumed) that rings at odd quarter-wave tones, which rise
with gas temperature, followed by a silencer low-pass.

## Drive view

The two trucks run on a low-poly loop road: 4.5 km of dead-flat highway, a 1.7 km ramp at a steady
7 %, switchbacks at 7 to 9 % to a pass 325 m up, the same back down, and a city grid beside the
highway. Scripted runs play on the stretch that matches them (flat runs on the highway, towing on
the ramp, the altitude pull on the pass).

In Free drive the truck picked above the pump view is driven here, and the land under it sets
`env.grade`, extra rolling resistance off the tarmac (`env.crrAdd`) and the height climbed
(`env.altAdd`). Free drive has an automatic gearbox (`autoShift`) that holds a gear under load; in
the wrong gear on a climb the engine lugs. Without the keyboard focus an autopilot keeps to the
loop with the pedal where the Pedal slider is, so the pump settings can be changed while it drives.
The other truck gets the same pedal, gear and road and is drawn at the distance it has gained or
lost. The three cameras are tied to the three listening positions. Smoke puffs follow the model's
opacity figure, drawn darker than that figure alone would give.

The trucks are a low-poly Defender 90 station wagon shaped from photos of the real one: 3.72 m body,
waist at 1.30 m, gutter at 1.86 m, roof at 2.03 m, screen raked 24 degrees, cab sides leaning in,
flat wing tops with only the bonnet sloping, white roof with alpine windows, 0.82 m tyres. The
truck you sit in is green with its pump's colour on the spare wheel; the other is orange (stock
pump) or blue (digital head).
