# Digital boost compensator for the Bosch VE pump

A concept study and a browser test bench for one question: what if the spring-and-diaphragm boost
compensator on a mechanical diesel injection pump were replaced by a small motor and a controller
that measures the air going into the engine?

The truck behind it is a 1995 Land Rover Defender 90 with the 300Tdi engine and its Bosch VE pump
(0 460 414 098, VE4/11F2000R509, Land Rover ERR4419).

![The drive view: two identical trucks side by side, floored at low revs. The green one, on the stock pump, trails black smoke; the blue one, on the digital head, does not. The pump's cutaway runs in the corner](docs/img/drive-view.png)

*The bench's drive view: both trucks floored in third gear below 1500 rpm on the 7 % ramp, about 260 m
up. The green truck has the stock pump, hand-tuned, and smokes until boost arrives (79 % opacity,
estimated). The blue one has the digital head in Road mode (about 4 %).*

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

![The test bench part-way through a third-gear pull at sea level: pump cutaway on the left, run controls and live readings for both trucks on the right](docs/img/bench.png)

What is in it:

- **Scripted runs** such as a third-gear pull, a standing start, an overtake in 5th, towing up a hot
  grade, and the same pull at 3000 m. Both trucks are logged on eleven charts, and the log copies out
  as CSV in the columns a real logger would write.
- **Set-up panels** for the stock pump (the same adjustments you would turn by hand) and for the
  digital map (lambda floor, torque ceiling, EGT limit, modes, optional pedal map and spool assist).
- **A virtual dyno**: full pedal at each speed, held until boost and exhaust temperature settle.
- **A drive view**: a low-poly loop road with a flat highway, a 7 % ramp, switchbacks to a pass and a
  small city. In Free drive you take the wheel (W A S D), and the land under the truck sets the
  grade and altitude the engine model sees. The truck has real gearing with low range, tyres that
  grip according to the surface and the weight on each wheel, and an off-road trail to try them on:
  gravel, lakeside mud, a ford, and a hill climbed in pitches of up to 38 %.
- **Sound**: the engine and turbo are synthesised from the model's state and shaped to recordings of
  the real truck. The idle is the truck's own.

![Data log of a third-gear pull at sea level: boost, fuel, lambda, smoke, EGT, torque, speed, pin position, injection timing and peak cylinder pressure for both trucks](docs/img/log-sea-level.png)

*A third-gear pull at sea level, with the settings the bench opens with: orange is the stock pump,
hand-tuned, blue the digital head in Road mode. The stock pump smokes visibly for about 1.7 seconds
while boost builds. After that the two pull nearly alike.*

![The same data log at 3000 m](docs/img/log-3000m.png)

*An extra case: the same pull and settings at 3000 m. The stock pump gives its sea-level fuel into
thin air and smokes until boost arrives; the digital head holds the fuel to the air it measures.*

## What it could gain

Results from the model (`node validate.js tuned vnt`): a hand-tuned stock pump against the digital
head, both with the truck's variable-vane turbo. "Smoke" is exhaust opacity estimated from lambda;
it becomes visible at about 15 %.

| Run | Stock pump | Digital head, Road mode |
|---|---|---|
| Third-gear pull, sea level, 1300 to 4000 rpm | 9.9 s, peak smoke 72 % | 9.7 s, peak smoke 4 % |
| Same pull at 3000 m | 12.1 s, peak smoke 96 %, exhaust to 786 &deg;C | 11.9 s, peak smoke 10 %, exhaust held at 700 &deg;C |
| Towing up a hot mountain grade | peak smoke 96 %, exhaust to 751 &deg;C, 83.7 km/h at the end | peak smoke 4 %, exhaust held at 706 &deg;C, 78.3 km/h at the end |

Read those as the kind of behaviour to expect, not as predictions. On the towing climb the digital
head is the slower of the two: it gives up fuel to hold the exhaust temperature it was told to
hold, where the stock pump keeps fuelling. In words:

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

![Virtual dyno at sea level, digital head in Road mode: torque, power, lambda, EGT, burn timing and peak cylinder pressure at full load for both trucks](docs/img/dyno.png)

*The virtual dyno at sea level with the digital head in Road mode, the bench's default: 289 N m and
92 kW for the hand-tuned stock pump, 279 N m and 103 kW for the digital head. Below about
1300 rpm the smoke limit holds the digital head back, and up to 2400 rpm its 68 mm3 ceiling sits just
under what the stock pump gives. Above that the stock pump's delivery falls away and the digital
head's does not.*

![The same dyno with the digital head in Sport mode](docs/img/dyno-sport.png)

*The same in Sport mode: 298 N m and 107 kW, with the exhaust 30 to 55 &deg;C hotter than in Road
mode up to 4000 rpm.*

## Weaknesses and open questions

- **Nothing is built or measured.** The stock pump's fuel figures come from Bosch's test sheet, but
  three things the design depends on are still assumed: how far the follower travels on the pin,
  how much of the test-bench fuel does work in the engine at high revs, and how hard the follower
  pushes on the pin. The last one sets the motor size.
- **It only moves the full-load stop.** It will not change idle, cruise economy or part-throttle
  feel, and it does not touch injection timing. (The bench can try timing as a separate question.
  In the model it is a modest lever: a few percent of torque, paid for in cylinder pressure. See
  "Injection timing and nozzles" below.)
- **It cannot make boost arrive sooner.** At sea level, against a well set-up pump, the bench shows
  nearly the same acceleration with less smoke. The clear gains are in thin air, on long hot climbs
  and in being able to change the tune.
- **It fails less gently than a spring.** If boost is lost, the stock spring lifts the pin to low
  fuel. A fine lead screw stays where it was when power went, and whether a spring can push back
  the coarse one now proposed is not known. The design answers this with hard mechanical stops at
  both ends, a position sensor on the pin, a max-fuel screw set as a fixed ceiling, and the stop
  solenoid kept as an independent shut-off. None of that has been tested.
- **Heat.** The motor sits on the pump, in a 90 to 110 &deg;C soak. Of the actuators looked at so far,
  only one automotive unit has a published rating that covers it.
- **It is only as good as its calibration.** The fuel the controller thinks it commands comes from a
  table, which is why the wideband sensor matters.
- **No finished build of this was found, though the idea is old.** Bosch and Daimler-Benz patented
  a stepper on the full-load stop in the 1980s. The nearest relatives in owners' hands are
  pneumatic bleed controllers and one forum project that stopped at the parts-ordering stage.
- **The model is simple.** It is a mean-value engine model. The smoke-against-lambda curve and the
  turbo lag are generic shapes, and how early the variable-vane turbo spools is an estimate.
- **How it was made.** The research, the model and the code were produced with an AI assistant
  (Claude) from published sources. Anything listed as assumed has not been checked on a real pump.

This is not a kit or a set of instructions. Changing the fuelling of a diesel can run it away or
overheat it.

## What others have built and published

A search of patents, Bosch workshop literature and the Land Rover, VW, Cummins and Toyota owner
communities is written up in [docs/research.md](docs/research.md). In short:

- **Bosch patented the idea in the 1980s**: a stepper on the full-load stop, in one version with a
  follower pin riding a motor-driven cone. The patents find an end stop and count steps from it,
  keep the governor's force off the motor, and (Daimler-Benz) put fixed stops just outside the
  working range. Fixed stops are already part of this design; homing should be.
- **Other communities' exhaust temperature limits agree with the bench's modes.** Their smoke
  limits only partly do: Toyota owners run leaner at full load than the Road, Tow and Sport modes
  allow, and VW's factory limit sits between Road and Sport.
- **VW owners fit this pump to their engines**, and the static timing they quote agrees with
  Bosch's sheet.
- **Bosch has its own names** for what Cummins owners call the AFC, the fuel pin and the star
  wheel, which helps in finding its workshop instructions.
- **Not found**: degrees of timing per millimetre of timing piston from Bosch, the compensator's
  spring rate, or a cylinder pressure limit for this engine.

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

For the rough stuff: Space stamps on the brakes (S brakes firmly without locking the wheels on dry
tarmac), Shift is the clutch (hold it, rev, let go), L is low range, X locks the centre
differential, and + and - set a pedal position that stays put, for crawling. The buttons under the
view start you on the highway, the pass, in the city, on the trail or on the sand, and switch
between dry and wet.

![The cabin view on the mountain ramp](docs/img/drive-cabin.png)

## The plan

1. **Log first.** Fit the sensors and a logger with the pump untouched.
2. **Pneumatic trim.** A solenoid that bleeds the hose to the stock diaphragm can only take fuel
   away, for example at high exhaust temperature, and keeps every stock fail-safe.
3. **Stepper head.** The full concept.

Before any of that: measure the real pump. The list is on the page under "Build and measure". The
two measurements that decide the design are how far the follower can travel before the lever runs
out, and the force needed to push the pin down with the throttle lever held open.

A first parts list for the logger, the controller box and a bench actuator, with what still has to
be measured before the head itself can be ordered, is in [build-parts.md](build-parts.md).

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
| `track.js` | The drive view's road and land as plain data: 15.8 km loop, heights, city, the lake, the 3.4 km off-road trail and its fine grid of ground, look-ups (runs in Node) |
| `chassis.js` | Chassis and tyres for the truck you drive: weight on each wheel, grip by surface, open differentials, wheelspin, slides, locked brakes (runs in Node) |
| `drive.js` | Drive view: low-poly world, the two trucks on live axles, smoke, dust and tyre marks, rain, cameras, driving, autopilot |
| `voice.js` | Engine and turbo sound, sample by sample (AudioWorklet module, script fallback, Node) |
| `audio.js` | Starts the voice, runs it through the impulse response, mixes turbo and road |
| `ir.js` | Impulse response derived from the tone balance of the truck recordings |
| `idle.js` | The truck's own idle: a 3.6 s loop from each microphone, and a cabin version. Made by `build_idle.py` |
| `build_idle.py` | Cuts those loops from the recordings (constant speed, one-off sounds repaired, seamless) |
| `render_voice.js` | `node render_voice.js <dir>`: renders idle and a pull offline, to compare with the recordings |
| `validate.js` | `node validate.js stock t25` or `node validate.js tuned vnt`: checks the model against factory figures |
| `docs/research.md` | What others have built and published: patents, Bosch instructions, other pump communities |
| `docs/img/` | The pictures on this page |

`tools/analysis/` holds the one-off scripts behind the checked-in sound data and the road: the
spectral fits that made `ir.js` (`design_ir.py`, `match2.py`) and the level table in `audio.js`
(`fit.py`, `tonality.py`, with `ltas2.json` and `positions.json` as their saved results), gear
spotting on the recordings (`gears.py`), the idle search and level match (`idle_find.py`,
`idle_render.js`, `idle_calib.py`), the hiss measurement (`hiss_check.js`) and the road checks
(`track_check.js`, `track_plot.py`). They were written to be run once; some expect files from
earlier steps beside them. The recordings themselves are not in the repository.

`node tools/analysis/timing_check.js` prints what the timing sketch says: the factory pump's timing
through the speed range, what a change of static timing or nozzle does, and the digital head with
timing under the controller.

Two of them are tests worth re-running after a change to the handling or the trail.
`node tools/analysis/chassis_check.js` drives `sim.js` and `chassis.js` together on plain test
grounds: clutch dumps and full-lock circles on each surface, stops from speed, steady corners, a
swerve, climbs, tick-over crawl, descents and top speed. `node tools/analysis/trail_check.js` prints
the trail's profile and checks its ground against the land around it.

`index.html` stamps each script with its save time, so a plain refresh picks up edits.

## Where the model stands

Both trucks are the same mean-value model: a 2495 cc engine with speed-density air, a turbo whose
boost follows exhaust energy with a lag, the governor, the pump's full-load stop, and a 1850 kg
Defender 90. With the factory set-up and the stock T25 turbo it gives 266 N m at 1800 rpm, 83 kW at
4000 rpm, a 720 rpm idle, 135 km/h top speed, and 10.6 L/100 km with 420 &deg;C EGT at a 100 km/h
cruise, which match the factory figures and owners' reports.

The bench defaults to the truck's turbo: Allisport's Turbo Technics variable-vane unit (SKU ASE04).
Published: boost-pressure vane actuator, pre-set to 1.25 bar. How early it spools (`TURBOS.vnt` in
`sim.js`) is an estimate that a boost gauge reading can correct. The intercooler is Allisport's
full-size unit (SKU AS04-3: a core of 320 by 500 by 55 mm, 51 mm pipes). No temperature or
pressure-drop figure is published for it, so the share of the compressor's heat it removes
(`intercoolerEff`, 0.72) is assumed. At full load a point of it is worth about 3 &deg;C of exhaust
temperature. At sea level it does not change torque with the mechanical compensator, because the
pump sets the fuel. It matters where the digital controller is held back by exhaust temperature: on
the towing climb the digital truck ends at 70.0, 73.6 and 77.2 km/h with 0.65, 0.72 and 0.80. A
charge temperature sensor in the manifold replaces the assumption. The governor can be switched
between min-max and all-speed, and the digital controller has an optional pedal map and spool
assist. `EXHAUSTS` in `sim.js` holds three exhaust systems (factory, no centre silencer, straight
pipe) with their sound settings and an assumed back-pressure worth about 1 % of power.

The stock pump follows Bosch's test-specification sheet for this pump number, 0 460 414 098
(VE4/11F2000R509, sheet "Rover", edition 02.94; a scan is in the Internet Archive's "Bosch
W-Archive", file WP-115). The sheet gives pump speeds, half the engine's, and quantities collected
on a test bench at full lever. At engine speeds: 36 to 37 mm3 a stroke at 1000 rpm with no boost,
51 to 52 at 1600 rpm with 0.3 bar on the compensator, and with 1.0 bar 61.6 to 66.6 at 1800 rpm,
66.5 to 67.5 at 2800, 64 to 68 at 4000, 55 to 59 at 4200, 7 to 17 at 4800 and nothing by 5200.
Compensator stroke 7.0 mm, static timing 1.54 mm of plunger lift. `node validate.js` prints the
model's factory pump against each of those points; all are inside the sheet.

What the sheet cannot say is how much of that fuel does work in the engine. Taken whole, 66 mm3 at
4000 rpm would need about 320 g/kWh at the factory's 83 kW and an exhaust far hotter than a stock
engine shows. So the model lets a falling share of the bench quantity count as speed rises (`EN_V`
in `sim.js`: all of it at 1800 rpm, 82 % at 4000), and gives the burned fuel less work as the
quantity rises (`loadEff`: 11 % less at the factory's 64 mm3 than at a 33 mm3 cruise). Both are
fitted so the factory torque and power come out, and both are assumptions: the model treats the
missing share as fuel not delivered, and it could as well be fuel that burns too late, which would
make the exhaust hotter than shown. A logged full-throttle pull with lambda, boost and exhaust
temperature would settle it.

Published or measured by others: cone 9 to 5 mm over about 10 mm and about 1 mm off-centre,
M17 x 1.0 star wheel, 70 mm diaphragm, boost 0.93 to 1.07 bar. The nylon spacer under the diaphragm
sets the pin's travel: Bosch's repair instructions pick its height as the gap measured at rest
less the stroke on the test sheet. The bench has a slider for it (7.0 mm of travel as built, up to
10 mm with no spacer).

The main source is Ian Petersen's "Tdi VE Adjust Rev. 2". The "Factory" and "Hand-tuned" presets
on the bench follow it. Two things in it disagree with other sources and are unresolved: follower
travel (its chart shows 4 mm; a 9 to 5 mm cone and a measured Peugeot pin give 2 mm; the bench uses
2 mm) and the governor type (it describes all-speed behaviour; the workshop manual says two-speed;
the bench uses min-max).

In `PUMP` at the top of `sim.js`: 18.4 mm3/stroke per mm of follower travel (only its product with
the cone's slope is fixed by the sheet: about 26 mm3 over the 7 mm stroke; with a 4 mm cone it
would be half), a spring of 10.7 N/mm with 19.6 N preload (the sheet fixes one point, the pin half
way down at 0.3 bar; that it starts to move at 0.1 bar is assumed), and a 50 mm effective diaphragm
diameter (assumed).

Gearing is the Defender's: R380 gearbox 3.692 / 2.132 / 1.397 / 1.000 / 0.770 and 3.429 reverse,
LT230 transfer box 1.410 high and 3.320 low, 3.54 axles. (First gear was 3.321 until 2026-11-29,
which is the V8 and Discovery box; the ratios here come from parts suppliers' and owners' tables,
not from a Land Rover document.)

`TRIMS` in `sim.js` holds two bodies. Factory is the 1850 kg truck the published figures belong to
(CdA 1.85 m2, rolling resistance 0.017). As driven is the real truck and is what the bench opens
with: drag coefficient 0.75 against 0.66 bare, from a wind-tunnel simulation of it with its snorkel,
A-bar, light bar and roof gear, and, assumed, 80 kg of fittings and all-terrain tyres at 0.020
rising with the square of speed (35 % more at 130 km/h). On the level, with the VNT and the
hand-tuned pump, the factory body reaches 141 km/h and the as-driven one 129 km/h (147 and 133 with
the digital head). The owner's own experience is that it stops gaining at about 130. Down the 9 %
side of the pass with the pedal down either reaches 162 to 165 km/h, where the governor is cutting
the fuel (about 4300 to 4400 rpm in fifth).

Over-revving: the governor starts to take fuel off at about 4080 rpm and has taken all of it by
about 5000 (Bosch's sheet: 0.075 mm3 less for every rpm past the break-away), so the engine cannot
over-speed itself in any gear. Only the wheels can drive it faster, down a hill or after a change
down at speed. The model then has no fuel and friction that climbs steeply past 4800 rpm (an
assumed shape standing in for valve float and pumping losses), shows an over-rev warning, and in
Free drive refuses a gear that would put the engine past 5200 rpm. There is no damage model.

In Free drive the powertrain has a clutch and a wheel speed of its own (`stepTraction` in
`sim.js`): engine speed follows the wheels, not the road, so spinning wheels rev the engine. Each
step `chassis.js` tells it how much drive the tyres can take, and what they give once they slip.
With the clutch up and the pedal up the idle spring adds fuel as the revs sag, so the truck pulls
away and crawls at tick-over (5.6 km/h in high first, 2.4 km/h in low first, also up a 25 % slope).
Braking with the pedal up, the model's driver puts the clutch down as the revs near idle; without
that the idle governor fights the brakes, and in low first it wins. For crawling, the + and - keys
(or the page's Pedal slider) set a pedal position that is held, a hand throttle, until W, S or
Space is touched. With the min-max governor the pedal sets fuel, not speed, so in low first on the
level up to 8 % is still the 2.4 km/h tick-over crawl, 10 % is 5.8 km/h and 14 % is 10.6 km/h;
the all-speed governor option makes the same keys set a speed.
Scripted runs do not use any of this: their tyres never slip.

Three figures here were set from the owner's account of the real truck, on 2026-11-29, and are
assumptions with nothing measured behind them:

- **Rotating inertia of the engine, 0.40 kg m2** (`ENGINE_I`; it was 0.28). He found it revved too
  quickly. In neutral with the pedal stamped it now takes 0.70 s from idle to 4000 rpm (it took
  0.51), and first gear takes 2.5 s to get there from rest. It also slows the scripted runs a
  little: the standing start to 100 km/h takes about 0.45 s longer.
- **Smoke when lugging** (`lugPenalty`). Below about 1200 rpm the same mixture now smokes far more,
  for the pump's falling injection pressure. Floored in fourth with the hand-tuned stock pump:
  24 % opacity from 1150 rpm, 44 % from 1000, and solid black from 800. The digital head's smoke
  limit uses the same rule, so it stays at 4 % and gives up torque for it (128 N m against 163 at
  800 rpm). The standing-start run now shows a black puff as the clutch bites (96 % for an
  instant; it showed 36 %).
- **Torque through a dumped clutch, 440 N m** (`CLUTCH_T`). Enough to break the tyres loose in
  first gear and not in second.

Exhaust temperature. The owner's gauge reads Fahrenheit, from a probe before the turbo in the EGR
blanking plate. It has shown 850 F (454 C) at most in ordinary driving, and he expects about
1000 F (538 C) if he held full throttle. With the bench's defaults the model gives 711 F after two
seconds of full throttle from an 80 km/h cruise, 1027 F after five, and settles at 1136 F (614 C)
with the stock pump and 1172 F (633 C) with the digital head. That is hotter than before the pump
was refitted to Bosch's sheet (it settled at 1027 F), because the sheet's fuel quantities are
higher than the ones first assumed: the "Hand-tuned" preset now gives 67 mm3 a stroke at 2800 rpm
and 1.25 bar, lambda 1.63. Nothing measured on the truck confirms either figure yet; a held
full-throttle pull with an eye on the gauge would. The bench shows both scales. More fuel costs
(2800 rpm, full load): the max-fuel screw at 40 gives 70.5 mm3, lambda 1.54, 646 C and 81 kW; at
44, 74 mm3, lambda 1.47, 676 C and 84 kW. Thinning the spacer does the same from the other end:
with none, 77 mm3, lambda 1.41 and 700 C (1292 F) at 2800 rpm, and 82 mm3 with 731 C at 1800.

## Injection timing and nozzles

The concept leaves injection timing alone. The bench can still ask what timing would be worth. Two
sliders act on both trucks: the pump's static timing (plunger lift at TDC, the figure a dial gauge
in the back of the pump reads) and the flow of the injector nozzles. The digital side has an
optional timing control, a valve on the pump's timing device as Bosch's electronic VE pumps have,
which injects earlier than the pump's own curve until a cylinder pressure limit is reached. Charts
and readouts show where injection starts, where half the fuel has burned, and the peak pressure.

**Published or measured.** Static timing is 1.54 mm of plunger lift at TDC (1.40 mm on engines with
electronic EGR; Bosch's sheet and the workshop manual). The same sheet gives the timing device's
travel: 1.1 to 1.9 mm at 2400 engine rpm, 3.5 to 3.9 at 3200, 5.2 to 6.0 at 4000. A straight line
through those reaches zero at about 1850 rpm, so below peak-torque speed the pump runs on its
static timing alone. Bosch's booklet on these pumps gives the device's ceiling as 24 crank degrees
and describes the electronic version's valve and needle-lift feedback. Land Rover sold such a
300Tdi (the "EDC" engine of the automatic Discovery). Allisport's fitting instructions for the
intercooler say a slight advance of the timing can help, without giving an amount.

**How it is worked out.** Start of delivery at the pump, a lag to the nozzle, an ignition delay
from the gas the fuel meets (Watson's fit), then a burn in two parts: the fuel that arrived during
the delay at once, the rest over the injection and a tail. A single-zone closed cycle (compression,
heat release, heat to the walls after Woschni, expansion) gives the work, the wall loss and the peak
pressure. The factory timing with the factory nozzles is the calibration: with those, every figure
on this page is unchanged. For any other setting the cycle is run twice, as set and as factory, at
the same speed, fuel and air, and only the difference is applied: to torque, to the share of the
fuel's energy that leaves in the exhaust (so to exhaust temperature and to the turbine), and a
little to smoke.

**Assumed** (`TIMING` in `sim.js`): the crank degrees in a millimetre of device travel (2.5;
figures from other VE pumps are 2.1 for VW, 2.5 for Cummins and at most 2.8 from Toyota's travel
under Bosch's ceiling, none measured on this pump: see [docs/research.md](docs/research.md)) and in a millimetre of plunger lift (10,
from another VE pump); where the factory burn sits (it starts about 2 degrees after TDC at peak
torque, later than best torque, as engines of that time were timed for noise and NOx); the lag,
the injection's length and the burn's shape. With 2.5 degrees per millimetre the device keeps the
middle of the burn within half a degree of where it was at peak torque, all the way to 4000 rpm,
which is what it is there to do (the bench used 2.9 until December 2026, which let it drift 2
degrees early). The figure is geometry: 114.6 divided by the millimetres between the pump shaft's
centre line and the timing piston's, worked out from how the device is built and not taken from
Bosch, so a ruler on the pump would replace it. As a check on the whole, a degree of timing comes
out at 0.4 to 0.9 % of torque, 3 to 5 bar of peak pressure and 7 to 9 &deg;C of exhaust temperature
(hand-tuned pump, VNT). Published tests of comparable engines report 0.5 to 1 %, 4 to 5 bar and 5 to 10 &deg;C.

**What it says** (hand-tuned pump, VNT, full load; `node tools/analysis/timing_check.js`):

| Static timing | Torque at 1400 / 2800 / 4000 rpm | Exhaust temperature | Peak cylinder pressure |
|---|---|---|---|
| 1.34 mm, about 2&deg; later | -1.1 / -1.8 / -1.8 % | +18 / +19 / +16 &deg;C | -10 / -8 / -7 bar |
| 1.54 mm, Bosch's setting | 282 / 264 / 221 N m | 648 / 617 / 607 &deg;C | 141 / 140 / 137 bar |
| 1.64 mm, about 1&deg; earlier | +0.4 / +0.8 / +0.8 % | -7 / -9 / -8 &deg;C | +5 / +4 / +3 bar |
| 1.74 mm, about 2&deg; earlier | +0.7 / +1.5 / +1.6 % | -13 / -18 / -15 &deg;C | +9 / +9 / +7 bar |

In the 80 to 110 km/h overtake in 5th that is 18.0 s at two degrees earlier, 18.7 s as set and
19.6 s at two degrees later, with the truck as driven.

- **Timing is a modest lever.** Best-torque timing is 8 to 12 degrees earlier than the factory
  setting from 1800 rpm up. It is worth 3.5 to 5 % of torque and an exhaust 60 to 80 &deg;C cooler, and
  it takes the peak pressure from about 140 to about 180 bar. Over the range of the device figure
  (2.1 to 2.9 degrees per millimetre) the gain at 4000 rpm is between 7 and 3 %, and two degrees
  either way does the same as in the table.
- **It is not where the missing fuel went.** The model leaves out 18 % of the bench quantity at
  4000 rpm to match the factory's power (`EN_V`). Late burning that timing could recover is a few
  percent, so most of that share is something else: fuel not delivered through real injectors at
  speed, or a longer burn than the sketch draws.
- **The truck already runs above factory pressure.** The model puts the factory engine at up to
  about 125 bar at full load and the hand-tuned pump with 1.25 bar of boost at about 140. Every
  degree earlier adds 3 to 5 bar to that. No limit for this engine was found, so the bench's
  150 bar default for the timing control is an assumption.
- **Timing control on the digital head** has modest room at sea level for that reason: held to
  150 bar it gives 1.5 to 2.6 % more torque from 1800 rpm up, with the exhaust 17 to 34 &deg;C cooler.
  It does more where
  the digital head is held back by exhaust temperature and the air is thin, because cylinder
  pressure is lower there. On the towing climb (1800 m, 35 &deg;C) with up to 6 degrees it ends at
  77.9 km/h against 73.6, the exhaust peaking at 682 &deg;C against 707; the stock pump ends at
  78.1 km/h with its exhaust at 740 &deg;C.
- **Nozzles.** Two parts catalogues (not Bosch) list the factory nozzle, DSLA 145 P 366, with five
  holes of 0.26 mm, and the International HS 2.8 nozzle sold as an upgrade for this engine,
  DSLA 140 P 1112, with five of 0.215 mm: 68 % of the area. No flow figure is published for
  either, sellers describe the 2.8 nozzle as flowing more, and no before-and-after measurement was
  found. The model only knows flow: less of it takes longer to pass the fuel, which at 68 % costs
  2 to 8 % of torque and adds 23 to 55 &deg;C from 1400 to 4000 rpm. It does not model the finer spray
  a higher injection pressure gives, which may be the whole point of that nozzle, so the slider
  shows one half of the trade and should not be read as a verdict on it.

A clamp-on pickup on an injector pipe, logged against a crank signal, would replace most of the
assumptions here with the engine's real start of injection through the speed range.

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

The tyres have sounds of their own in Free drive (`buildTyres` in `audio.js`), all made from noise
with no recording behind them: a screech for rubber sliding on tarmac (two narrow bands whose pitch
rises with the slide, chopped into chirps when the back axle tramps), a crunch of many small bursts
on gravel and dirt, a hiss on sand and on wet roads, a low rumble in mud, and a splash in the ford.
Their levels were set by measurement against the engine's (a four-wheel lock-up about as loud as the
engine at full load, gravel at 50 km/h about a third of that) and have not been judged by ear.

## Drive view

The two trucks run on a low-poly loop road: 4.5 km of dead-flat highway, a 1.7 km ramp at a steady
7 %, switchbacks at 7 to 9 % to a pass 325 m up, the same back down, and a city grid beside the
highway. Scripted runs play on the stretch that matches them (flat runs on the highway, towing on
the ramp, the altitude pull on the pass).

In Free drive the truck picked above the pump view is driven here, and the land under it sets
`env.grade`, extra rolling resistance off the tarmac (`env.crrAdd`) and the height climbed
(`env.altAdd`). Free drive has an automatic gearbox (`autoShift`) that holds a gear under load; in
the wrong gear on a climb the engine lugs.

### Grip, and what the truck does with it

`chassis.js` moves the truck you drive. Each wheel stands on its own patch of ground and gets its
grip from the surface under it and the weight on it. The weight shifts with braking, drive and
cornering, with the slope and bank of the ground, and with ground that is twisted between the
axles. A tyre's sideways force grows with slip angle to a peak and then eases to the sliding value;
drive and braking use the grip first. A wheel that spins or is locked just slides: its force points
against the way its tread moves over the ground, so it steers nothing.

| Surface | Grip, dry | Wet | Left when sliding | Extra rolling resistance |
|---|---|---|---|---|
| Tarmac | 1.00 | 0.62 | 76 % | none |
| Rock | 0.78 | 0.50 | 82 % | 0.02 |
| Dirt | 0.62 | 0.42 | 86 % | 0.022 |
| Gravel | 0.60 | 0.52 | 88 % | 0.018 |
| Grass | 0.55 | 0.36 | 85 % | 0.035 |
| Sand | 0.45 | 0.50 | 95 % | 0.14 |
| Mud | 0.32 | 0.27 | 92 % | 0.11 |

These are typical figures for all-terrain tyres, not measurements of this truck. They are the
grip along the tyre, for braking and drive. Sideways a tall all-terrain tyre holds less: 82 % of
that. A tyre also grips less for its weight the harder it is loaded (15 % less at twice its share),
and the front axle carries 58 % of the body's lean, so the outside front tyre gives up first. On
dry tarmac the truck corners at about 0.65 g and then pushes wide.

The three differentials are open, as on the Defender. An axle gives both its wheels the same
torque, so it pushes no harder than twice what its lighter wheel can hold, and the centre
differential does the same between the axles until it is locked. That one rule produces most of
what the real truck does. Measured with `chassis_check.js`:

- **Dry tarmac, wheel hard over, clutch dumped in first, pedal held.** With the centre
  differential locked the wheels run more than 11 km/h faster than the road for 0.6 s and the back
  axle tramps a few times. With it open, one inside front wheel carries on spinning for over two
  seconds. Either way the tail does not step out: the truck pushes wide, circling at 33 km/h on a
  radius of about 15 m with the wheels pointing round one of 5 m.
- **The same in second gear.** No wheelspin. The revs are dragged from 4580 to about 1000 rpm in
  0.8 s and the truck lurches to 16 km/h. In third they fall to 545 rpm in a cloud of smoke.
- **Steering held over at speed.** The lock winds on as long as the key is held. From 76 km/h it
  reaches 0.65 g after a second at 8 degrees of lock; held on to 13.5 degrees the front tyres
  slide at 3.5 m/s, the rear ones not at all, and the truck holds 0.61 g and runs wide.
- **Gravel, centre differential locked, wheel hard over, floored.** It spins round, 1.4 turns in
  ten seconds. With the centre open it circles with the tail about 5 degrees out.
- **Sand, mud or wet grass, locked, floored on full lock.** All four wheels spin and the truck
  turns round on the spot, about two full turns in ten seconds. With the centre differential open
  only one axle spins and it runs a wide circle.
- **Brakes.** S asks for 0.68 g, which stops from 100 km/h in 58 m on dry tarmac without locking a
  wheel. Space asks for more than any tyre has: the wheels lock (there is no ABS), the truck slides
  53 m and turns about 20 degrees to the left, because the driver's weight is on the left. In the
  wet both take 78 m, and the firm one already locks the front wheels.
- **Climbs.** Low first holds 2.3 km/h up 25 % at tick-over. On a 35 % dirt slope with the pedal
  held down, the front axle spins if the centre differential is open (14 m gained in 20 s); locked,
  the truck climbs (44 m). 55 % is beyond dry dirt. In mud it climbs 10 % and not 18 %.

The driver in the model eases the pedal when the wheels spin on a climb (a keyboard pedal is all or
nothing), unless the clutch was dumped. Not modelled: roll-over, tyre sidewalls, the wind-up of a
locked centre differential on tarmac, and anything a locking axle differential or traction control
would do.

![Wheels locked on the highway: black lines and tyre smoke, and the nose swinging left](docs/img/skid-marks.jpg)

### The trail, the lake and the rain

![The rock steps on the trail, a 32 % pitch, in low range with the centre differential locked](docs/img/trail-rock-steps.jpg)

East of the town a lake lies in the basin, with a flat of sand on its far shore. The trail
(`TVERT` in `track.js`) starts at the town's east edge: 380 m of wide gravel, 450 m of mud ruts
along the lake's north shore with a 40 m ford, sand, then the hill behind in pitches of 20, 30 and
25 %, with ruts, rock steps, a stretch of alternating humps a wheelbase apart that twists the
axles, an off-camber traverse, a hairpin, and a last pitch that reaches 38 %, to a lookout 325 m
up. It follows the land's own heights, smoothed. The land mesh has 14 m cells, far too coarse for
ruts, so the trail carries its own grid of ground (0.8 m along, 13 points across), which both the
picture and the tyres use.

A test driver that follows the trail at 14 to 18 km/h reaches the lookout in the dry: in 900 s
with a second of wheelspin in low range with the centre differential locked, and in high range
with the centre open with about 100 s of it. In the wet, in low range and locked, it gets as far
as the last pitch (41 % on wet rock) and stops there.

![The mud ruts along the lake shore](docs/img/trail-mud.jpg)

The axles are drawn as live axles: each leans to the ground under its own two wheels, up to the
limit of the springs, and the body rides on them with a 1.4 Hz bounce. Wheels turn at their own
speeds, so a spinning or locked wheel shows. Loose ground throws dust or clods, a sliding tyre on
tarmac smokes and leaves a black line, and rain brings spray and a grey sky. Without the keyboard focus an autopilot keeps to the
loop with the pedal where the Pedal slider is, so the pump settings can be changed while it drives
(a lap in 563 s dry and 612 s wet at 70 % pedal, within 1.3 m of its lane, without a slide).
The buttons under the view do not take the keyboard away, so the truck stays driven while you
change camera, weather or range. Clicking anywhere else lets go of the wheel. The autopilot then
takes over only if the truck is on the road and pointing along it, easing across to its lane over
a few seconds (0.3 g at most from the middle of the highway at 77 km/h) and turning the wheel no
faster than a driver would; anywhere else it straightens the wheel and brakes gently to a stop.
The other truck gets the same pedal, gear and road and is drawn at the distance it has gained or
lost. The three cameras are tied to the three listening positions. Smoke puffs follow the model's
opacity figure, drawn darker than that figure alone would give.

The trucks are a low-poly Defender 90 station wagon shaped from photos of the real one: 3.72 m body,
waist at 1.30 m, gutter at 1.86 m, roof at 2.03 m, screen raked 24 degrees, cab sides leaning in,
flat wing tops with only the bonnet sloping, white roof with alpine windows, 0.82 m tyres. The
truck you sit in is green with its pump's colour on the spare wheel; the other is orange (stock
pump) or blue (digital head).
