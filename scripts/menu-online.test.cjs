const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const sql = fs.readFileSync(path.join(__dirname, "..", "supabase_setup.sql"), "utf8");
const progressNormalizerSource = html.slice(
  html.indexOf("    function createDefaultProgress()"),
  html.indexOf("    function loadState()")
);
const presenceSource = html.slice(html.indexOf("    var onlinePresenceChannel = null;"), html.indexOf("    function setupOnlineFeatures()"));
const exitSource = html.slice(html.indexOf("    function exitToMainMenu()"), html.indexOf('    document.getElementById("btn-back-menu").addEventListener'));
const leaderboardSource = html.slice(html.indexOf("    function loadLeaderboard()"), html.indexOf("    function createOperationId()"));
const gameOverSource = html.slice(html.indexOf("      onGameOver: function()"), html.indexOf("      onLevelComplete: function("));

function createPresenceHarness() {
  const handlers = {};
  const storage = new Map();
  const countElement = { textContent: "" };
  const channel = {
    state: {},
    on: function(type, options, callback) {
      handlers[options.event] = callback;
      return this;
    },
    subscribe: function(callback) {
      this.statusHandler = callback;
      return this;
    },
    track: function(payload) {
      this.tracked = payload;
      return Promise.resolve("ok");
    },
    presenceState: function() { return this.state; }
  };
  const context = vm.createContext({
    supabaseClient: {
      channel: function(topic, options) {
        assert.equal(topic, "the-adventure-online");
        assert.equal(options.config.presence.key, "local-player");
        return channel;
      }
    },
    document: { getElementById: function() { return countElement; } },
    localStorage: {
      getItem: function(key) { return storage.get(key) || null; },
      setItem: function(key, value) { storage.set(key, value); }
    },
    createOperationId: function() { return "local-player"; }
  });
  vm.runInContext(presenceSource, context);
  return { context: context, channel: channel, handlers: handlers, countElement: countElement, storage: storage };
}

test("menu exit and online player presence work", async function() {
  assert.match(sql, /create table if not exists public\.player_progress/);
  assert.match(sql, /Users can read their progress[\s\S]*?auth\.uid\(\)\) = user_id/);
  assert.match(sql, /create table if not exists public\.player_inventory/);
  assert.match(sql, /Users can read their inventory[\s\S]*?auth\.uid\(\)\) = user_id/);
  assert.match(sql, /from public\.player_progress pp[\s\S]*jsonb_each\(coalesce\(pp\.progress -> 'progress' -> 'islandLevels'/);
  assert.match(sql, /coalesce\(max\(s\.island_id \* 10 \+ s\.level_num\), 0\)/);
  assert.match(html, /function saveOnlineProgressCheckpoint\(\)/);
  assert.match(html, /from\("player_progress"\)\.upsert/);
  assert.match(html, /from\("player_inventory"\)\.upsert/);
  const activeLevelSource = html.slice(html.indexOf("    function startGameLevel("), html.indexOf("    function startBossFight("));
  const completedLevelSource = html.slice(html.indexOf("      onLevelComplete: function(gameStats)"), html.indexOf("    setupTouchControls(game);"));
  const defeatedBossSource = html.slice(html.indexOf("      game.onBossDefeated = function()"), html.indexOf("      game.levelTreeCount = 0;"));
  assert.doesNotMatch(activeLevelSource, /saveOnlineProgressCheckpoint\(\)/);
  assert.equal((completedLevelSource.match(/saveOnlineProgressCheckpoint\(\);/g) || []).length, 3);
  assert.match(defeatedBossSource, /saveOnlineProgressCheckpoint\(\)/);
  assert.match(html, /id="account-password-toggle"[^>]*aria-label="Mostrar contraseña"/);
  assert.match(html, /id="account-password-confirm-wrap" class="hidden"/);
  assert.match(html, /\.online-form \.hidden \{ display: none; \}/);
  assert.match(html, /id="account-password-confirm-toggle"/);
  assert.match(html, /function setupPasswordVisibility\(buttonId, inputId\)/);
  assert.match(html, /setupPasswordVisibility\("account-password-toggle", "account-password"\)/);
  assert.match(html, /setupPasswordVisibility\("account-password-confirm-toggle", "account-password-confirm"\)/);
  assert.match(html, /if \(password !== passwordConfirmation\) \{\s*setAccountStatus\("Las contraseñas no coinciden\.", "error"\)/);
  assert.match(html, /auth\.resetPasswordForEmail\(email, \{[\s\S]*?redirectTo: window\.location\.origin \+ window\.location\.pathname/);
  assert.match(html, /event === "PASSWORD_RECOVERY"/);
  assert.match(html, /auth\.updateUser\(\{ password: password \}\)/);
  assert.match(html, /title="Reiniciar progreso"/);
  assert.match(html, /id="btn-reset"[^>]*>Reiniciar progreso<\/button>/);
  assert.doesNotMatch(html, /Reiniciar progreso local/);
  assert.match(html, /@media \(max-width: 760px\) \{[\s\S]*?\.menu-tools \{[\s\S]*?align-items: flex-end;[\s\S]*?width: auto;/);
  assert.match(html, /\.menu-tools button \{[\s\S]*?height: 40px;/);
  assert.match(html, /#btn-account \{[\s\S]*?text-overflow: ellipsis;/);
  assert.match(html, /\.menu-tools #btn-account \{[\s\S]*?background: #f5d24f;[\s\S]*?color: #2d2410;/);
  const menuSection = html.slice(html.indexOf('id="screen-menu"'), html.indexOf('id="screen-account"'));
  const progressSection = html.slice(html.indexOf('id="screen-islands"'), html.indexOf('id="screen-game"'));
  assert.doesNotMatch(menuSection, /id="btn-reset"/);
  assert.match(progressSection, /id="btn-reset"/);
  assert.match(progressSection, /class="islands-actions"[\s\S]*id="btn-islands-back"[\s\S]*id="btn-reset"/);
  assert.match(progressSection, /<h3>Mundo Aventura<\/h3>[\s\S]*<h3 id="terror-world-title">Mundo Terror<\/h3>/);
  assert.match(progressSection, /id="terror-islands-grid" class="islands-grid horror-islands-grid"/);
  assert.doesNotMatch(progressSection, /preview-island-card/);
  assert.match(html, /\{ id: 3, name: "Bosque Maldito", levels: 10, world: "terror", enemyDamage: 1/);
  assert.match(html, /\{ id: 4, name: "Cementerio de la Niebla", levels: 10, world: "terror", enemyDamage: 1/);
  assert.match(html, /\{ id: 5, name: "Faro de los Condenados", levels: 10, world: "terror", enemyDamage: 1/);
  assert.doesNotMatch(progressSection, /Mapa de campaña|Nueva campaña|3 islas · 30 niveles · 3 jefes|3 islas · En preparación|En preparación/);
  assert.match(progressSection, /src="\.\/world-terror-map\.svg"/);
  assert.match(html, /\.islands-actions \{[\s\S]*?justify-content: space-between;/);
  assert.doesNotMatch(progressSection, /id="btn-reset"[^>]*>[\s\S]*?<img/);
  assert.match(html, /getElementById\("btn-reset"\)\.addEventListener\("click", function\(\) \{\s*document\.getElementById\("confirm-modal"\)\.classList\.remove\("hidden"\)/);
  assert.match(html, /getElementById\("btn-confirm-cancel"\)\.addEventListener/);
  assert.match(html, /getElementById\("btn-confirm-ok"\)\.addEventListener/);
  assert.match(html, /id="btn-level-menu"[^>]*>Menú principal<\/button>/);
  assert.match(html, /getElementById\("btn-level-menu"\)\.addEventListener\("click", exitToMainMenu\)/);
  assert.match(html, /function showGameOver\(title, message, actionLabel, callback\)/);
  assert.match(html, /btn\.textContent = actionLabel;[\s\S]*?btn\._nextCallback = callback;[\s\S]*?level-overlay"\)\.classList\.remove\("hidden"\)/);
  assert.match(gameOverSource, /showGameOver\([\s\S]*?"Volver a empezar"/);
  assert.match(gameOverSource, /showGameOver\([\s\S]*?"Ir a la tienda"[\s\S]*?btn-store/);

  const classes = [];
  const elements = {
    "level-ready": { classList: { add: function(name) { classes.push(["level-ready", name]); } } },
    "boss-hud": { classList: { add: function(name) { classes.push(["boss-hud", name]); } } }
  };
  const state = { progress: { level: 3 } };
  let stopped = false;
  let shownScreen = "";
  let savedState = null;
  let synced = false;
  const context = vm.createContext({
    game: { stop: function() { stopped = true; } },
    hideLevelComplete: function() {},
    document: { getElementById: function(id) { return elements[id]; } },
    showScreen: function(id) { shownScreen = id; },
    setGameMessage: function() {},
    saveState: function(value) { savedState = value; },
    syncUI: function() { synced = true; },
    state: state
  });
  vm.runInContext(exitSource, context);

  context.exitToMainMenu();

  assert.equal(stopped, true);
  assert.equal(shownScreen, "screen-menu");
  assert.equal(savedState, state);
  assert.equal(synced, true);
  assert.deepEqual(classes, [["level-ready", "hidden"], ["boss-hud", "hidden"]]);

  const harness = createPresenceHarness();
  harness.context.setupOnlinePresence();
  harness.channel.statusHandler("SUBSCRIBED");
  await Promise.resolve();

  harness.channel.state = {
    "player-one": [{ online: true }, { online: true }],
    "player-two": [{ online: true }]
  };
  harness.handlers.sync();

  assert.equal(harness.channel.tracked.online, true);
  assert.equal(harness.countElement.textContent, "Jugadores online: 2");
  assert.equal(harness.storage.get("the_adventure_presence_id"), "local-player");

  const rows = [];
  const body = { innerHTML: "", appendChild: function(row) { rows.push(row); } };
  const leaderboardOrders = [];
  let leaderboardColumns = "";
  const leaderboardQuery = {
    select: function(columns) { leaderboardColumns = columns; return this; },
    order: function(column, options) {
      leaderboardOrders.push([column, options.ascending]);
      return this;
    },
    limit: function() {
      return Promise.resolve({ data: [
        { username: "Capitan2", total_score: 90, max_level: 8, coins: 45 },
        { username: "Capitan3", total_score: 80, max_level: 8, coins: 30 },
        { username: "Capitan1", total_score: 100, max_level: 7, coins: 100 },
        { username: "Capitan4", total_score: 70, max_level: 5, coins: 5 }
      ], error: null });
    }
  };
  const leaderboardContext = vm.createContext({
    document: {
      getElementById: function(id) { return id === "leaderboard-body" ? body : { textContent: "" }; },
      createElement: function(tagName) {
        return {
          tagName: tagName,
          textContent: "",
          className: "",
          attributes: {},
          children: [],
          setAttribute: function(name, value) { this.attributes[name] = value; },
          appendChild: function(child) { this.children.push(child); }
        };
      }
    },
    supabaseClient: { from: function() { return leaderboardQuery; } },
    flushOnlineScores: function() { return Promise.resolve(); }
  });
  vm.runInContext(leaderboardSource, leaderboardContext);
  leaderboardContext.loadLeaderboard();
  await new Promise(function(resolve) { setTimeout(resolve, 0); });

  assert.equal(leaderboardColumns, "username,total_score,max_level,best_level_score,coins");
  assert.match(html, /aria-label="Puesto"><span class="leaderboard-desktop-label">Puesto<\/span>[\s\S]*?<th scope="col">Jugador<\/th><th scope="col">Nivel<\/th>/);
  assert.match(html, /aria-label="Monedas">🪙<\/th>/);
  assert.doesNotMatch(html, /leaderboard-mobile-label|aria-hidden="true">#<\/span>/);
  assert.deepEqual(leaderboardOrders, [["max_level", false], ["total_score", false], ["best_level_score", false]]);
  assert.deepEqual(rows.map(function(row) { return String(row.children[2].textContent); }), ["8", "8", "7", "5"]);
  assert.deepEqual(rows.map(function(row) { return String(row.children[1].children[0].textContent); }), [
    "Capitan2", "Capitan3", "Capitan1", "Capitan4"
  ]);
  assert.deepEqual(rows.map(function(row) { return String(row.children[4].textContent); }), ["45", "30", "100", "5"]);
  assert.deepEqual(rows.slice(0, 3).map(function(row) { return row.children[0].children[0].className; }), [
    "leaderboard-medal leaderboard-medal-gold",
    "leaderboard-medal leaderboard-medal-silver",
    "leaderboard-medal leaderboard-medal-bronze"
  ]);
  assert.deepEqual(rows.slice(0, 3).map(function(row) { return String(row.children[0].children[0].textContent); }), ["1", "2", "3"]);
  assert.match(html, /\.leaderboard-medal \{[\s\S]*?width: 3\.4rem;[\s\S]*?data:image\/svg\+xml/);
  assert.match(html, /\.leaderboard-table \{ table-layout: fixed; font-size: 0\.72rem; \}/);
  assert.match(html, /\.leaderboard-table th:nth-child\(5\), \.leaderboard-table td:nth-child\(5\) \{ width: 22%; \}/);
  assert.deepEqual(rows.slice(0, 3).map(function(row) { return row.children[0].children[0].attributes["aria-label"]; }), [
    "Medalla de oro, puesto 1", "Medalla de plata, puesto 2", "Medalla de bronce, puesto 3"
  ]);
  assert.equal(rows[0].className, "leaderboard-first-place");
  assert.equal(rows[1].className, "");
  assert.equal(String(rows[3].children[0].children[0].textContent), "4");
});

test("progress normalization preserves completed island levels without a forced replay", function() {
  const context = vm.createContext({
    GAMEPLAY: { startingLives: 3 },
    PLAYER_START: { maxHealth: 25 },
    clamp: function(value, minimum, maximum) { return Math.max(minimum, Math.min(maximum, value)); },
    toInt: function(value, fallback) {
      const parsed = Number.parseInt(value, 10);
      return Number.isFinite(parsed) ? parsed : fallback;
    }
  });
  vm.runInContext(progressNormalizerSource, context);
  const legacyProgress = {
    unlockedIslands: [0, 1, 2, 3, 4, 5],
    islandLevels: { "0": 10, "2": 10, "3": 10, "4": 8, "5": 4 },
    bossDefeated: [0, 1, 2, 3, 4, 5],
    lives: 2, bombs: 4, dynamite: 5, playerHealth: 13
  };

  const normalized = context.normalizeProgress(legacyProgress);
  assert.deepEqual(JSON.parse(JSON.stringify(normalized.unlockedIslands)), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(JSON.parse(JSON.stringify(normalized.islandLevels)), legacyProgress.islandLevels);
  assert.deepEqual(JSON.parse(JSON.stringify(normalized.bossDefeated)), [0, 1, 2, 3, 4, 5]);
  assert.equal(normalized.lives, 2);
  assert.equal(normalized.bombs, 4);
  assert.equal(normalized.dynamite, 5);
  assert.equal(normalized.playerHealth, 13);
  assert.equal(normalized.islandReplayVersion, undefined);
  assert.doesNotMatch(html, /islandReplayVersion/);
  assert.doesNotMatch(sql, /One-time content reset|islandReplayVersion|least\(coalesce\(max\(case when s\.island_id between 0 and 2[\s\S]*?30\)/);
  assert.match(sql, /coalesce\(max\(s\.island_id \* 10 \+ s\.level_num\), 0\)/);
});