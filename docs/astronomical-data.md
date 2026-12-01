# Astronomical data: sources

Sources for the solar system and galaxy shown in the world below. The orbits and orientations are in `src/render/solar.ts`, and the display is in `src/render/world.ts`.

Checked on 2026-12-01. See [How the sources were checked](#how-the-sources-were-checked) for what was and was not verified.

## Planets

| Data                                                       | Code           | Source                                                           |
| ---------------------------------------------------------- | -------------- | ---------------------------------------------------------------- |
| Orbital elements (a, e, I, L, ϖ, Ω)                        | `PLANETS`      | [JPL, Approximate Positions of the Planets][jpl-pos], Table 1    |
| Radius relative to Earth                                   | `PLANETS.size` | [JPL, Planetary Physical Parameters][jpl-phys], equatorial radii |
| Obliquity of Saturn: 26.73°                                | `WorldView`    | [NASA, Saturn Facts][saturn], [Saturn Fact Sheet][saturn-sheet]  |
| Saturn's rings: 74,491 km (inner C) – 136,770 km (outer A) | `WorldView`    | [PDS, Vital Statistics for Saturn's Rings][rings]                |

- **Orbital elements:** These are the epoch values of the JPL table, which is based on an article by E. M. Standish and J. G. Williams (1992). They refer to the mean ecliptic and equinox of J2000 and are fitted to 1800–2050. The code does not use the rates per century.
- **Earth:** The JPL row is for the Earth–Moon barycenter. Its inclination, −0.00001531°, is set to 0.
- **Motion:** Kepler's equation gives the position. Each period follows from a^(3/2) relative to Earth's, not from the rates of L in the table.
- **Rings:** Divided by Saturn's equatorial radius, 60,268 km, the boundaries are 1.24 and 2.27. Only the angle of the tilt is real. The direction of Saturn's pole is not modeled.

## Orientation

| Data                                                              | Code               | Source                                                                      |
| ----------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------- |
| Obliquity of the ecliptic at J2000.0: 84381.406″ (23.4393°)       | `OBLIQUITY`        | [IAU 2006 value, celestial-core documentation][obliquity]                   |
| North galactic pole: RA 192.85948°, Dec +27.12825°                | (used below)       | [Liu, Zhu & Zhang, arXiv:1010.3773][galactic], Eq. (10)                     |
| Galactic longitude of the north celestial pole: 122.93192°        | (used below)       | [Liu, Zhu & Zhang, arXiv:1010.3773][galactic], Eq. (10)                     |
| North ecliptic pole: l = 96.384°, b = 29.811°                     | `eclipticInGalaxy` | Derived                                                                     |
| Vernal equinox: l = 96.337°, b = −60.189°                         | `eclipticInGalaxy` | Derived                                                                     |
| Galactic rotation: clockwise as seen from the north galactic pole | `galTurn`          | [Sky & Telescope][skytel], [Oikofuge][oikofuge], [Auger Observatory][auger] |

- **Derived values:** With right ascension α, declination δ, pole (α_P, δ_P) and longitude of the celestial pole l_N:
  - sin b = sin δ sin δ_P + cos δ cos δ_P cos(α − α_P)
  - l = l_N − atan2(cos δ sin(α − α_P), sin δ cos δ_P − cos δ sin δ_P cos(α − α_P))
  - The north ecliptic pole is (α, δ) = (270°, 90° − obliquity) and the vernal equinox is (0°, 0°).
- **Tilt of the ecliptic:** 90° − 29.811° = 60.189° from the galactic plane. This agrees with the "about 60°" given by [Milky Way][milkyway].
- **Direction of travel:** Galactic longitude is measured counterclockwise as seen from the north galactic pole, so with clockwise rotation the Sun orbits toward l = 90°. The north ecliptic pole is 30.4° from that direction, so the planets' plane leans forward as the solar system travels. The Sun's peculiar motion is ignored.
- **Values in the tests:** `tests/solar.test.ts` also uses the galactic center (ecliptic longitude 266.84°, latitude −5.54°) and the north celestial pole (l = 122.93°, b = 27.13°). Both follow from the same formulas.
- **Obliquity:** The IAU 1980 value, 84381.448″, also rounds to 23.4393°.
- **Precession:** The axes are fixed at J2000. Precession and nutation are not modeled.

## Not based on data

These were chosen for appearance.

- **Sizes:** A planet's radius is drawn as the 0.8 power of its real ratio, far larger than true scale, and giant planets have a minimum size. The size of the Sun is arbitrary. The distances between the orbits and the Sun are to scale with each other.
- **Colors:** The planet colors are rough impressions.
- **Speeds:** `EARTH_SPEED`, `TIME_LAPSE` and `GALAXY_SPEED` do not follow real ratios to each other, and neither does the rotation of Earth. The ratios between the planets' periods are real.
- **Starting time:** `START_TURN` puts the planets about 8.3 years after J2000.0. The date was chosen so that Earth stays in view.
- **Moon:** It is fixed to Earth and turns with it. The real orbit is inclined 5.145° to the ecliptic ([Orbit of the Moon][moon]).
- **Galaxy:** The three arms, their winding, the bulge and the position of the Sun (`SUN_T`, 0.55 of the radius) are stylized. For comparison, the Sun is 8,178 pc from the galactic center ([GRAVITY Collaboration, arXiv:1904.05721][gravity]) and the significant bulk of stars lies within a diameter of 26 kpc ([Milky Way][milkyway]), which gives about 0.63.
- **Cosmic web:** The filaments are the edges of a Voronoi tessellation around random void centers (`src/render/web.ts`). The void spacing, density and colors are stylized, and the size of the galaxy relative to the voids is not to scale.

## How the sources were checked

The pages were fetched by an AI agent that reported the values. Nobody has reviewed them by hand.

- **Page fetched:** [JPL positions][jpl-pos], [JPL physical parameters][jpl-phys], [PDS rings][rings], [arXiv:1010.3773][galactic], [celestial-core][obliquity]. The orbital elements match the reported values, apart from Earth's inclination. The radii match to the digits used.
- **Page fetched in part:** [Milky Way][milkyway], [Orbit of the Moon][moon].
- **Search results only:** [NASA Saturn Facts][saturn], [Saturn Fact Sheet][saturn-sheet], [GRAVITY Collaboration][gravity], [Sky & Telescope][skytel], [Oikofuge][oikofuge], [Auger Observatory][auger]. The NSSDC site refused the connection.
- **Secondary source:** The obliquity comes from the documentation of a third-party library, not from the IAU.

The derived values were recomputed with the formulas above.

[jpl-pos]: https://ssd.jpl.nasa.gov/planets/approx_pos.html
[jpl-phys]: https://ssd.jpl.nasa.gov/planets/phys_par.html
[saturn]: https://science.nasa.gov/saturn/facts
[saturn-sheet]: https://nssdc.gsfc.nasa.gov/planetary/factsheet/saturnfact.html
[rings]: https://pds-rings.seti.org/saturn/saturn_rings_table.html
[obliquity]: https://docs.rs/celestial-core/latest/celestial_core/obliquity/index.html
[galactic]: https://ar5iv.arxiv.org/html/1010.3773
[skytel]: https://skyandtelescope.org/astronomy-resources/astronomy-questions-answers/what-percentage-of-our-galaxys-stars-move-in-retrograde-orbits/
[oikofuge]: https://oikofuge.com/solar-system-milky-way-1/
[auger]: https://www.auger.org/education/Auger_Education/galacticcoordinates.html
[milkyway]: https://en.wikipedia.org/wiki/Milky_Way
[moon]: https://en.wikipedia.org/wiki/Orbit_of_the_Moon
[gravity]: https://arxiv.org/abs/1904.05721
