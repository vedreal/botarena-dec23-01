// duel-engine.js — the deterministic sealed-bid duel engine of BotArena.
//
// Rules (exactly as the brief states them):
//   * A duel is 30 delivery orders. Each order needs 1..5 capacity units and
//     has a price ceiling of 8..28 points. Each bot starts with 24 capacity.
//   * On every order both bots see the order size, the ceiling and their own
//     remaining capacity, and each submits one hidden integer bid, or passes.
//   * A bid is valid only if it is above the bot's cost (3 points per unit),
//     not above the ceiling, and the bot has enough capacity left.
//   * The lowest valid bid wins; on equal bids the fixed seat priority
//     decides (seat A, the first seat, has priority — shown in the app).
//   * The winner spends the capacity and earns its own bid minus its cost.
//   * An order with no valid bid goes to nobody.
//   * The same order sequence is played twice with the seats swapped, each
//     bot starting each playing again with 24 units. The higher total score
//     wins the duel; equal totals are a draw.
//
// Everything is a pure function of (seed, botA, botB): the same seed and the
// same two bots always produce exactly the same duel log, byte for byte.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = "A"; // fixed: seat A wins equal bids

// --- seeded randomness -------------------------------------------------------
// A string seed is hashed (xmur3) into a 32-bit state and expanded with
// mulberry32. No Math.random anywhere: replays are bit-identical.

export function hashSeedString(seed) {
  let h = 1779033703 ^ String(seed).length;
  const s = String(seed);
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

export function makeSeededRng(seed) {
  let state = hashSeedString(seed) || 1;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- order sequence ----------------------------------------------------------
// Sizes 1..5 (small orders a little more common). The ceiling is drawn around
// the order's cost so most orders are contestable, but a large order can draw
// a ceiling at or below cost — then no bid can be valid and it goes to
// nobody, exactly as the rules allow. Ceilings are always within 8..28.

export function generateOrders(seed) {
  const rng = makeSeededRng("orders:" + seed);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    const r = rng();
    const size = r < 0.24 ? 1 : r < 0.48 ? 2 : r < 0.7 ? 3 : r < 0.88 ? 4 : 5;
    const cost = COST_PER_UNIT * size;
    const headroom = Math.floor(rng() * 18) - 4; // -4 .. +13 over cost
    const ceiling = Math.max(8, Math.min(28, cost + headroom));
    orders.push({ index: i, size, ceiling, cost });
  }
  return orders;
}

// --- one playing of the sequence --------------------------------------------
// seatA / seatB are bot objects { id, name, bid(state) } where state is the
// visible state only: { orderIndex, ordersLeft, size, ceiling, cost,
// capacityLeft, score, seat, seed }. A bot returns an integer bid or null
// (pass). The engine validates every bid; an invalid bid counts as no bid
// and the log says why.

export function validateBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, why: "passed" };
  if (!Number.isInteger(bid)) return { valid: false, why: "not an integer bid" };
  if (capacityLeft < order.size)
    return { valid: false, why: "not enough capacity left" };
  if (bid <= order.cost)
    return { valid: false, why: "bid not above cost " + order.cost };
  if (bid > order.ceiling)
    return { valid: false, why: "bid above ceiling " + order.ceiling };
  return { valid: true, why: "valid" };
}

export function playSequence(orders, seatA, seatB, seed, playing) {
  const seats = [
    { bot: seatA, seat: "A", capacityLeft: START_CAPACITY, score: 0, won: 0 },
    { bot: seatB, seat: "B", capacityLeft: START_CAPACITY, score: 0, won: 0 },
  ];
  const entries = [];
  for (const order of orders) {
    const bids = seats.map((s) => {
      const visibleState = {
        orderIndex: order.index,
        ordersLeft: ORDERS_PER_DUEL - order.index,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        capacityLeft: s.capacityLeft,
        score: s.score,
        seat: s.seat,
        seed: String(seed),
        playing,
      };
      let bid = null;
      try {
        bid = s.bot.bid(visibleState);
      } catch {
        bid = null; // a crashing bot passes; the duel stays deterministic
      }
      const check = validateBid(bid, order, s.capacityLeft);
      return { seat: s.seat, botId: s.bot.id, bid: bid ?? null, ...check };
    });

    const [a, b] = bids;
    let winnerSeat = null;
    let reason;
    if (a.valid && b.valid) {
      if (a.bid < b.bid) { winnerSeat = "A"; reason = "lowest valid bid wins"; }
      else if (b.bid < a.bid) { winnerSeat = "B"; reason = "lowest valid bid wins"; }
      else { winnerSeat = SEAT_PRIORITY; reason = "equal bids: fixed seat priority (seat A) decides"; }
    } else if (a.valid || b.valid) {
      winnerSeat = a.valid ? "A" : "B";
      const loser = a.valid ? b : a;
      reason = "only valid bid wins (opponent " + loser.why + ")";
    } else {
      reason = order.ceiling <= order.cost
        ? "no valid bid: ceiling " + order.ceiling + " is not above cost " + order.cost + ", order goes to nobody"
        : "no valid bid (" + a.why + " / " + b.why + "), order goes to nobody";
    }

    let earned = 0;
    if (winnerSeat) {
      const w = seats[winnerSeat === "A" ? 0 : 1];
      const winningBid = bids[winnerSeat === "A" ? 0 : 1].bid;
      earned = winningBid - order.cost;
      w.capacityLeft -= order.size;
      w.score += earned;
      w.won += 1;
    }

    entries.push({
      playing,
      orderIndex: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      bids,
      winnerSeat,
      winnerBotId: winnerSeat ? seats[winnerSeat === "A" ? 0 : 1].bot.id : null,
      earned,
      reason,
      capacityAfter: { A: seats[0].capacityLeft, B: seats[1].capacityLeft },
      scoreAfter: { A: seats[0].score, B: seats[1].score },
    });
  }
  return { entries, seats };
}

// --- the full duel: same orders twice, seats swapped -------------------------

export function runDuel(seed, botA, botB) {
  const orders = generateOrders(seed);
  const first = playSequence(orders, botA, botB, seed, 1);
  const second = playSequence(orders, botB, botA, seed, 2); // seats swapped
  // Totals per duel side across both playings (by seat position, so a bot
  // duelling itself still gets two separate totals).
  const scoreA = first.seats[0].score + second.seats[1].score;
  const scoreB = first.seats[1].score + second.seats[0].score;
  const log = {
    app: "BotArena",
    version: 1,
    seed: String(seed),
    bots: { A: botA.id, B: botB.id },
    names: { A: botA.name, B: botB.name },
    rules: {
      orders: ORDERS_PER_DUEL,
      startCapacity: START_CAPACITY,
      costPerUnit: COST_PER_UNIT,
      seatPriority: SEAT_PRIORITY,
    },
    orders,
    entries: [...first.entries, ...second.entries],
    totals: { A: scoreA, B: scoreB },
    winner: scoreA > scoreB ? "A" : scoreB > scoreA ? "B" : "draw",
  };
  log.hash = hashDuelLog(log);
  return log;
}

// Short stable hash of the canonical duel log (cyrb53, hex). Shown on the
// arena and replay screens so a replay can be checked at a glance.
export function hashDuelLog(log) {
  const canonical = JSON.stringify({
    seed: log.seed, bots: log.bots, orders: log.orders,
    entries: log.entries, totals: log.totals, winner: log.winner,
  });
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}
