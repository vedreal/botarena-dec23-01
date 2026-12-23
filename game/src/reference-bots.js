// reference-bots.js — the built-in deterministic bots of BotArena, and the
// bot interface every developer bot follows:
//
//   A bot is an object { id, name, blurb, bid(state) }.
//   bid(state) receives ONLY the visible state and returns one integer bid
//   or null to pass. Visible state:
//     { orderIndex, ordersLeft, size, ceiling, cost, capacityLeft, score,
//       seat, seed, playing }
//   A bid counts only if cost < bid <= ceiling and capacityLeft >= size.
//   The lowest valid bid wins the order; the winner earns bid - cost.
//
// Every built-in bot is a pure function of the visible state (Zufall-fix
// derives its pseudo-randomness from the seed), so duels replay exactly.

import { makeSeededRng } from "./duel-engine.js";

function clampBid(state, bid) {
  if (state.capacityLeft < state.size) return null;
  if (state.ceiling <= state.cost) return null; // no valid bid exists
  return Math.max(state.cost + 1, Math.min(state.ceiling, Math.round(bid)));
}

// Sprint: bids low to win volume — cost plus one point per unit.
export const sprintBot = {
  id: "sprint",
  name: "Sprint",
  blurb: "Bids low to win volume: cost + 1 per unit, takes almost every order it can carry.",
  bid(state) {
    return clampBid(state, state.cost + state.size);
  },
};

// Marge: bids for margin — just under the ceiling, wins rarely, earns much.
export const margeBot = {
  id: "marge",
  name: "Marge",
  blurb: "Bids for margin: one point under the ceiling, happy to lose cheap orders.",
  bid(state) {
    if (state.ceiling - state.cost < 4) return null; // not worth the capacity
    return clampBid(state, state.ceiling - 1);
  },
};

// Taktik: adapts to remaining capacity and orders left. Capacity is the real
// currency: 24 units over 30 orders. When capacity is plentiful relative to
// the orders left it bids keenly; when capacity is scarce it raises its price
// and only spends units on orders that pay well per unit.
export function makeTaktikBot(version) {
  return {
    id: version === 2 ? "taktik-v2" : "taktik",
    name: version === 2 ? "Taktik v2" : "Taktik",
    blurb: version === 2
      ? "Taktik, tuned: sharper scarcity pricing and a late-duel capacity dump."
      : "Adapts to remaining capacity and orders left: scarce capacity bids high, plentiful capacity bids keen.",
    bid(state) {
      const { size, ceiling, cost, capacityLeft, ordersLeft } = state;
      if (capacityLeft < size || ceiling <= cost) return null;
      const maxMargin = ceiling - cost;
      // Expected remaining demand: average order ~2.9 units.
      const demandLeft = ordersLeft * 2.9;
      const scarcity = Math.min(1.6, demandLeft / Math.max(1, capacityLeft));
      // Fraction of the available margin to ask for.
      let ask = version === 2
        ? 0.55 + 0.20 * (scarcity - 0.6)
        : 0.45 + 0.25 * (scarcity - 0.6);
      // Big orders tie up capacity: charge more per unit for them.
      ask += (size - 2.9) * 0.03;
      // End of the playing: unused capacity is worthless, bid to spend it.
      if (ordersLeft <= 4) ask *= version === 2 ? 0.45 : 0.5;
      else if (ordersLeft <= 8) ask *= 0.8;
      // Thin orders are not worth scarce units.
      const minMarginPerUnit = version === 2 ? 1.1 : 0.9;
      if (maxMargin / size < minMarginPerUnit && scarcity > 1.15 && ordersLeft > 5) return null;
      return clampBid(state, cost + Math.max(1, Math.round(maxMargin * Math.max(0.08, Math.min(0.9, ask)))));
    },
  };
}
export const taktikBot = makeTaktikBot(1);
export const taktikV2Bot = makeTaktikBot(2);

// Scharf: models the opponent. Most bots bid somewhere in the lower half of
// the margin; Scharf shades just under the expected rival bid, and shades
// harder on small orders where losing costs little capacity.
export const scharfBot = {
  id: "scharf",
  name: "Scharf",
  blurb: "Shades under the expected rival bid; keener on small orders, pricier on big ones.",
  bid(state) {
    const { size, ceiling, cost, capacityLeft, ordersLeft } = state;
    if (capacityLeft < size || ceiling <= cost) return null;
    const maxMargin = ceiling - cost;
    let frac = 0.46 + size * 0.04; // 0.50 .. 0.66 of the margin
    if (ordersLeft <= 5 && capacityLeft >= size * 2) frac *= 0.6;
    if (capacityLeft <= 6 && ordersLeft > 10) frac += 0.18; // protect last units
    return clampBid(state, cost + Math.max(1, Math.round(maxMargin * frac)));
  },
};

// Geduld: patient. Passes thin orders early, spends its 24 units only where
// the margin per unit is fat, then dumps remaining capacity at the end.
export const geduldBot = {
  id: "geduld",
  name: "Geduld",
  blurb: "Patient: passes thin orders, spends capacity only on fat margins, dumps the rest late.",
  bid(state) {
    const { size, ceiling, cost, capacityLeft, ordersLeft } = state;
    if (capacityLeft < size || ceiling <= cost) return null;
    const marginPerUnit = (ceiling - cost) / size;
    if (ordersLeft > 6 && marginPerUnit < 2.2) return null;
    const frac = ordersLeft <= 6 ? 0.22 : 0.55;
    return clampBid(state, cost + Math.max(1, Math.round((ceiling - cost) * frac)));
  },
};

// Zufall-fix: seeded pseudo-random. The draw is derived from seed + playing +
// order, so it is random-looking but replays bit-identically.
export const zufallFixBot = {
  id: "zufall-fix",
  name: "Zufall-fix",
  blurb: "Seeded pseudo-random bids between cost+1 and the ceiling; same seed, same bids.",
  bid(state) {
    if (state.capacityLeft < state.size || state.ceiling <= state.cost) return null;
    const rng = makeSeededRng(
      "zufall:" + state.seed + ":" + state.playing + ":" + state.orderIndex + ":" + state.seat,
    );
    if (rng() < 0.12) return null; // sometimes passes
    const span = state.ceiling - state.cost;
    return state.cost + 1 + Math.floor(rng() * span);
  },
};

export const BUILT_IN_BOTS = [sprintBot, margeBot, taktikBot, scharfBot, geduldBot, zufallFixBot];
export const ALL_BOTS = [...BUILT_IN_BOTS, taktikV2Bot];

export function botById(id) {
  return ALL_BOTS.find((b) => b.id === id) || null;
}

// Register your own bot: give it a unique id, a name, and a bid(state)
// function returning an integer bid or null. It then appears in the arena
// pickers next to the built-ins. See the Developer screen for an example.
const customBots = [];
export function registerBot(bot) {
  if (!bot || typeof bot.bid !== "function" || !bot.id || !bot.name) {
    throw new Error("registerBot needs { id, name, bid(state) }");
  }
  customBots.push(bot);
  ALL_BOTS.push(bot);
  return bot;
}
export function registeredCustomBots() {
  return [...customBots];
}
