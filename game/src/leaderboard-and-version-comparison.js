// leaderboard-and-version-comparison.js — the round-robin league of all
// built-in bots, and the version comparison: bot version X and version Y
// against the same three opponents on the same seeds, with every order where
// the result changed listed.

import { runDuel } from "./duel-engine.js";

// Round-robin: every pair of bots duels on each seed (a duel already plays
// both seat orders). League points: 3 per win, 1 per draw. Also tracks
// average score per duel. Deterministic for a given seed set.
export function runRoundRobinLeaderboard(bots, seeds) {
  const table = new Map(bots.map((b) => [b.id, {
    bot: b, played: 0, wins: 0, draws: 0, losses: 0, points: 0,
    scoreFor: 0, scoreAgainst: 0,
  }]));
  const duels = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        const log = runDuel(seed, bots[i], bots[j]);
        duels.push(log);
        const ra = table.get(bots[i].id), rb = table.get(bots[j].id);
        ra.played++; rb.played++;
        ra.scoreFor += log.totals.A; ra.scoreAgainst += log.totals.B;
        rb.scoreFor += log.totals.B; rb.scoreAgainst += log.totals.A;
        if (log.winner === "A") { ra.wins++; rb.losses++; ra.points += 3; }
        else if (log.winner === "B") { rb.wins++; ra.losses++; rb.points += 3; }
        else { ra.draws++; rb.draws++; ra.points += 1; rb.points += 1; }
      }
    }
  }
  const rows = [...table.values()].map((r) => ({
    ...r,
    averageScore: r.played ? r.scoreFor / r.played : 0,
    scoreDiff: r.scoreFor - r.scoreAgainst,
  })).sort((x, y) =>
    y.points - x.points || y.scoreDiff - x.scoreDiff || y.averageScore - x.averageScore ||
    x.bot.name.localeCompare(y.bot.name));
  return { rows, duels };
}

// Version comparison: versionX and versionY each face the same opponents on
// the same seeds. For every pairing we line the two duel logs up order by
// order (same orders, same opponent) and collect the orders where the
// outcome changed: different winner, or different points earned by the
// version under test.
export function compareBotVersions(versionX, versionY, opponents, seeds) {
  const pairings = [];
  let totalX = 0, totalY = 0, winsX = 0, winsY = 0, drawsX = 0, drawsY = 0;
  for (const opponent of opponents) {
    for (const seed of seeds) {
      const logX = runDuel(seed, versionX, opponent);
      const logY = runDuel(seed, versionY, opponent);
      totalX += logX.totals.A; totalY += logY.totals.A;
      if (logX.winner === "A") winsX++; else if (logX.winner === "draw") drawsX++;
      if (logY.winner === "A") winsY++; else if (logY.winner === "draw") drawsY++;
      const changedOrders = [];
      for (let k = 0; k < logX.entries.length; k++) {
        const ex = logX.entries[k], ey = logY.entries[k];
        // The version under test sits in seat A in playing 1, seat B in
        // playing 2 (seats swapped), in both logs alike.
        const seat = ex.playing === 1 ? "A" : "B";
        const earnedX = ex.winnerSeat === seat ? ex.earned : 0;
        const earnedY = ey.winnerSeat === seat ? ey.earned : 0;
        const wonX = ex.winnerSeat === seat, wonY = ey.winnerSeat === seat;
        if (wonX !== wonY || earnedX !== earnedY) {
          changedOrders.push({
            playing: ex.playing, orderIndex: ex.orderIndex,
            size: ex.size, ceiling: ex.ceiling, cost: ex.cost,
            bidX: ex.bids[seat === "A" ? 0 : 1].bid,
            bidY: ey.bids[seat === "A" ? 0 : 1].bid,
            opponentBidX: ex.bids[seat === "A" ? 1 : 0].bid,
            opponentBidY: ey.bids[seat === "A" ? 1 : 0].bid,
            earnedX, earnedY,
            outcomeX: wonX ? "won +" + earnedX : ex.winnerSeat ? "lost" : "nobody",
            outcomeY: wonY ? "won +" + earnedY : ey.winnerSeat ? "lost" : "nobody",
          });
        }
      }
      pairings.push({
        opponent, seed, logX, logY, changedOrders,
        scoreX: logX.totals.A, oppScoreX: logX.totals.B,
        scoreY: logY.totals.A, oppScoreY: logY.totals.B,
      });
    }
  }
  return {
    versionX, versionY, opponents, seeds, pairings,
    totalX, totalY, difference: totalY - totalX,
    winsX, winsY, drawsX, drawsY,
    changedCount: pairings.reduce((n, p) => n + p.changedOrders.length, 0),
  };
}
