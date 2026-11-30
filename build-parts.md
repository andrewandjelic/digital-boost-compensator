# Parts list for a first build

Prices and stock were read on 2026-11-30, in US dollars. In the "Checked" column, **checked**
means the seller's page was opened and the figure read again after the sourcing pass; **research**
means it came from the sourcing pass and was not re-opened, so treat it as approximate. Nothing here
has been ordered. Like the rest of this project, the list was put together with an AI assistant.

The list follows the plan's own order: a logger first, a bench actuator alongside it because it is
cheap, and the parts of the head itself only after a few measurements.

## What the sourcing changed

1. **The size 11 stepper first named on the page is too weak at speed.** Haydon Kerk's own curves put the size 11
   double stack at about 27 to 30 N at 30 mm/s, and that is on a 40 V supply. Its 90 to 133 N ratings
   are for slow moves on fine leads. The pick below is a NEMA 14 with a coarse 6.35 mm lead.
2. **Lead matters more than motor size on 12 V.** A fine 2.54 mm lead needs about 700 rpm for
   30 mm/s, which by a rough estimate wants about 14 V at full current. The 6.35 mm lead needs 283 rpm
   and about 7 V, so 12 V is enough.
3. **A coarse lead is not self-locking.** The spring and the follower can push the pin back when the
   motor is off. That costs a holding current, but it also means a strong enough spring could lift
   the pin to low fuel on a power loss, which is the fail-safe the design is missing. This is an
   estimate to test on the bench, not a result.
4. **No affordable stepper has a published rating for the heat on the pump.** "Class H, 180 °C"
   motors exist for about $11 to $18, but they are rotary only and the figure is the winding
   insulation, not the surrounding air. The only actuator found with a real rating (125 °C, 150 °C
   short term) is Hella's rotary turbo actuator. So the temperature on the compensator cover needs
   logging before the engine-bay actuator is chosen.
5. **Bosch 0 281 002 177 is a 2.5 bar sensor**, not 3 bar as the page first said. At 18 psi of boost the
   truck reaches about 2.25 bar absolute, so use the 3 bar part below.
6. **The Spartan 3 reads lambda 0.6 to 3.4**, which covers full load. For light-load diesel
   (lambda 4 and leaner) it has a separate oxygen-percent output.

## Order 1: the logger's sensors (buy now)

| Channel | Part | Key figures | Price | Seen at | Checked |
|---|---|---|---|---|---|
| Boost and charge temperature | Bosch 3 bar TMAP, Ballenger SNSR-03085 | 20 kPa at 0.40 V, 300 kPa at 4.65 V, air temperature NTC built in, M6 screw and O-ring mount | $48.99, in stock | [bmotorsports.com](https://bmotorsports.com/shop/product_info.php/products_id/1721) | checked (price), research (curve) |
| | Its pigtail, Ballenger CONN-85722 (Bosch 1 928 403 736) | 4-way | $24.99 | [bmotorsports.com](https://bmotorsports.com/shop/product_info.php/products_id/1626) | research |
| Lambda | 14point7 Spartan 3 v2 with Bosch LSU 4.9 (0 258 017 025) | CAN at 500 kbit/s, 50 Hz; lambda 0.6 to 3.4; oxygen 0 to 21 %; rated -40 to 105 °C | $191.50 | [14point7.com](https://www.14point7.com/products/spartan-3-v2) | checked |
| | Stainless weld bung | for the downpipe, after the turbo | $5 to $10 | [14point7.com](https://www.14point7.com/products/oxygen-sensor-bung) | research |
| Exhaust temperature | The Sensor Connection EGT-DP-072-0011-SS-N | Type K, 3/16 in Inconel sheath, enclosed ungrounded junction, to 1300 °C, 1/8 NPT compression fitting, 90° bend, 6 ft lead | $57.00, in stock | [thesensorconnection.com](https://thesensorconnection.com/product/egt-probe-diesel-commercial-industry-duty-316-diameter) | checked |
| | Adafruit MAX31856 amplifier, #3263 | SPI, reads type K to 1800 °C | $17.50 | [adafruit.com](https://www.adafruit.com/product/3263) | research |
| Engine speed | Alternator W terminal | a resistor, a clamp and a Schmitt trigger or optocoupler | about $5 | | research |
| Coolant (optional) | Ballenger SNSR-02056PK | 3/8 NPT, pigtail included | $17.00 | [bmotorsports.com](https://bmotorsports.com/shop/product_info.php/products_id/4430) | research |
| Throttle lever (can wait) | Honeywell RTY090LVNAX | sealed Hall sensor, 90°, 5 V, 0.5 to 4.5 V, rated to 125 °C | $81.05 at RS | [findchips.com](https://www.findchips.com/search/RTY090LVNAX) | research |

About $355 without the coolant and lever sensors, about $450 with them.

Notes:

- **The TMAP needs a boss** on the intake after the intercooler (M6 screw, a bore of roughly 12 mm
  by the O-ring size; check Bosch's drawing before drilling). If you would rather not add one, a
  hose-fed GM 3 bar sensor (Ballenger SNSR-03074, $69.99) goes on the existing boost hose, with a
  separate open-element air temperature sensor ($15.99, 3/8 NPT) in the pipe.
- **The exhaust probe needs its own 1/8 NPT port** before the turbo. Your VDO gauge keeps its own
  probe. The ungrounded junction matters: the cheaper MAX31855 board faults when the probe tip is
  grounded to the manifold.
- **Check that your 100 A alternator has a W terminal** and put a scope on it before building the
  input. If it has none, a Hall gear-tooth sensor (Littelfuse 55505-00-02-A, $27 to $37) is the
  fallback.
- **Add one cheap thermocouple on the compensator cover** (a ring-terminal type K and a second
  amplifier board, about $30, not sourced by part number). The soak temperature it logs decides the
  actuator for the truck.

## Order 2: the bench actuator (buy now, it is cheap)

| Part | Part number | Key figures | Price | Seen at | Checked |
|---|---|---|---|---|---|
| Linear stepper with its lead screw | StepperOnline 14N19S1504RF5-200RS | NEMA 14 (35 mm square, 47 mm long), non-captive; 6.35 mm four-start screw, 6.35 mm per turn, 0.032 mm per full step; 1.5 A, 1.5 Ω, 2 mH, 20 N cm holding torque; screw 200 mm long, to be cut down | $31.25 on sale (list $46.99), 2 in stock, ships from China | [omc-stepperonline.com](https://www.omc-stepperonline.com/nema-14-non-captive-acme-linear-stepper-motor-1-5a-47mm-stack-screw-lead-6-35mm-0-25-lead-length-200mm-14n19s1504rf5-200rs) | checked |
| Driver | BIGTREETECH TMC2240 | 4.5 to 36 V, 2.1 A, stall detection, reads its own temperature | $12.95 | [biqu.equipment](https://biqu.equipment/products/bigtreetech-tmc2240-v1-0) | research |
| Pin position, bench version | Mikroe 3D Hall 10 Click (TI TMAG5170) | SPI board for bench work; the bare chip is rated to 150 °C for the real head | $18.40 | [mikroe.com](https://www.mikroe.com/3d-hall-10-click) | research |
| Magnets | K&J D33AH (N35AH, 3/16 x 3/16 in) | rated to 220 °C | $0.92 each | [kjmagnetics.com](https://www.kjmagnetics.com/products/high-temp-magnets) | research |
| Trial springs | McMaster 1986K105, 1986K157, 9435K74 | 302 stainless; see the spring section | about $24 for the three packs | mcmaster.com | research |

About $90.

Why this stepper:

- **It is the motor in the cutaway.** Non-captive means the screw passes through the motor and
  moves up and down as long as something stops it turning. The carriage on the pin does that. The
  lead screw comes with it, so there is no separate screw and nut to buy.
- **Force.** The published curve for the captive version of the same motor and lead shows about
  61 N at 32 mm/s (on 24 V). About the same is expected on 12 V at this lead, by the estimate above.
  That needs confirming on the bench.
- **Not found:** the material of the nut inside the motor and the motor's rated
  ambient temperature. Its datasheet sits behind a human check on the seller's site.

Alternatives, in case the measurements point elsewhere:

| Option | Part | Why you might | Price | Checked |
|---|---|---|---|---|
| Self-contained captive unit | StepperOnline 14C19S1504GF5-013RS | 12.7 mm stroke, needs no anti-rotation; but only the fine 2.54 mm lead, so slow on 12 V | $61.43, 8 in stock | checked |
| Stronger | StepperOnline NEMA 17 captive, 6.35 mm lead (17C19S2504RF5-051RS) | about 177 N at 32 mm/s; 42 mm square, 50.8 mm travel only | $61.43 | research |
| Compact, Western maker | Nanotec LGA281S10-A-UGFC-019 (NEMA 11) | 19 mm stroke, 50 N peak | $186.30 | research |
| Heat-rated | Hella rotary smart actuator on a 10 mm crank | rated 125 °C, position sensor built in, CAN or PWM; works out to 55 N or more and about 60 mm/s | genuine price on request; a copy of 6NW 009 550 is $89 with an unconfirmed protocol | research |
| Heat-rated motor only | Class H rotary steppers (StepperOnline 17HS19-2004S1-H, LDO high-temp NEMA 14 and 17) | need their own screw and nut | $11 to $18 | research |

## Order 3: the head itself (wait for the measurements below)

**Springs.** Use 302 stainless: music wire is only rated to 121 °C, too close to the soak.

| Job | Part | Size | Rate and load | Price | Checked |
|---|---|---|---|---|---|
| Bias spring round the pin | McMaster 1986K105 | 25.4 mm long, 10.6 mm inside, 12.7 mm outside | 1.45 N/mm, 22 N maximum | $7.62 for 6 | research |
| | Century 71638SCS | 31.75 mm long, 11.6 mm inside, 13.7 mm outside | 1.14 N/mm, 20.9 N maximum; 5 to 16 N over a 10 mm stroke | $8.61 each | research |
| | McMaster 1986K157 | 31.75 mm long, 13 mm inside, 15.2 mm outside | 1.17 N/mm, 24 N maximum | $7.81 for 6 | research |
| Backlash spring for a separate nut | McMaster 9435K74 | 12.7 mm long, 7.5 mm inside | 2.8 N/mm | $9.01 for 5 | research |

- With the non-captive stepper there is only one spring to buy. The bias spring pushes the pin up
  against the screw all the time, which takes up the backlash by itself. The second spring in the
  cutaway is only needed if the design moves to a separate screw and nut.
- If the bench shows that a spring can return the pin with the motor off (point 3 at the top), the
  spring wanted is stronger than any of these, around 30 to 40 N, and this table changes.
- A 250-piece stainless assortment exists (McMaster 27845K31, $166.50) but the three packs above
  bracket the sizes for $24.

**Guiding and sealing.**

| Job | Part | Key figures | Price | Checked |
|---|---|---|---|---|
| Bushing for a 10 mm pin | igus XSM-1012-10 (iglide X) | 10 x 12 x 10 mm, good to 250 °C, runs dry | $6.76 | research |
| | McMaster 6658K738, oil-filled bronze | 10 x 13 x 10 mm, to 150 °C | $2.12 | research |
| Stop the pin turning | McMaster 90265A118 shoulder screw in a slot | 4 mm shoulder, M3 thread, stainless | $4.43 | research |
| | McMaster 98380A126 dowel pins | 3 x 10 mm, hardened stainless | $9.64 for 5 | research |
| Gasket | McMaster 9473K61 Viton sheet | 12 x 12 in, 1/16 in thick (may be too thick: wait for the flange drawing) | $48.19 | research |
| Thread sealant | Loctite 567, 50 mL | to 200 °C | about $37 | research |

## The controller box and wiring

| Job | Part | Key figures | Price | Checked |
|---|---|---|---|---|
| Controller | Teensy 4.1 (SparkFun DEV-16771) | three CAN ports, microSD on board, 3.3 V pins that must never see 5 V | $31.50 | research |
| CAN transceiver | Waveshare SN65HVD230 board | 3.3 V | $4.99 | research |
| 12 V to 5 V | Pololu D36V28F5 (#3782) | 5.3 to 50 V in, 5 V at 3.2 A, reverse protected to 40 V; listed as rationed | $31.95, 79 in stock | checked |
| Load-dump protection | Littelfuse SM8S24A | clamps at 38.9 V, under the regulator's 50 V limit | $4.15 | research |
| Fuse holder | Littelfuse FHAC0001ZXJA, inline blade | | $4.83 | research |
| Reading 5 V sensors | Adafruit ADS1115 (#1085) | 16-bit, 4 channels, runs on 5 V, talks I2C at 3.3 V | $14.95 | research |
| Connectors and crimper | iCrimp 105-piece DT-compatible kit with IWD-16 crimper | 2 to 12 way housings, contacts for 20 to 16 AWG; a copy, not genuine Deutsch | $56.99 | research |
| Wire | TXL 20 AWG and 18 AWG, McMaster 5979N6 and 5979N212 | 25 ft spools, rated to 125 °C | $4.30 and $5.69 | research |
| Stepper cable | M27500-22TG4T14 from YourSpec | 4 x 22 AWG, shielded, Tefzel, rated to 150 °C | $3.76 a foot | research |
| Box | Hammond 1590Z120 | die-cast aluminium, 125 x 81 x 59 mm, IP68 | $31.00 | research |
| Cable glands | Hammond 1427NCGPG7G | PG7 | $1.64 each | research |

About $250 with wire, sleeve and heat-shrink.

- The 22 AWG stepper cable is thinner than the DT contacts in that kit are made for. The smaller
  DTM series takes it; a DTM kit has not been sourced.
- The design keeps the stop solenoid as an independent shut-off that the controller can drop on
  overspeed. That needs a relay in the solenoid's feed, and whether the truck should still run with
  the controller dead is a decision still open. No relay is listed until that is settled.

## Measure before order 3

1. **Force on the pin.** Luggage scale pushing the pin down, with the throttle lever at idle and
   held open. Under about 40 N the stepper above has room; near 100 N it does not.
2. **Temperature on the compensator cover** after a hard run and again ten minutes after a hot
   shutdown. Ordinary steppers are rated for about 50 °C around them. The further above that the
   cover runs, the more it points to the Hella actuator or a soak-tested high-temperature motor.
3. **The Fourby pin**, since it becomes the ramp pin: shaft diameter, ramp depth at four or five
   heights, overall length, and the thread on its top end where the diaphragm nut sits (the
   carriage clamps there).
4. **The well it sits in:** bore for the pin, room round the pin for the spring, the four cover
   screws (spacing both ways, thread, usable depth), and the height free above the pump.
5. **The W terminal:** whether the alternator has one, and pulses per engine turn.

## Rough totals

| | |
|---|---|
| Logger sensors | $355 to $450 |
| Controller box and wiring | about $250 |
| Bench actuator set | about $90 |
| Head hardware, later | about $30 to $100 |

Shipping is extra, and these come from about ten sellers.
