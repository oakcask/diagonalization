# Diagonalization: Beyond Graham

![A factory on a floating hexagonal island, sealed in a glass bottle in front of a table of digits](public/ogp.png)

A browser-based incremental/strategy game about huge numbers and expanding production, with a definite ending.

## Try it (local)

```sh
pnpm install
pnpm dev        # http://localhost:5173/
pnpm build      # Output static files to dist/
```

- Progress through seven generations. Ascend when you reach each generation's main goal, sealing your factory in a bottle.
- Win by exceeding Graham's number in Generation 7. During a shortage of antimatter (the game's economic resource), the matter you have released burns away, in proportion to its class. Growth slows, then the universe rewinds, and it collapses when no matter is left.
- Add `?seed=123` to the URL to fix the starting conditions: the terrain of each generation, the starting position of the materializer, and breakthrough candidates.

| Generation | Main goal           | Key tools                                                                          |
| ---------- | ------------------- | ---------------------------------------------------------------------------------- |
| 1          | One hundred million | Multiplication engine, divergence prism, annihilation reactor                      |
| 2          | Centillion          | Recursive reactor and sealed universe (driven by time)                             |
| 3          | Myrillion           | Combustion reactor (driven by its own digit count: diagonalization)                |
| 4          | Googolplex          | Power bottle, time compressor                                                      |
| 5          | 10↑↑100             | Exponent bottle (tetration)                                                        |
| 6          | A googol arrows     | Transcendent diagonalization reactor (making the arrow count itself a huge number) |
| 7          | Graham's number     | Run a bottle containing arrow diagonalization                                      |

## Project structure

- `src/core/big.ts`: Huge-number representation (10↑^k h and nested arrow counts)
- `src/core/law.ts`: Detection of a bottle's growth law and closed-form expressions for iteration
- `src/core/hex.ts`, `src/core/terrain.ts`: Hex coordinates and terrain generation (by seed and generation; the singularity is always at the center)
- `src/core/wiring.ts`: Pipe links and how they attach to ports
- `src/core/sim.ts`: Map state, antimatter, construction, burning and collapse, and ascension
- `src/render/`: three.js rendering (floating islands, wells, chimneys, a sea of clouds, the world below, constellations, and bottle shelves)
- `src/core/tech.ts`, `src/core/trees.ts`: Technology tree rules and the trees (start with another one via `?tree=<id>`)
- `src/ui.ts`: HUD and dialogs
- `src/techui.ts`: Research panel
- `tools/ogp/`: Source of the social preview banner. `pnpm ogp` renders it to `public/ogp.png` (requires `pnpm exec playwright install chromium`)

## Code checks and tests

Biome handles formatting, linting, and import organization, respecting `.gitignore`.

```sh
pnpm check      # Check formatting, lint rules, and imports
pnpm check:fix  # Apply formatting and safe fixes
pnpm format     # Format files
pnpm lint       # Run lint rules only
pnpm typecheck  # Check TypeScript types
```

CI runs `pnpm check`, `pnpm typecheck`, and `pnpm test` on pull requests and pushes to main.

```sh
pnpm test   # Number representation, growth-law detection, and a full bot playthrough to victory
```

The scripts in `tests/e2e/*.mjs` use Playwright to check the UI against the development server.

The build panel characterization tests start their own development server and run with:

```sh
pnpm exec playwright install chromium # Once per environment
pnpm test:e2e
```

These tests also run in CI. Failure screenshots and traces are saved in `test-results/`.
