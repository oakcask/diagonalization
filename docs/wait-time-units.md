# Wait-time units: sources

Sources for the units in `src/core/wait.ts`, which the milestone list uses to show how long a wait would be. The values only need to be accurate enough to convey scale.

Checked on 2026-11-30 from web search results. The papers were not read in full.

## Units

| Label         | Meaning                                                  | Years     | Source                                                 |
| ------------- | -------------------------------------------------------- | --------- | ------------------------------------------------------ |
| ¹⁴Cの半減期   | Half-life of carbon-14                                   | 5,730     | [List of radioactive nuclides by half-life][nuclides]  |
| ²³⁹Puの半減期 | Half-life of plutonium-239                               | 24,110    | [Caltech isotope table][caltech]                       |
| 銀河年        | Galactic year: one orbit of the Sun around the Milky Way | 2.25×10⁸  | [Galactic year][galactic], [Live Science][livescience] |
| ²³⁸Uの半減期  | Half-life of uranium-238                                 | 4.468×10⁹ | [Caltech isotope table][caltech]                       |
| 太陽寿命      | Main-sequence lifetime of the Sun                        | 10¹⁰      | [Astronomy][sun], [UNLV][unlv]                         |
| 赤色矮星寿命  | Lifetime of the longest-lived red dwarfs                 | 10¹³      | [Baez, "The End of the Universe"][baez]                |
| ²⁰⁹Biの半減期 | Half-life of bismuth-209                                 | 2.01×10¹⁹ | [Bismuth-209][bismuth]                                 |
| ¹²⁸Teの半減期 | Half-life of tellurium-128                               | 2.2×10²⁴  | [List of radioactive nuclides by half-life][nuclides]  |
| 陽子寿命      | Lower limit on the proton lifetime                       | 2.4×10³⁴  | [Super-Kamiokande, arXiv:2010.16098][superk]           |
| 宇宙寿命      | Heat death: even the largest black holes have evaporated | 10¹⁰⁰     | [PBS NOVA][nova], [Discover][discover]                 |

## Threshold without a multiplier

| Threshold    | Meaning                                     | Years     | Source                                                                                          |
| ------------ | ------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------- |
| `RECURRENCE` | Poincaré recurrence time of de Sitter space | 10^10^120 | [Ropotenko, arXiv:0712.0993][ropotenko], [Goheer, Kleban & Susskind, arXiv:hep-th/0212209][gks] |

From `RECURRENCE` on, the list shows ポアンカレ回帰時間より長い ("longer than the Poincaré recurrence time") without a multiplier, and the tooltip gives the years. There is no upper limit.

## Notes

- **Galactic year:** Published estimates range from about 220 to 250 million years.
- **Sun:** This is the total main-sequence lifetime, not the roughly 5 billion years that remain. Estimates range from about 9 to 12 billion years.
- **Tellurium-128:** The source describes the half-life as more than 160 trillion times the age of the universe. With an age of 1.38×10¹⁰ years, that gives about 2.2×10²⁴ years.
- **Proton:** Proton decay has never been observed. The value is the 90% CL lower limit on τ/B for p → e⁺π⁰, so it is not a measured lifetime.
- **Heat death:** Estimates for the evaporation of the largest black holes range from about 10¹⁰⁰ to 10¹⁰⁶ years. 10¹⁰⁰ was chosen because it is a googol.
- **Poincaré recurrence:** This is our order-of-magnitude reading of T ~ exp(S) with the de Sitter entropy S ~ 10¹²⁰. The sources do not state 10^10^120 years directly, and Ropotenko argues for a much shorter mean recurrence time. Other estimates also exist, such as 10^10^10^76.66 Planck times for a solar-mass black hole ([Page, arXiv:hep-th/9411193][page]).

[nuclides]: https://www.wikipedia.org/wiki/List_of_isotopes_by_half-life
[caltech]: https://sites.astro.caltech.edu/~dperley/public/isotopetable.html
[galactic]: https://en.wikipedia.org/wiki/Galactic_year
[livescience]: https://www.livescience.com/how-long-galactic-year.html
[sun]: https://www.astronomy.com/observing/what-will-happen-to-the-sun/
[unlv]: https://www.physics.unlv.edu/~jeffery/astro/sun/sun_lifetime_estimate.html
[baez]: https://math.ucr.edu/home/baez/end.html
[bismuth]: https://en.wikipedia.org/wiki/Bismuth-209
[superk]: https://arxiv.org/abs/2010.16098
[nova]: https://www.pbs.org/wgbh/nova/article/a-trip-to-the-deep-future
[discover]: https://www.discovermagazine.com/the-big-freeze-how-the-universe-will-die-41822
[ropotenko]: https://arxiv.org/pdf/0712.0993
[gks]: https://arxiv.org/abs/hep-th/0212209
[page]: https://arxiv.org/pdf/hep-th/9411193
