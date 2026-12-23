// BotArena test suite: rules fidelity, determinism fuzz, replay/export
// round-trip, leaderboard arithmetic, version comparison, benchmark.
// Run: node --test tests/engine.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  runDuel, generateOrders, validateBid, hashDuelLog,
  ORDERS_PER_DUEL, START_CAPACITY, COST_PER_UNIT,
} from "../game/src/duel-engine.js";
import { BUILT_IN_BOTS, ALL_BOTS, taktikBot, taktikV2Bot, sprintBot, scharfBot, geduldBot } from "../game/src/reference-bots.js";
import { exportDuelLogJson, importDuelLogJson, verifyDuelLog } from "../game/src/duel-log-export-import.js";
import { runRoundRobinLeaderboard, compareBotVersions } from "../game/src/leaderboard-and-version-comparison.js";

test("orders obey the brief: 30 orders, size 1..5, ceiling 8..28", () => {
  for (let s = 0; s < 500; s++) {
    const orders = generateOrders("seed-" + s);
    assert.equal(orders.length, ORDERS_PER_DUEL);
    for (const o of orders) {
      assert.ok(o.size >= 1 && o.size <= 5);
      assert.ok(o.ceiling >= 8 && o.ceiling <= 28);
      assert.equal(o.cost, COST_PER_UNIT * o.size);
    }
  }
});

test("bid validation: above cost, at most ceiling, capacity required", () => {
  const order = { size: 3, ceiling: 20, cost: 9 };
  assert.equal(validateBid(null, order, 24).valid, false);
  assert.equal(validateBid(9, order, 24).valid, false);   // not above cost
  assert.equal(validateBid(21, order, 24).valid, false);  // above ceiling
  assert.equal(validateBid(15, order, 2).valid, false);   // capacity
  assert.equal(validateBid(15.5, order, 24).valid, false); // integer only
  assert.equal(validateBid(10, order, 24).valid, true);
  assert.equal(validateBid(20, order, 24).valid, true);
});

test("duel invariants hold across every bot pairing and many seeds (fuzz)", () => {
  let duels = 0;
  for (const a of ALL_BOTS) for (const b of ALL_BOTS) {
    for (let s = 0; s < 25; s++) {
      const log = runDuel("fuzz-" + s, a, b);
      duels++;
      assert.equal(log.entries.length, 60);
      // Same orders both playings; seats swapped.
      for (let i = 0; i < 30; i++) {
        assert.equal(log.entries[i].size, log.entries[i + 30].size);
        assert.equal(log.entries[i].ceiling, log.entries[i + 30].ceiling);
        assert.equal(log.entries[i].bids[0].botId, log.entries[i + 30].bids[1].botId);
      }
      for (const playing of [1, 2]) {
        const cap = { A: START_CAPACITY, B: START_CAPACITY };
        const score = { A: 0, B: 0 };
        for (const e of log.entries.filter((x) => x.playing === playing)) {
          for (const bid of e.bids) {
            if (bid.valid) {
              assert.ok(bid.bid > e.cost && bid.bid <= e.ceiling);
              assert.ok(cap[bid.seat] >= e.size);
            }
          }
          const valid = e.bids.filter((x) => x.valid);
          if (!valid.length) {
            assert.equal(e.winnerSeat, null);
            assert.equal(e.earned, 0);
          } else {
            const lowest = Math.min(...valid.map((x) => x.bid));
            const winners = valid.filter((x) => x.bid === lowest);
            const expected = winners.length === 2 ? "A" : winners[0].seat; // seat A priority
            assert.equal(e.winnerSeat, expected);
            assert.equal(e.earned, lowest - e.cost);
            cap[e.winnerSeat] -= e.size;
            score[e.winnerSeat] += e.earned;
          }
          assert.deepEqual(e.capacityAfter, cap);
          assert.deepEqual(e.scoreAfter, score);
          assert.ok(cap.A >= 0 && cap.B >= 0);
        }
      }
      // Totals and winner consistent with entries.
      let tA = 0, tB = 0;
      for (const e of log.entries) {
        if (!e.winnerSeat) continue;
        const side = e.playing === 1 ? e.winnerSeat : (e.winnerSeat === "A" ? "B" : "A");
        if (side === "A") tA += e.earned; else tB += e.earned;
      }
      assert.equal(log.totals.A, tA);
      assert.equal(log.totals.B, tB);
      assert.equal(log.winner, tA > tB ? "A" : tB > tA ? "B" : "draw");
      assert.equal(log.hash, hashDuelLog(log));
    }
  }
  console.log("fuzz duels checked:", duels);
});

test("determinism: same seed + bots = identical log, 2000 seeds", () => {
  for (let s = 0; s < 2000; s++) {
    const a = BUILT_IN_BOTS[s % BUILT_IN_BOTS.length];
    const b = BUILT_IN_BOTS[(s * 7 + 3) % BUILT_IN_BOTS.length];
    const one = runDuel("det-" + s, a, b);
    const two = runDuel("det-" + s, a, b);
    assert.equal(JSON.stringify(one), JSON.stringify(two));
  }
});

test("export/import round-trip verifies; tampered log is caught", () => {
  const log = runDuel("arena-42", taktikBot, scharfBot);
  const { log: back, error } = importDuelLogJson(exportDuelLogJson(log));
  assert.equal(error, undefined);
  assert.equal(verifyDuelLog(back).ok, true);
  const tampered = JSON.parse(exportDuelLogJson(log));
  tampered.entries[3].earned += 5;
  assert.equal(verifyDuelLog(tampered).ok, false);
  assert.ok(importDuelLogJson("not json").error);
  assert.ok(importDuelLogJson('{"app":"Other"}').error);
});

test("leaderboard arithmetic: points, played, averages", () => {
  const seeds = ["league-1", "league-2", "league-3", "league-4", "league-5", "league-6"];
  const { rows, duels } = runRoundRobinLeaderboard(BUILT_IN_BOTS, seeds);
  assert.equal(duels.length, 15 * seeds.length); // C(6,2) pairs
  for (const r of rows) {
    assert.equal(r.played, 5 * seeds.length);
    assert.equal(r.wins + r.draws + r.losses, r.played);
    assert.equal(r.points, 3 * r.wins + r.draws);
    assert.ok(Math.abs(r.averageScore - r.scoreFor / r.played) < 1e-9);
  }
  const totalPoints = rows.reduce((n, r) => n + r.points, 0);
  const draws = duels.filter((d) => d.winner === "draw").length;
  assert.equal(totalPoints, 3 * (duels.length - draws) + 2 * draws);
  console.log(rows.map((r) => `${r.bot.name} ${r.points}pts avg ${r.averageScore.toFixed(1)}`).join(" | "));
});

test("version comparison: same opponents/seeds, changed orders listed", () => {
  const cmp = compareBotVersions(taktikBot, taktikV2Bot,
    [sprintBot, scharfBot, geduldBot], ["cmp-1", "cmp-2", "cmp-3", "cmp-4"]);
  assert.equal(cmp.pairings.length, 12);
  assert.equal(cmp.difference, cmp.totalY - cmp.totalX);
  assert.ok(cmp.changedCount > 0);
  for (const p of cmp.pairings) {
    assert.deepEqual(p.logX.orders, p.logY.orders); // identical tasks
    for (const c of p.changedOrders) assert.notEqual(c.outcomeX + c.earnedX, c.outcomeY + c.earnedY);
  }
  console.log(`Taktik v1 ${cmp.totalX} vs v2 ${cmp.totalY} (diff ${cmp.difference}), ${cmp.changedCount} orders changed`);
});

test("benchmark: 10000 duels", () => {
  const t0 = Date.now();
  let checksum = 0;
  for (let i = 0; i < 10000; i++) checksum += runDuel("bench-" + i, taktikBot, scharfBot).totals.A;
  const ms = Date.now() - t0;
  console.log(`10000 duels in ${ms} ms (${(10000 / (ms / 1000)).toFixed(0)} duels/sec), checksum ${checksum}`);
  assert.ok(ms < 10000);
});
