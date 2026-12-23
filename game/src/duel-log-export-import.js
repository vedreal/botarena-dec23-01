// duel-log-export-import.js — JSON export and import of a full duel log,
// plus verification: an imported log is re-run from its seed and bots and
// must reproduce the same hash, so a tampered or stale log is caught.

import { runDuel, hashDuelLog } from "./duel-engine.js";
import { botById } from "./reference-bots.js";

export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

export function downloadDuelLog(log) {
  const blob = new Blob([exportDuelLogJson(log)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "botarena-duel-" + log.seed + "-" + log.hash.slice(0, 8) + ".json";
  a.click();
  URL.revokeObjectURL(url);
}

// Parse and shape-check an imported log. Returns { log } or { error }.
export function importDuelLogJson(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch {
    return { error: "Not valid JSON." };
  }
  if (!log || log.app !== "BotArena" || typeof log.seed !== "string" ||
      !log.bots || !Array.isArray(log.entries) || !log.totals) {
    return { error: "Not a BotArena duel log (needs app, seed, bots, entries, totals)." };
  }
  if (log.entries.length !== 60) {
    return { error: "A duel log holds 60 entries (30 orders, seats swapped); this one holds " + log.entries.length + "." };
  }
  return { log };
}

// Re-run the duel from seed + bots and compare hashes. This is the replay
// guarantee: the log you imported is exactly the duel that seed produces.
export function verifyDuelLog(log) {
  const botA = botById(log.bots.A);
  const botB = botById(log.bots.B);
  if (!botA || !botB) {
    return { ok: false, note: "Unknown bot id in log (" + log.bots.A + " / " + log.bots.B + "); cannot re-run." };
  }
  const rerun = runDuel(log.seed, botA, botB);
  const storedHashOk = hashDuelLog(log) === log.hash;
  const rerunOk = rerun.hash === log.hash;
  return {
    ok: storedHashOk && rerunOk,
    hash: log.hash,
    rerunHash: rerun.hash,
    note: storedHashOk && rerunOk
      ? "Verified: re-running seed " + log.seed + " reproduces hash " + log.hash + " exactly."
      : "Mismatch: stored hash " + log.hash + ", re-run hash " + rerun.hash + ".",
    rerun,
  };
}

// One-line explanation of an entry, used by the replay screen ("why was this
// order won or lost?") and by the version comparison's changed-orders list.
export function explainEntry(entry, names) {
  const [a, b] = entry.bids;
  const fmt = (x) => x.bid === null ? "pass" : String(x.bid) + (x.valid ? "" : " (invalid: " + x.why + ")");
  const head = "Order " + (entry.orderIndex + 1) + " · size " + entry.size +
    " · ceiling " + entry.ceiling + " · cost " + entry.cost +
    " — " + names.A + " bid " + fmt(a) + ", " + names.B + " bid " + fmt(b) + ".";
  const tail = entry.winnerSeat
    ? " " + names[entry.winnerSeat] + " wins and earns " + entry.earned + " (" + entry.reason + ")."
    : " Nobody wins (" + entry.reason + ").";
  return head + tail;
}
