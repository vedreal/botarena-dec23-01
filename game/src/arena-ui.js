// arena-ui.js — the five BotArena screens, all driven by the real engine:
//   1. Arena / live duel   2. Replay   3. Leaderboard (round-robin)
//   4. Version comparison  5. Developer (bot interface, log export/import)
// Nothing here hard-codes a result: every number on screen comes out of
// duel-engine.js, reference-bots.js and leaderboard-and-version-comparison.js.

import { runDuel, START_CAPACITY } from "./duel-engine.js";
import { ALL_BOTS, BUILT_IN_BOTS, botById, taktikBot, taktikV2Bot } from "./reference-bots.js";
import {
  exportDuelLogJson, downloadDuelLog, importDuelLogJson, verifyDuelLog, explainEntry,
} from "./duel-log-export-import.js";
import { runRoundRobinLeaderboard, compareBotVersions } from "./leaderboard-and-version-comparison.js";

const app = document.getElementById("app");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Shared state: the current duel and how far the viewer has stepped into it.
const state = {
  screen: "arena",
  botAId: "taktik",
  botBId: "scharf",
  seed: "arena-42",
  log: null,
  cursor: 0, // entries revealed, 0..60
  playing: false,
  timer: null,
  replaySeed: "arena-42",
  replayBotAId: "taktik",
  replayBotBId: "scharf",
  replayLog: null,
  replayCursor: 0,
  boardSeeds: "league-1,league-2,league-3,league-4,league-5,league-6",
  compareSeeds: "cmp-1,cmp-2,cmp-3,cmp-4",
  devNote: "",
};

function newDuel() {
  state.log = runDuel(state.seed, botById(state.botAId), botById(state.botBId));
  state.cursor = 0;
  stopPlay();
}
function stopPlay() {
  state.playing = false;
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
}

// State of the duel after `cursor` entries, for the score/capacity panels.
function snapshotAt(log, cursor) {
  if (cursor === 0) {
    return { score: { A: 0, B: 0 }, capacity: { A: START_CAPACITY, B: START_CAPACITY }, entry: null };
  }
  const entry = log.entries[cursor - 1];
  // Totals accumulate across both playings; capacity resets each playing.
  let scoreA = 0, scoreB = 0;
  for (let i = 0; i < cursor; i++) {
    const e = log.entries[i];
    // Seat A of playing 2 is bot B of the duel, and vice versa.
    const botOfSeat = e.playing === 1 ? { A: "A", B: "B" } : { A: "B", B: "A" };
    if (e.winnerSeat) {
      if (botOfSeat[e.winnerSeat] === "A") scoreA += e.earned; else scoreB += e.earned;
    }
  }
  return { score: { A: scoreA, B: scoreB }, capacity: entry.capacityAfter, entry };
}

function botOptions(selectedId) {
  return ALL_BOTS.map((b) =>
    `<option value="${b.id}"${b.id === selectedId ? " selected" : ""}>${esc(b.name)}</option>`).join("");
}

function seedHashBar(log, big) {
  return `<div class="seedhash${big ? " big" : ""}">
    <div><div class="k">SEED</div><div class="v">${esc(log.seed)}</div></div>
    <div><div class="k">DUEL-LOG HASH</div><div class="v">${log.hash}</div></div>
    <div class="muted small">Same seed + same bots = same log, byte for byte.<br>
    Seat priority on equal bids: <b>seat A</b> (fixed).</div>
  </div>`;
}

function botPanel(log, cursor, side) {
  // side is the duel side "A"/"B"; the seat it occupies flips in playing 2.
  const snap = snapshotAt(log, cursor);
  const playing = cursor === 0 ? 1 : log.entries[Math.min(cursor, 60) - 1].playing;
  const seat = playing === 1 ? side : (side === "A" ? "B" : "A");
  const entry = snap.entry;
  const bid = entry && entry.playing === playing ? entry.bids[seat === "A" ? 0 : 1] : null;
  const cap = entry && entry.playing === playing ? entry.capacityAfter[seat] : START_CAPACITY;
  const won = entry && entry.winnerSeat === seat && entry.playing === playing;
  const bot = botById(log.bots[side]);
  return `<div class="botcard ${side.toLowerCase()}${won ? " win" : ""}">
    <div class="seat">SEAT ${seat}${seat === "A" ? " · TIE PRIORITY" : ""} · PLAYING ${playing} OF 2</div>
    <div class="botname">${esc(log.names[side])}</div>
    <div class="muted small">${esc(bot ? bot.blurb : "")}</div>
    <div class="row" style="align-items:flex-end;gap:20px">
      <div><div class="seat">SCORE</div><div class="bigscore">${snap.score[side]}</div></div>
      <div class="grow"><div class="seat">CAPACITY LEFT ${cap} / ${START_CAPACITY}</div>
        <div class="capbar"><div class="capfill" style="width:${(cap / START_CAPACITY) * 100}%"></div></div>
        <div>${bid ? `<span class="bidchip ${bid.valid ? "good" : "bad"}">${bid.bid === null ? "pass" : "bid " + bid.bid}${bid.valid || bid.bid === null ? "" : " · " + esc(bid.why)}</span>` : `<span class="bidchip">bid —</span>`}
        ${won ? `<span class="pill" style="color:var(--green)">WINS +${entry.earned}</span>` : ""}</div>
      </div>
    </div>
  </div>`;
}

function orderBox(log, cursor) {
  if (cursor === 0) return `<div class="orderbox"><div class="n">READY</div><div class="big">30 orders</div>
    <div class="muted">press play or step</div></div>`;
  const e = log.entries[cursor - 1];
  return `<div class="orderbox">
    <div class="n">PLAYING ${e.playing} · ORDER ${e.orderIndex + 1} / 30</div>
    <div class="big">size ${e.size} · ceiling ${e.ceiling}</div>
    <div class="muted">cost ${e.cost} (3/unit) · valid bids: ${e.cost + 1}..${e.ceiling}</div>
    <div style="margin-top:6px">${e.winnerSeat
      ? `<span class="pill ${e.winnerSeat.toLowerCase()}">${esc(log.names[e.playing === 1 ? e.winnerSeat : (e.winnerSeat === "A" ? "B" : "A")])} wins +${e.earned}</span>`
      : `<span class="pill none">nobody wins</span>`}</div>
  </div>`;
}

function entriesTable(log, cursor, limit) {
  const rows = log.entries.slice(0, limit || 60).map((e, i) => {
    const nameOf = (seat) => log.names[e.playing === 1 ? seat : (seat === "A" ? "B" : "A")];
    const fmt = (b) => b.bid === null ? "pass" : b.bid + (b.valid ? "" : " ✗");
    return `<tr class="${i === cursor - 1 ? "cur" : i < cursor ? "done" : ""}">
      <td>${e.playing}.${e.orderIndex + 1}</td><td>${e.size}</td><td>${e.ceiling}</td><td>${e.cost}</td>
      <td>${esc(nameOf("A"))}: ${fmt(e.bids[0])}</td><td>${esc(nameOf("B"))}: ${fmt(e.bids[1])}</td>
      <td>${e.winnerSeat ? esc(nameOf(e.winnerSeat)) + " +" + e.earned : "—"}</td>
      <td class="muted">${esc(e.reason)}</td></tr>`;
  }).join("");
  return `<div class="scroll"><table><thead><tr><th>order</th><th>size</th><th>ceiling</th><th>cost</th>
    <th>seat A bid</th><th>seat B bid</th><th>winner</th><th>why</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function duelStage(log, cursor, hideSeedBar) {
  const snap = snapshotAt(log, cursor);
  const finished = cursor >= 60;
  const verdict = finished
    ? (log.winner === "draw"
        ? `Draw, ${log.totals.A} – ${log.totals.B}.`
        : `${esc(log.names[log.winner])} wins the duel ${log.totals[log.winner]} – ${log.totals[log.winner === "A" ? "B" : "A"]} (both seat orders counted).`)
    : null;
  return `
    ${hideSeedBar ? "" : seedHashBar(log, false)}
    <div class="vs">${botPanel(log, cursor, "A")}${orderBox(log, cursor)}${botPanel(log, cursor, "B")}</div>
    ${snap.entry ? `<div class="why">${esc(explainEntry(snap.entry, {
      A: log.names[snap.entry.playing === 1 ? "A" : "B"],
      B: log.names[snap.entry.playing === 1 ? "B" : "A"],
    }))}</div>` : `<div class="why">Both bots bid hidden on every order. Lowest valid bid wins and earns bid − cost. After 30 orders the seats swap and the same orders are played again.</div>`}
    ${verdict ? `<div class="why" style="border-color:var(--green);margin-top:10px"><b>${verdict}</b></div>` : ""}`;
}

// --- screen 1: arena / live duel ---------------------------------------------
function renderArena() {
  const log = state.log;
  app.innerHTML = `
  <div class="card">
    <div class="row">
      <div><label>Bot A</label><br><select id="botA">${botOptions(state.botAId)}</select></div>
      <div><label>Bot B</label><br><select id="botB">${botOptions(state.botBId)}</select></div>
      <div><label>Seed</label><br><input type="text" id="seed" value="${esc(state.seed)}" size="16"></div>
      <div><label>&nbsp;</label><br><button class="act" id="newDuel">New duel</button></div>
      <div class="grow"></div>
      <div><label>Playback</label><br>
        <button class="ghost" id="back">◀ step back</button>
        <button class="act" id="play">${state.playing ? "❚❚ pause" : "▶ play"}</button>
        <button class="ghost" id="fwd">step forward ▶</button>
        <button class="ghost" id="finish">finish ⏭</button>
      </div>
    </div>
    <div style="margin-top:12px">${duelStage(log, state.cursor)}</div>
    <input type="range" id="scrub" min="0" max="60" value="${state.cursor}">
    <div class="muted small">Order ${state.cursor} of 60 (30 orders × 2 seat orders). Scrub, step, or play through the whole duel.</div>
  </div>
  <div class="card"><h2>Every order so far</h2>${entriesTable(log, state.cursor, Math.max(state.cursor, 1))}</div>`;
  const $ = (id) => document.getElementById(id);
  $("newDuel").onclick = () => {
    state.botAId = $("botA").value; state.botBId = $("botB").value; state.seed = $("seed").value || "arena-42";
    newDuel(); render();
  };
  $("back").onclick = () => { stopPlay(); state.cursor = Math.max(0, state.cursor - 1); render(); };
  $("fwd").onclick = () => { stopPlay(); state.cursor = Math.min(60, state.cursor + 1); render(); };
  $("finish").onclick = () => { stopPlay(); state.cursor = 60; render(); };
  $("scrub").oninput = (e) => { stopPlay(); state.cursor = Number(e.target.value); render(); };
  $("play").onclick = () => {
    if (state.playing) { stopPlay(); render(); return; }
    if (state.cursor >= 60) state.cursor = 0;
    state.playing = true;
    state.timer = setInterval(() => {
      state.cursor = Math.min(60, state.cursor + 1);
      if (state.cursor >= 60) stopPlay();
      render();
    }, 650);
    render();
  };
}

// --- screen 2: replay ---------------------------------------------------------
function renderReplay() {
  if (!state.replayLog) {
    state.replayLog = runDuel(state.replaySeed, botById(state.replayBotAId), botById(state.replayBotBId));
  }
  const log = state.replayLog;
  const check = verifyDuelLog(log);
  app.innerHTML = `
  <div class="card">
    <h2>Replay a finished duel from its seed</h2>
    <div class="row">
      <div><label>Bot A</label><br><select id="rBotA">${botOptions(state.replayBotAId)}</select></div>
      <div><label>Bot B</label><br><select id="rBotB">${botOptions(state.replayBotBId)}</select></div>
      <div><label>Seed</label><br><input type="text" id="rSeed" value="${esc(state.replaySeed)}" size="16"></div>
      <div><label>&nbsp;</label><br><button class="act" id="openReplay">Open replay</button></div>
      <div class="grow"></div>
      <div><label>Step</label><br>
        <button class="ghost" id="rBack">◀ back</button>
        <button class="ghost" id="rFwd">forward ▶</button>
        <button class="ghost" id="rEnd">end ⏭</button>
      </div>
    </div>
    <div style="margin:14px 0">${seedHashBar(log, true)}</div>
    <div class="why" style="border-color:${check.ok ? "var(--green)" : "var(--red)"}">${esc(check.note)}</div>
    <div style="margin-top:12px">${duelStage(log, state.replayCursor, true)}</div>
    <input type="range" id="rScrub" min="0" max="60" value="${state.replayCursor}">
    <div class="muted small">Stepped to order ${state.replayCursor} of 60. The panel above says why each order was won or lost.</div>
  </div>
  <div class="card"><h2>Full duel log</h2>${entriesTable(log, state.replayCursor)}</div>`;
  const $ = (id) => document.getElementById(id);
  $("openReplay").onclick = () => {
    state.replayBotAId = $("rBotA").value; state.replayBotBId = $("rBotB").value;
    state.replaySeed = $("rSeed").value || "arena-42";
    state.replayLog = runDuel(state.replaySeed, botById(state.replayBotAId), botById(state.replayBotBId));
    state.replayCursor = 0; render();
  };
  $("rBack").onclick = () => { state.replayCursor = Math.max(0, state.replayCursor - 1); render(); };
  $("rFwd").onclick = () => { state.replayCursor = Math.min(60, state.replayCursor + 1); render(); };
  $("rEnd").onclick = () => { state.replayCursor = 60; render(); };
  $("rScrub").oninput = (e) => { state.replayCursor = Number(e.target.value); render(); };
}

// --- screen 3: leaderboard ----------------------------------------------------
function renderBoard() {
  const seeds = state.boardSeeds.split(",").map((s) => s.trim()).filter(Boolean);
  const { rows, duels } = runRoundRobinLeaderboard(BUILT_IN_BOTS, seeds);
  app.innerHTML = `
  <div class="card">
    <h2>Leaderboard — round-robin of all built-in bots</h2>
    <p class="muted">Every pair duels on every seed; each duel already plays both seat orders.
    League points: <b>3 per win, 1 per draw</b>. ${duels.length} duels in this table.</p>
    <div class="row">
      <div class="grow"><label>Seeds (comma separated)</label><br>
      <input type="text" id="boardSeeds" value="${esc(state.boardSeeds)}" style="width:100%"></div>
      <div><label>&nbsp;</label><br><button class="act" id="runBoard">Run league</button></div>
    </div>
    <table style="margin-top:14px"><thead><tr>
      <th>#</th><th>bot</th><th>played</th><th>W</th><th>D</th><th>L</th>
      <th>league points</th><th>average score</th><th>score diff</th><th>style</th>
    </tr></thead><tbody>
    ${rows.map((r, i) => `<tr>
      <td class="${i === 0 ? "rank1" : ""}">${i + 1}</td>
      <td><b>${esc(r.bot.name)}</b></td><td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
      <td><b>${r.points}</b></td><td>${r.averageScore.toFixed(1)}</td>
      <td>${r.scoreDiff >= 0 ? "+" : ""}${r.scoreDiff}</td>
      <td class="muted small">${esc(r.bot.blurb)}</td></tr>`).join("")}
    </tbody></table>
    <p class="muted small">Deterministic: the same seed list always produces this exact table.
    Click a duel seed in the arena to watch any pairing order by order.</p>
  </div>`;
  document.getElementById("runBoard").onclick = () => {
    state.boardSeeds = document.getElementById("boardSeeds").value;
    render();
  };
}

// --- screen 4: version comparison ---------------------------------------------
function renderCompare() {
  const seeds = state.compareSeeds.split(",").map((s) => s.trim()).filter(Boolean);
  const opponents = [botById("sprint"), botById("scharf"), botById("geduld")];
  const cmp = compareBotVersions(taktikBot, taktikV2Bot, opponents, seeds);
  const diff = cmp.difference;
  app.innerHTML = `
  <div class="card">
    <h2>Version comparison — Taktik v1 vs Taktik v2</h2>
    <p class="muted">Both versions face the <b>same three opponents</b> (Sprint, Scharf, Geduld)
    on the <b>same seeds</b>, so every difference below is the version change, not luck.</p>
    <div class="row">
      <div class="grow"><label>Seeds (comma separated)</label><br>
      <input type="text" id="cmpSeeds" value="${esc(state.compareSeeds)}" style="width:100%"></div>
      <div><label>&nbsp;</label><br><button class="act" id="runCmp">Run comparison</button></div>
    </div>
    <div class="vs" style="grid-template-columns:1fr auto 1fr">
      <div class="botcard a"><div class="seat">VERSION X</div><div class="botname">Taktik v1</div>
        <div class="bigscore">${cmp.totalX}</div>
        <div class="muted">total points · ${cmp.winsX} duel wins · ${cmp.drawsX} draws</div></div>
      <div class="orderbox"><div class="n">DIFFERENCE (v2 − v1)</div>
        <div class="big ${diff >= 0 ? "diff-pos" : "diff-neg"}">${diff >= 0 ? "+" : ""}${diff}</div>
        <div class="muted">${cmp.changedCount} orders changed outcome</div></div>
      <div class="botcard b"><div class="seat">VERSION Y</div><div class="botname">Taktik v2</div>
        <div class="bigscore">${cmp.totalY}</div>
        <div class="muted">total points · ${cmp.winsY} duel wins · ${cmp.drawsY} draws</div></div>
    </div>
    <table><thead><tr><th>opponent</th><th>seed</th><th>v1 score</th><th>v2 score</th><th>Δ</th><th>orders changed</th></tr></thead>
    <tbody>${cmp.pairings.map((p) => `<tr>
      <td><b>${esc(p.opponent.name)}</b></td><td><code>${esc(p.seed)}</code></td>
      <td>${p.scoreX} – ${p.oppScoreX}</td><td>${p.scoreY} – ${p.oppScoreY}</td>
      <td class="${p.scoreY - p.scoreX >= 0 ? "diff-pos" : "diff-neg"}">${p.scoreY - p.scoreX >= 0 ? "+" : ""}${p.scoreY - p.scoreX}</td>
      <td>${p.changedOrders.length}</td></tr>`).join("")}</tbody></table>
  </div>
  <div class="card"><h2>Orders where the result changed</h2>
    <div class="scroll" style="max-height:420px"><table><thead><tr>
      <th>opponent · seed</th><th>order</th><th>size / ceiling / cost</th>
      <th>v1 bid → outcome</th><th>v2 bid → outcome</th><th>opponent bid</th>
    </tr></thead><tbody>
    ${cmp.pairings.flatMap((p) => p.changedOrders.map((c) => `<tr>
      <td>${esc(p.opponent.name)} · <code>${esc(p.seed)}</code></td>
      <td>${c.playing}.${c.orderIndex + 1}</td>
      <td>${c.size} / ${c.ceiling} / ${c.cost}</td>
      <td>${c.bidX === null ? "pass" : c.bidX} → ${esc(c.outcomeX)}</td>
      <td>${c.bidY === null ? "pass" : c.bidY} → ${esc(c.outcomeY)}</td>
      <td>${c.opponentBidX === null ? "pass" : c.opponentBidX}${c.opponentBidY !== c.opponentBidX ? " → " + (c.opponentBidY === null ? "pass" : c.opponentBidY) : ""}</td>
    </tr>`)).join("") || `<tr><td colspan="6" class="muted">No order changed on these seeds.</td></tr>`}
    </tbody></table></div>
  </div>`;
  document.getElementById("runCmp").onclick = () => {
    state.compareSeeds = document.getElementById("cmpSeeds").value;
    render();
  };
}

// --- screen 5: developer ------------------------------------------------------
function renderDev() {
  const log = state.log;
  app.innerHTML = `
  <div class="card">
    <h2>Developer — the bot interface</h2>
    <p>A bot is a JavaScript object with a <code>bid(state)</code> function. It receives
    <b>only the visible state</b> and returns one integer bid, or <code>null</code> to pass.
    The engine validates the bid: it counts only if <code>cost &lt; bid ≤ ceiling</code> and
    enough capacity is left. Lowest valid bid wins and earns <code>bid − cost</code>.</p>
    <pre>// my-bot.js — add a bot in three steps:
// 1. write bid(state): state = { orderIndex, ordersLeft, size, ceiling,
//    cost, capacityLeft, score, seat, seed, playing }
// 2. register it; 3. it appears in the arena pickers.
import { registerBot } from "./reference-bots.js";

export const myBot = registerBot({
  id: "my-bot",
  name: "MyBot",
  blurb: "Keen early, protects capacity late.",
  bid(state) {
    if (state.capacityLeft &lt; state.size) return null;   // cannot carry it
    if (state.ceiling &lt;= state.cost) return null;        // no valid bid exists
    const margin = state.ceiling - state.cost;
    const ask = state.ordersLeft &lt;= 5 ? 0.15 : 0.4;      // dump capacity late
    return state.cost + Math.max(1, Math.round(margin * ask));
  },
});</pre>
    <p class="muted small">Built-in bots live in <code>src/reference-bots.js</code> (Sprint, Marge,
    Taktik, Scharf, Geduld, Zufall-fix, plus Taktik v2 for the comparison screen).
    The engine is <code>src/duel-engine.js</code>; log export/import and verification are in
    <code>src/duel-log-export-import.js</code>. Keep bots deterministic — derive any
    randomness from <code>state.seed</code> like Zufall-fix does — or replays will not match.</p>
  </div>
  <div class="card">
    <h2>Duel log — JSON export &amp; import</h2>
    <p class="muted">Current arena duel: <b>${esc(log.names.A)} vs ${esc(log.names.B)}</b>,
    seed <code>${esc(log.seed)}</code>, hash <code>${log.hash}</code>.
    Export the full log (orders, every bid, reasons, totals), or paste a log below to
    import it: the import re-runs the duel from its seed and checks the hash.</p>
    <div class="row">
      <button class="act" id="exportBtn">⬇ Export duel log (JSON)</button>
      <button class="ghost" id="copyBtn">Copy JSON</button>
      <button class="ghost" id="importBtn">Import &amp; verify pasted log</button>
    </div>
    ${state.devNote ? `<div class="why" style="margin-top:12px">${esc(state.devNote)}</div>` : ""}
    <textarea id="logText" style="margin-top:12px" placeholder="Paste a BotArena duel log JSON here, then Import &amp; verify…"></textarea>
  </div>`;
  const $ = (id) => document.getElementById(id);
  $("exportBtn").onclick = () => downloadDuelLog(state.log);
  $("copyBtn").onclick = async () => {
    $("logText").value = exportDuelLogJson(state.log);
    try { await navigator.clipboard.writeText($("logText").value); state.devNote = "Duel log JSON copied and shown below."; }
    catch { state.devNote = "Duel log JSON shown below (clipboard unavailable)."; }
    render();
  };
  $("importBtn").onclick = () => {
    const { log: imported, error } = importDuelLogJson($("logText").value);
    if (error) { state.devNote = "Import failed: " + error; render(); return; }
    const check = verifyDuelLog(imported);
    state.devNote = check.note;
    if (check.ok) {
      state.replayLog = imported;
      state.replaySeed = imported.seed;
      state.replayCursor = 60;
      state.devNote += " Open the Replay tab to step through it.";
    }
    render();
  };
}

// --- shell ---------------------------------------------------------------------
function render() {
  document.querySelectorAll("#tabs button").forEach((b) =>
    b.classList.toggle("on", b.dataset.screen === state.screen));
  ({ arena: renderArena, replay: renderReplay, board: renderBoard,
     compare: renderCompare, dev: renderDev })[state.screen]();
}
document.querySelectorAll("#tabs button").forEach((b) => {
  b.onclick = () => { stopPlay(); state.screen = b.dataset.screen; render(); };
});

// Screenshot presets (?shot=arena|replay|board|compare) put each screen in a
// representative mid-action state; the same states are reachable by clicking.
const params = new URLSearchParams(location.search);
newDuel();
const shot = params.get("shot");
if (shot === "arena") {
  state.botAId = "geduld"; state.botBId = "marge"; state.seed = "arena-7";
  newDuel(); state.cursor = 16;
}
else if (shot === "replay") {
  state.screen = "replay";
  state.replayBotAId = "geduld"; state.replayBotBId = "marge"; state.replaySeed = "arena-7";
  state.replayLog = runDuel(state.replaySeed, botById(state.replayBotAId), botById(state.replayBotBId));
  state.replayCursor = 16;
}
else if (shot === "board") { state.screen = "board"; }
else if (shot === "compare") { state.screen = "compare"; }
else if (shot === "dev") { state.screen = "dev"; }
render();
