const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const sql = fs.readFileSync(path.join(__dirname, "..", "supabase_setup.sql"), "utf8");
const progressSource = html.slice(
  html.indexOf("    function createDefaultProgress()"),
  html.indexOf("    function getAccountProgressCacheKey")
);
const resetHandlerStart = html.indexOf('    document.getElementById("btn-confirm-ok").addEventListener("click", function() {');
const resetHandlerEnd = html.indexOf('    window.addEventListener("keydown"', resetHandlerStart);
const resetHandlerSource = html.slice(resetHandlerStart, resetHandlerEnd);
const resetMapProgressSource = html.slice(
  html.indexOf("    function resetMapProgress(progress)"),
  html.indexOf("    function getAccountProgressCacheKey")
);

function createProgressContext() {
  const context = vm.createContext({
    GAMEPLAY: { startingLives: 3 },
    PLAYER_START: { maxHealth: 25 },
    clamp: function(value, minimum, maximum) { return Math.max(minimum, Math.min(maximum, value)); },
    toInt: function(value, fallback) {
      const parsed = Number.parseInt(value, 10);
      return Number.isFinite(parsed) ? parsed : fallback;
    }
  });
  vm.runInContext(progressSource, context);
  return context;
}

test("map reset preserves the lifetime level and all non-map progress", function() {
  const context = createProgressContext();
  const progress = context.normalizeProgress({
    unlockedIslands: [0, 1, 2, 3, 4, 5],
    islandLevels: { "0": 10, "2": 10, "3": 10, "4": 8, "5": 4 },
    bossDefeated: [0, 1, 2, 3, 4, 5],
    lives: 2,
    bombs: 4,
    dynamite: 5,
    playerHealth: 13,
    daily50BonusLastClaim: "2026-11-27",
    coinPurchaseReceipts: ["purchase-1"]
  });

  assert.equal(progress.highestLevel, 54);
  context.resetMapProgress(progress);

  assert.deepEqual(JSON.parse(JSON.stringify(progress.unlockedIslands)), [0]);
  assert.deepEqual(JSON.parse(JSON.stringify(progress.islandLevels)), {});
  assert.deepEqual(JSON.parse(JSON.stringify(progress.bossDefeated)), []);
  assert.equal(progress.highestLevel, 54);
  assert.equal(progress.lives, 2);
  assert.equal(progress.bombs, 4);
  assert.equal(progress.dynamite, 5);
  assert.equal(progress.playerHealth, 13);
  assert.equal(progress.daily50BonusLastClaim, "2026-11-27");
  assert.deepEqual(JSON.parse(JSON.stringify(progress.coinPurchaseReceipts)), ["purchase-1"]);
});

test("the reset button persists map changes without deleting coins or inventory", function() {
  [null, { user: { id: "player-1" } }].forEach(function(session) {
    const listeners = {};
    let checkpointSaves = 0;
    let savedState = null;
    let renderedIslands = 0;
    const state = {
      coins: 425,
      selectedSkin: "blue",
      unlockedSkins: ["default", "blue"],
      progress: {
        unlockedIslands: [0, 1, 2],
        islandLevels: { "0": 10, "1": 10 },
        bossDefeated: [0, 1],
        highestLevel: 20,
        lives: 4,
        bombs: 6,
        dynamite: 3,
        playerHealth: 17
      }
    };
    const context = vm.createContext({
      document: {
        getElementById: function(id) {
          return {
            addEventListener: function(event, listener) { listeners[id] = listener; },
            classList: { add: function() {} }
          };
        }
      },
      localStorage: {
        removeItem: function() { throw new Error("Reset must not delete stored wallet or inventory"); }
      },
      onlineSession: session,
      state: state,
      saveState: function(value) { savedState = value; },
      saveOnlineProgressCheckpoint: function() { checkpointSaves += 1; },
      syncUI: function() {},
      renderIslands: function() { renderedIslands += 1; },
      setStoreMessage: function() {}
    });

    vm.runInContext(resetMapProgressSource + resetHandlerSource, context);
    listeners["btn-confirm-ok"]();

    assert.equal(savedState, state);
    assert.equal(checkpointSaves, session ? 1 : 0);
    assert.equal(renderedIslands, 1);
    assert.equal(state.coins, 425);
    assert.equal(state.selectedSkin, "blue");
    assert.deepEqual(state.unlockedSkins, ["default", "blue"]);
    assert.deepEqual(JSON.parse(JSON.stringify(state.progress.unlockedIslands)), [0]);
    assert.deepEqual(JSON.parse(JSON.stringify(state.progress.islandLevels)), {});
    assert.deepEqual(JSON.parse(JSON.stringify(state.progress.bossDefeated)), []);
    assert.equal(state.progress.highestLevel, 20);
    assert.equal(state.progress.lives, 4);
    assert.equal(state.progress.bombs, 6);
    assert.equal(state.progress.dynamite, 3);
    assert.equal(state.progress.playerHealth, 17);
  });
});

test("the leaderboard retains lifetime level independently of resettable maps and scores", function() {
  assert.match(sql, /greatest\([\s\S]*'highestLevel'[\s\S]*'islandLevels'[\s\S]*max\(s\.island_id \* 10 \+ s\.level_num\)/);
  assert.match(sql, /create table if not exists public\.level_scores/);
  assert.match(sql, /create table if not exists public\.player_wallets/);
});
