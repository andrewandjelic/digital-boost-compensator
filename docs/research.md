# What others have built and published

A search, made in December 2026, of patents, Bosch workshop literature and the Land Rover, VW,
Cummins and Toyota owner communities, for anything that bears on a motor-driven boost compensator
for the Bosch VE pump.

**How to read it.** Forum figures are what one owner wrote. Where a gauge, a wideband or a dyno was
behind a figure, that is said; otherwise treat it as opinion. Nothing here was checked on a pump.
The search was done with an AI assistant (Claude), which read some pages only through summaries,
and several forums refuse automated readers. The last section lists what could not be opened.

## The short version

- **The idea is old.** Bosch patented a stepper motor on the full-load stop of a distributor pump
  in the 1980s, and Daimler-Benz did the same for an in-line pump.
- **No home build was found** of a motor moving the pin of a mechanical compensator.
- **There is a simpler relative:** bleeding off the boost signal on its way to the stock
  compensator. It can only take fuel away. It is already stage two of this project's plan.
- **The exhaust temperature limits agree** with the bench's modes. The smoke limits only partly do:
  the bench's Road, Tow and Sport modes allow richer mixtures than the Toyota owners run.
- **The numbers the model most needs were not found:** degrees of timing per millimetre of timing
  piston, the compensator's spring rate, and a cylinder pressure limit.

## Prior art: a motor on the full-load stop

| Patent | Who, priority | What it describes |
|---|---|---|
| [US 4,811,709](https://patents.google.com/patent/US4811709A/en) | Bosch, 1987 | A linear stepper moves the full-load stop of a distributor pump through a two-armed lever. The controller sits on the pump, is cooled by the fuel, and reads manifold pressure and pump speed. It finds a mechanical stop at every start. |
| [US 4,526,146](https://patents.google.com/patent/US4526146A/en) | Bosch, 1982 | A stepper sets the full-load stop through a flexing part. In one version a follower pin rides a cone that the stepper drives. It returns to a reference stop before each new setting. |
| [US 5,036,815](https://patents.google.com/patent/US5036815A/en) | Daimler-Benz, 1989 | A stepper on a yielding full-load stop of an in-line pump, from charge-air pressure, charge-air temperature and speed. |
| [US 4,243,004](https://patents.google.com/patent/US4243004A/en) | Bosch, 1978 | An electromagnet sets the full-load stop, with a position pickup. A spring returns it to reduced fuel without current. |

The first and third were read in full, most of the second, and the fourth through a summary. All
date from 1978 to 1989, so their terms have run out. The three stepper patents do not name the VE
pump or a pneumatic compensator, and none of the four gives a stroke, a force or a step size.

What they suggest for this project:

- **Find an end stop, then count steps.** Both Bosch stepper designs work without a position
  sensor. The sensor proposed here would then be a check. The present design does not yet home
  against a stop; it should.
- **Keep the governor's force off the motor**, by a lever, a flexing part or a cone. The force on
  the pin is this project's largest unknown and sets the motor size.
- **Put fixed stops just outside the working range**, as Daimler-Benz does, so a failure at any
  position leaves the engine running. Hard stops at both ends are already part of this design.
- **Decide what happens without power.** The 1978 patent criticises an earlier screw-driven design
  for staying where it was. A fine lead screw has that weakness.

## Other ways it has been done

**Bleeding the boost signal.**

- AFC Live (Power Driven Diesel, for the Cummins P7100 in-line pump) is an in-cab pneumatic
  regulator in the boost line ([magazine](https://www.dieselworldmag.com/diesel-technology/inside-afc-live/)).
  The [maker's own figures](https://powerdriven.com/blogs/blog/control-smoke-and-egt-with-afc-live),
  from one truck: 15 psi of signal gave 1500 degrees with the gauge pegged, 12 psi gave 1250 and
  7 psi 1100. The unit and the probe position are not stated.
- [vntlda](https://github.com/vanbcguy/vntlda) is an open Arduino turbo controller that can drive a
  second solenoid to lower the pressure the compensator sees at high exhaust temperature.

**Motors elsewhere.** A 2012 [Arduino forum project](https://forum.arduino.cc/t/cummins-fuel-control/104802)
for a linear actuator on a P7100 stopped at the parts-ordering stage.

**Electronic VE pumps.** Bosch's VP37 has its own actuator and position sensor. Independent
controllers found: the [DSL1](https://controls.is/manuals/dsl1.pdf) (mainly for in-line pumps, and
able to run a VP37), the Arduino
[dmn-edc](https://web.archive.org/web/20161214033949/http://dmn.kuulalaakeri.org/dmn-edc/) (its
author drove it daily) and a [test-stand project](https://github.com/jaszczurtd/Fiesta). No map
values were found for any of them. The DSL1 uses the structure the bench's controller uses: a fuel
request from pedal and speed, capped by a limit table that depends on boost. The test-stand project
recalibrates its end stops at each start and holds demand to 90 % of travel, and the DSL1 feeds its
actuator through a relay it can open. Both are worth copying.

## Names: the same parts in other vocabularies

| Cummins owners say | Bosch says |
|---|---|
| AFC (air fuel control) | LDA, manifold-pressure compensator |
| Fuel pin | Sliding pin with control cone |
| Star wheel | Adjusting nut |
| AFC spring | Compression spring |
| Smoke screw | Adjusting screw for the normal delivery quantity |

This is a match by function; no page was found that states it. Denso and Zexel literature says
boost compensator. In Bosch and Zexel usage "aneroid" is the altitude device.

Bosch's own instructions:

- [W-400/043](https://archive.org/download/warchive/W-400_043_text.pdf), checking and adjusting VE
  pumps with the compensator. With boost, the full-load fuel is set by the full-load screw. Without
  boost, the smoke screw starts half a turn back from touching the pin and is turned back further if
  there is too much fuel. Turning the diaphragm, and the eccentric pin with it, is the fallback if
  the screw cannot reach the figure, and the fuel with boost is then checked again.
- [W-400/017](https://archive.org/download/warchive/W-400_017_text.pdf), the same device on in-line
  pump governors.
- [The VE technical instruction](https://offroad-bulgaria.com/filedata/fetch?id=5131381) (4th
  edition, 1999): the timing device's ceiling is 12 degrees of camshaft, 24 of crankshaft.
- [Governors for in-line pumps](https://injectionpumps.co.uk/wp-content/uploads/2020/04/Bosch-Governors-for-Inline-Injection-Pumps.pdf).

## Limits other communities run to

| Who | Mixture | As lambda |
|---|---|---|
| One [Toyota 1HD-T guide](https://forum.ih8mud.com/threads/dev-injection-pump-tuning-guide.985703/) (its author calls it theoretical): full boost and load | 22:1 | 1.52 |
| The same guide, while the turbo spools | 18:1 | 1.24 |
| A [stock 1HD-T](https://forum.ih8mud.com/threads/help-with-tuning-1hd-t-by-afr.969971/), measured | about 24:1 | 1.66 |
| A [tuned 1HD-T](https://forum.ih8mud.com/threads/guide-to-tuning-your-1hd-t-or-1hd-ft-or-ve-rotary-injection-pump.1303044/), measured: 1100 &deg;F, 1350 &deg;F on a steep hill, probe position not stated | 21.5 to 22:1 | about 1.5 |
| A [tuning tutor](https://www.hpacademy.com/forum/practical-diesel-tuning/show/afr-vs-exhaust-temps), who says he does not know this pump: acceptable | 18.5:1 | 1.28 |
| [VW tuner](https://www.ecuedit.com/edc15-tuning-the-smoke-map-and-boost-t19709), electronic TDI: factory limit | 18:1 | 1.24 |
| The same: no visible smoke | 17 to 17.5:1 | about 1.19 |
| The same: much smoke | below 16:1 | below 1.10 |

The bench's lambda floors are 1.50 (Clean), 1.40 (Tow), 1.32 (Road) and 1.20 (Sport). Clean is
where the Toyota guide sits at full load. Road and Tow are richer than that and leaner than the
tutor's and the VW factory figure. Sport is richer than VW's factory limit and at about its "no
visible smoke".

Exhaust temperature ahead of the turbo: owners and the tutor quote limits from 1200 to 1400 &deg;F
(650 to 760 &deg;C), with 1350 &deg;F a common point to back off. Ian Petersen's Land Rover guide gives
720 &deg;C. The bench holds 650 (Clean), 660 (Tow), 700 (Road) and 720 &deg;C (Sport).

## Figures for the model

**Degrees of timing per millimetre of timing piston.** Bosch gives only the ceiling. None of these
was measured on the Land Rover pump:

| Source | Crank degrees per mm |
|---|---|
| VW: 9.5 mm of piston as 20 degrees, [stated by one pump builder](https://web.archive.org/web/20200130090400/http://vwdiesel.net/forum/index.php/topic,6427.30.html) | 2.1 |
| Cummins: 0.016 in of piston per degree, [quoted from memory](https://nas-row.com/index.php?threads/200-300tdi-advanced-tuning.254/) | 2.5 |
| Toyota: 8.7 mm of travel at most, if Bosch's 24 degree ceiling applies to it | at most 2.8 |

The bench used 2.9 and now uses 2.5. With 2.1, 2.5 and 2.9, best-torque timing at 4000 rpm is worth
7, 5 and 3 % of torque in the model, and two degrees of static timing is worth 1 to 2 % with all
three. The figure should be geometry: 114.6 divided by the millimetres between the pump shaft's
centre line and the timing piston's (worked out from how the device is built, not taken from
Bosch). A ruler on the pump would settle it: 46 mm is 2.5.

**Toyota's tables.** The [factory manual](https://lc100e.github.io/pdf/rm/rm617e/m_fu_0070.pdf) for
the 1HD-T's Denso VE-type pump publishes what Bosch does not. It is another engine, so the shapes
are a check and the numbers do not transfer.

| Boost on the compensator, at 2200 engine rpm | Fuel, mm&sup3; per stroke |
|---|---|
| None | 42 to 49 |
| 0.24 bar | 48 to 54 |
| 0.37 bar | 54 to 60 |
| 0.80 bar | 61 to 67 |

| Engine speed | Timer piston travel, mm |
|---|---|
| 2000 rpm | 0.4 to 1.4 |
| 2880 rpm | 3.3 to 4.3 |
| 3600 rpm | 5.6 to 6.6 |
| 4700 rpm | 7.7 to 8.7 |

Nearly two thirds of the fuel the compensator adds has arrived by 0.37 bar. For comparison, Bosch's
sheet for the Land Rover pump gives 1.1 to 1.9 mm of timer travel at 2400 rpm, 3.5 to 3.9 at 3200
and 5.2 to 6.0 at 4000. The Toyota pump's internal pressure, which drives the timer, is 2 to 3 bar
at 1000 engine rpm and 8.3 to 9.3 bar at 3600.

**Timing measured against load.** One VW owner read injection timing on a modified mechanical pump
(12 mm head) with a factory engine computer and an instrumented injector
([thread](https://web.archive.org/web/20200130123637/http://vwdiesel.net/forum/index.php/topic,6427.75.html)).
It fell from a quarter to three quarters load, then rose, to 11 to 12 degrees at full load at
2200 rpm. The bench moves timing with speed only. Whether the Land Rover pump has that load feature
is not known.

**What timing is worth.** A magazine dyno test of a Cummins with the P7100 in-line pump gained 30 hp
at the wheels, to 378, moving from 12 to 18 degrees
([Diesel World](https://www.dieselworldmag.com/diesel-engines/p-pump-cummins-timing/)), about 1.4 %
per degree. Toyota owners quote 5 to 10 % for advancing, without a dyno sheet. The bench gives 0.4
to 0.9 % per degree, so it may understate timing for an engine set as late as that one was.

**Plunger lift against crank angle.** Cummins owners give 1.25 mm as 12.5 degrees. A profile
calculated from one measured VW cam plate
([thread](https://forums.tdiclub.com/showthread.php?t=472359)) gives 15 degrees per millimetre once
past the first 0.3 mm, which takes nearly 12 degrees. The bench assumes 10 per millimetre. The same
thread lists cam plate lifts as reported by owners: about 3.1 mm for the 10 mm VW plate, 3.2 for
the Cummins 4BT's. One VW builder says the Land Rover plate equals the former, without a
measurement.

## The Land Rover pump in VW hands

VW owners fit the 300Tdi pump to 1.9 TDI engines
([the thread's page on it](https://web.archive.org/web/20200130124015/http://vwdiesel.net/forum/index.php/topic,6427.135.html),
[a compilation](https://bbs.zuwharrie.com/threads/land-rover-300tdi-other-mtdi-pump-swaps-for-vw-1-9-tdi.137716/)).

- **Static timing:** 1.54 mm for the 200Tdi and the 300Tdi without EGR, 1.40 mm with EGR, which
  agrees with Bosch's sheet and the workshop manual. One owner found his VW ran well at 1.37 to
  1.45 mm.
- **Governor:** described as governed to about 4300 rpm and cutting fuel well before that. The far
  higher speeds quoted for these conversions come after modifying the governor springs.
- **Capacity:** a pump specialist is quoted second-hand as saying the sister pump, 0 460 414 099,
  supports over 200 hp with the usual adjustments.
- **The fuel pin:** one owner reports under 800 &deg;F before grinding his pin and a 1050 &deg;F peak
  after, with much more power (his gauge, probe position not stated). Another argues against it:
  the pin shapes fuel against boost and is not for setting the maximum. Cummins owners say the star
  wheel acts between about 5 and 15 psi and does not change the fuel at full boost.
- **Part numbers:** one poster labels 0 460 414 098 as the 200Tdi pump. Parts listings tie it to
  ERR4419, the 300Tdi without EGR, which is the pump this project is about. Not resolved.

## Timing hardware

Cummins VE owners fit "dynamic timing advance spacer" kits, which let the timing piston travel
further before it meets its cover. Sellers advise returning the static timing to the factory
setting. One 4BT owner reported a failed head gasket two weeks after fitting one without doing so,
a single anecdote. A UK shop
[lists one for Land Rover Tdi pumps](https://stegs4x4.co.uk/product/dynamic-timing-advance-spacer-kit/)
with no figures. In the bench, more advance at speed is worth a few percent of torque and costs
cylinder pressure.

A [classic guide](https://ovlr.ca/wp-content/uploads/2022/01/Bosch-VE-fuel-pump-tuning.pdf) to the
first-generation Cummins VE pump is also worth reading.

## Looked for and not found

- Crank degrees per millimetre of timing piston, or of plunger lift, from Bosch.
- The compensator's diaphragm area, its spring rate, or the boost at which the pin is fully down.
- A measurement of the Land Rover cam plate's lift.
- A cylinder pressure limit for a 2.5 litre direct-injection engine of this era.
- A dyno sheet with mixture readings before and after one named change to a compensator.
- A technical paper on the 200Tdi or 300Tdi.
- Map values from any independent controller.

## Could not be read

cumminsforum.com, 4btswaps.com, ramchargercentral.com, vwt4forum.co.uk and patrol4x4.com refuse
automated readers, lr4x4.com refused the request, and vwdiesel.net was mostly unreachable (its
threads were read from the Internet Archive, with gaps). Threads that look worth opening by hand:
"parts swapping on the dyno: fuel pin, KSB, spacer results", "radius and demensions of fuel pins"
and "1st Gen Dyno Thread" on cumminsforum; "VE pump timing specs by CPL" and "Boost Delay for the
VE Manifold Pressure Compensator" on 4btswaps.
