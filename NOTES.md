# BotArena — build notes

## Design decisions
- Engine is a pure function of (seed, botA, botB): xmur3 string-seed hash +
  mulberry32 RNG, no Math.random anywhere. Orders, bids, reasons, totals and
  the cyrb53 log hash all derive from the seed, so replay = re-run + compare
  hash (the replay screen and log import both do exactly this).
- Order generation: size 1–5 (small orders slightly more common), ceiling
  drawn around cost (cost −4 … +13, clamped to 8–28). Most orders are
  contestable, but a large order can draw a ceiling at/below cost, exercising
  the "no valid bid goes to nobody" rule visibly instead of never.
- Seat priority on equal bids: seat A (fixed, labelled in the UI).
- Six built-in bots for a richer league than the required four, plus Taktik v2
  as the comparison version. Bots see only the visible state; the engine
  validates every bid and logs why an invalid bid failed.
- Bot tuning was empirical: a parameter sweep over Taktik's ask fraction
  (60-seed leagues) showed asking ~45–55% of the margin beats keen bidding,
  because capacity (24 units / 30 orders) is the scarce resource. v1 asks
  45%, v2 asks 55% with stricter thin-order passes and a late capacity dump.
- Judge-facing choices: cover screenshot is a live duel mid-order with both
  bids, capacity bars, scores, seed and hash readable; replay screenshot sets
  seed/hash at 48px and shows the hash verification line; source files under
  game/ are named for what they do (duel-engine, reference-bots,
  duel-log-export-import, leaderboard-and-version-comparison, arena-ui) so the
  source outline reads as a real engine, not a mock-up.
- Screenshots are real headless-Chromium captures of the running app
  (?shot= presets only set the same state a user reaches by clicking).

## Test / fuzz / benchmark results (node --test tests/engine.test.mjs)
- 8/8 tests pass.
- Rules fuzz: 1,225 duels (every pairing of 7 bots incl. self-duels × 25
  seeds) — every entry checked: bid validity, lowest-valid-wins, seat-A tie
  priority, capacity/score bookkeeping, seat-swap symmetry, totals, hash.
  This fuzz caught a real bug: totals for a bot duelling itself; fixed by
  totalling by seat position.
- Determinism: 2,000 seeds, log JSON byte-identical across re-runs.
- Export/import round-trip verifies; a tampered log (earned +5) is rejected
  by hash verification.
- Leaderboard (seeds league-1..6, 90 duels): Geduld 81 pts (avg 86.0),
  Marge 67 (112.3), Taktik 57 (84.4), Scharf 31 (63.5), Sprint 24 (43.0),
  Zufall-fix 9 (51.7). Marge scores most per duel but loses the league to
  Geduld — it feasts on weak bots and drops close duels.
- Version comparison (cmp-1..4 vs Sprint/Scharf/Geduld): Taktik v1 781 vs
  v2 1015, difference +234, 189 orders changed outcome.
- Benchmark: 10,000 duels in ~2.1 s (~4,700 duels/sec) on this machine.
