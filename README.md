# botarena-dec23-01

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/vedreal/botarena-dec23-01/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/vedreal/botarena-dec23-01/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** — a replayable duel arena for autonomous bots. Two bot strategies
bid sealed on 30 delivery orders; the same orders are played twice with the
seats swapped, and the higher total wins. Watch a duel live, replay a loss
move by move from its seed, run the round-robin leaderboard, and compare two
versions of your bot on identical tasks.

## The discipline: sealed-bid delivery orders

- A duel has exactly **30 delivery orders**. Each needs **1–5 capacity units**
  and has a **price ceiling of 8–28 points**. Each bot starts with **24 capacity**.
- On every order both bots see the size, the ceiling and their own remaining
  capacity, and each submits one hidden integer bid, or passes.
- A bid is valid only if it is **above the bot's cost (3 points per unit)**,
  **not above the ceiling**, and the bot has enough capacity left.
- The **lowest valid bid wins**; on equal bids the fixed seat priority decides
  (**seat A**, shown in the app). The winner spends the capacity and earns its
  own bid minus its cost. An order with no valid bid goes to nobody.
- Every order sequence is played **twice with the seats swapped** (each bot
  starts each playing with 24 units). Higher total wins; equal totals draw.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause, step
   forward and back, or scrub. Both bids, the winner, capacity left, running
   score and a plain-language "why" are visible for every order.
2. **Replay** — reopen any finished duel from its seed and step through every
   order. The seed and the duel-log hash are shown large, and the replay
   re-runs the duel and verifies the hash before your eyes.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat
   orders via the duel format): wins, draws, losses, league points
   (3 per win, 1 per draw) and average score.
4. **Version comparison** — Taktik v1 vs Taktik v2 against the same three
   opponents on the same seeds: total difference plus every order where the
   result changed.
5. **Developer** — the bot interface, how to add a bot, and JSON export/import
   of a full duel log (import re-runs the seed and checks the hash).

Built-in bots (all deterministic): **Sprint** (low bids, volume), **Marge**
(margin), **Taktik** (adapts to capacity and orders left; v2 is the tuned
version), **Scharf** (shades under the expected rival bid), **Geduld**
(patient, fat margins only) and **Zufall-fix** (seeded pseudo-random).

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

No build step and no network: `game/` is plain static files (index.html plus
ES modules), so any static file server works too. Screenshot presets:
`?shot=arena`, `?shot=replay`, `?shot=board`, `?shot=compare`.

Tests and benchmark (rules invariants, determinism fuzz, export/import
round-trip, leaderboard arithmetic):

```sh
node --test tests/engine.test.mjs
```

Entry program (copies `game/` + `screenshots/` to `/output`, writes
`dossier.json`): `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`

## The bot interface

A bot is a JavaScript object `{ id, name, blurb, bid(state) }`. `bid(state)`
receives only the visible state and returns one integer bid or `null` to pass:

```js
import { registerBot } from "./reference-bots.js"; // game/src/

export const myBot = registerBot({
  id: "my-bot",
  name: "MyBot",
  blurb: "Keen early, protects capacity late.",
  bid(state) {
    // state = { orderIndex, ordersLeft, size, ceiling, cost,
    //           capacityLeft, score, seat, seed, playing }
    if (state.capacityLeft < state.size) return null;
    if (state.ceiling <= state.cost) return null;
    const margin = state.ceiling - state.cost;
    const ask = state.ordersLeft <= 5 ? 0.15 : 0.4;
    return state.cost + Math.max(1, Math.round(margin * ask));
  },
});
```

Registered bots appear in the arena pickers next to the built-ins. Keep bots
deterministic — derive any randomness from `state.seed` like Zufall-fix does —
or replays will not reproduce. Source layout: `game/src/duel-engine.js`
(rules, seeded orders, log hash), `game/src/reference-bots.js`,
`game/src/duel-log-export-import.js`,
`game/src/leaderboard-and-version-comparison.js`, `game/src/arena-ui.js`.

## Determinism

The same seed and the same two bots always produce exactly the same duel log,
byte for byte (xmur3 + mulberry32 seeded RNG, no `Math.random`). The log
carries a short hash shown on the arena and replay screens; importing a log
re-runs the duel from its seed and verifies the hash, so a tampered log is
caught.

MIT licensed — see `LICENSE`. No real money, wallets, sign-in, tracking or
network requests anywhere in the app.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
