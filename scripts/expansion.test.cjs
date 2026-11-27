const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const sql = fs.readFileSync(path.join(__dirname, "..", "supabase_setup.sql"), "utf8");
const serviceWorker = fs.readFileSync(path.join(__dirname, "..", "sw.js"), "utf8");
const islandsSource = html.slice(html.indexOf("    const ISLANDS ="), html.indexOf("    const SKINS ="));
const collisionHelpersSource = html.slice(
  html.indexOf("    Game.prototype.resolveCircleOverlap = function("),
  html.indexOf("    Game.prototype.updatePlayer = function(dt)")
);
const profilesSource = html.slice(html.indexOf("    const ENEMY_COLORS ="), html.indexOf("    const BOSS_ISLAND_1 ="));
const spawnEnemySource = html.slice(
  html.indexOf("    Game.prototype.spawnEnemy = function()"),
  html.indexOf("    Game.prototype.findEnemySpawnPosition = function(radius)")
);
const updateEnemiesSource = html.slice(
  html.indexOf("    Game.prototype.updateEnemies = function(dt)"),
  html.indexOf("    Game.prototype.updateChests = function()")
);
const getEnemyProfileSource = html.slice(
  html.indexOf("    Game.prototype.getEnemyProfile = function()"),
  html.indexOf("    Game.prototype.handleKeyDown = function(e)")
);
const expansionBossesSource = html.slice(
  html.indexOf("    const BOSS_EXPANSION_CONFIGS ="),
  html.indexOf("    const BOSS_CONFIGS =")
);
const bossUpdateSource = html.slice(
  html.indexOf("    Game.prototype.updateBossExpansion = function(dt, now)"),
  html.indexOf("    Game.prototype.updateBossZombie = function(dt, now)")
);
const enemyBulletSource = html.slice(
  html.indexOf("    Game.prototype.updateEnemyBullets = function(dt)"),
  html.indexOf("    Game.prototype.drawBoss = function()")
);

test("the campaign groups the new islands three at a time by world", function() {
  const islands = vm.runInNewContext(islandsSource + "ISLANDS;", {});
  assert.equal(islands.length, 15);
  assert.equal(islands.slice(6, 9).map(function(island) { return island.world; }).join(","), "winter,winter,winter");
  assert.equal(islands.slice(9, 12).map(function(island) { return island.world; }).join(","), "elemental,elemental,elemental");
  assert.equal(islands.slice(12).map(function(island) { return island.world; }).join(","), "mysteries,mysteries,mysteries");
  assert.equal(islands.slice(6).map(function(island) { return island.id; }).join(","), "6,7,8,9,10,11,12,13,14");
});

test("each new world has an illustrated map in the app shell", function() {
  const maps = ["world-winter-map.svg", "world-elemental-map.svg", "world-mysteries-map.svg"];
  for (const map of maps) {
    assert.ok(fs.existsSync(path.join(__dirname, "..", map)));
    assert.ok(html.includes("./" + map));
    assert.ok(serviceWorker.includes("./" + map));
    assert.ok(fs.readFileSync(path.join(__dirname, "..", map), "utf8").includes("<svg"));
  }
});

test("each new island has enemy variants and an expansion boss", function() {
  const profileContext = vm.createContext({
    GAMEPLAY: { enemyHealth: 10 }
  });
  vm.runInContext(profilesSource + "globalThis.testProfiles = ENEMY_PROFILES;", profileContext);
  const profiles = profileContext.testProfiles;
  for (let islandId = 6; islandId <= 14; islandId++) {
    assert.ok(profiles[islandId].variants.length >= 2);
  }

  const bossContext = vm.createContext({});
  vm.runInContext(expansionBossesSource + "globalThis.testBosses = BOSS_EXPANSION_CONFIGS;", bossContext);
  assert.equal(bossContext.testBosses.length, 9);
  assert.ok(bossContext.testBosses.every(function(boss) {
    return boss.type === "expansion" && boss.health > 0 && boss.hudName;
  }));
  assert.match(sql, /island_id integer not null check \(island_id between 0 and 14\)/);
  assert.match(sql, /p_island_id not between 0 and 14/);
  assert.match(sql, /level_entry\.level_key ~ '\^\(\[0-9\]\|1\[0-4\]\)\$'/);
});

test("snowmen spawn as ranged enemies that throw damaging snowballs", function() {
  const context = vm.createContext({
    GAMEPLAY: { enemyHealth: 10, maxEnemies: 8 },
    Math: Math,
    Date: Date,
    rand: function(minimum) { return minimum; },
    clamp: function(value, minimum, maximum) { return Math.max(minimum, Math.min(maximum, value)); },
    Game: function() {}
  });
  vm.runInContext(profilesSource + getEnemyProfileSource + spawnEnemySource, context);
  const game = new context.Game();
  game.currentIsland = 6;
  game.enemies = [];
  game.trees = [];
  game.chests = [];
  game.player = { x: 640, y: 360 };
  game.levelEnemyDamage = 2;
  game.enemyVariantIndex = 0;
  game.cemeterySpawnIndex = 0;
  game.findEnemySpawnPosition = function() { return { x: 200, y: 200 }; };

  game.spawnEnemy();

  assert.equal(game.enemies[0].type, "snowman");
  assert.equal(game.enemies[0].isShooter, true);
  assert.equal(game.enemies[0].projectileType, "snowball");

  const bulletContext = vm.createContext({
    Game: function() {},
    Math: Math,
    clamp: function(value, minimum, maximum) { return Math.max(minimum, Math.min(maximum, value)); }
  });
  vm.runInContext(collisionHelpersSource + enemyBulletSource, bulletContext);
  const bulletGame = new bulletContext.Game();
  bulletGame.enemyBullets = [{ x: 100, y: 100, dir: 0, speed: 0, radius: 8, damage: 1, projectileType: "snowball" }];
  bulletGame.trees = [];
  bulletGame.canvas = { width: 500, height: 300 };
  bulletGame.player = { x: 100, y: 100, radius: 14, health: 25, maxHealth: 25 };
  bulletGame.bossConfig = null;
  bulletGame.onHealthChange = function() {};
  bulletGame.addParticles = function() {};
  bulletGame.stop = function() {};
  bulletGame.onGameOver = function() {};

  bulletGame.updateEnemyBullets(0);

  assert.equal(bulletGame.player.health, 24);
  assert.equal(bulletGame.enemyBullets.length, 0);
});

test("regular level enemies can launch configured shots and execute charge attacks", function() {
  const context = vm.createContext({
    Game: function() {},
    GAMEPLAY: { enemyDamageCooldownMs: 1000 },
    Math: Math,
    Date: Date,
    clamp: function(value, minimum, maximum) { return Math.max(minimum, Math.min(maximum, value)); }
  });
  vm.runInContext(collisionHelpersSource + updateEnemiesSource, context);

  const shooterGame = new context.Game();
  shooterGame.player = { x: 500, y: 100, radius: 14, health: 25, maxHealth: 25 };
  shooterGame.enemies = [{
    x: 100, y: 100, radius: 12, speed: 0, health: 10, damage: 1,
    movementType: "chase", spawnedAt: Date.now() - 500, lastDamageAt: 0,
    isShooter: true, shotCooldownMs: 100, bulletSpeed: 200, bulletDamage: 1,
    bulletColor: "#b9edff", projectileType: "snowball"
  }];
  shooterGame.trees = [];
  shooterGame.enemyBullets = [];
  shooterGame.canvas = { width: 500, height: 300 };
  shooterGame.bossMode = false;
  shooterGame.bossConfig = null;
  shooterGame.resolveCircleOverlap = function() {};
  shooterGame.onHealthChange = function() {};
  shooterGame.onDamage = function() {};
  shooterGame.addParticles = function() {};
  shooterGame.stop = function() {};
  shooterGame.onGameOver = function() {};

  shooterGame.updateEnemies(0);

  assert.equal(shooterGame.enemyBullets.length, 1);
  assert.equal(shooterGame.enemyBullets[0].projectileType, "snowball");

  const chargerGame = new context.Game();
  chargerGame.player = { x: 300, y: 100, radius: 14, health: 25, maxHealth: 25 };
  chargerGame.enemies = [{
    x: 100, y: 100, radius: 12, speed: 10, health: 10, damage: 1,
    movementType: "charge", chargeSpeed: 200, chargeDurationMs: 1000,
    chargeCooldownMs: 1, nextChargeAt: 0, spawnedAt: Date.now() - 5000,
    lastDamageAt: 0
  }];
  chargerGame.trees = [];
  chargerGame.enemyBullets = [];
  chargerGame.canvas = { width: 500, height: 300 };
  chargerGame.bossMode = false;
  chargerGame.bossConfig = null;
  chargerGame.resolveCircleOverlap = function() {};
  chargerGame.onHealthChange = function() {};
  chargerGame.onDamage = function() {};
  chargerGame.addParticles = function() {};
  chargerGame.stop = function() {};
  chargerGame.onGameOver = function() {};

  chargerGame.updateEnemies(0.1);

  assert.ok(chargerGame.enemies[0].x > 110);
});

test("expansion bosses fire configured fan attacks and summon island enemies", function() {
  const context = vm.createContext({
    Game: function() {},
    Math: Math,
    clamp: function(value, minimum, maximum) { return Math.max(minimum, Math.min(maximum, value)); }
  });
  vm.runInContext(bossUpdateSource, context);
  const game = new context.Game();
  game.boss = {
    x: 100, y: 100, radius: 50, speed: 20, patrolDir: 1,
    lastShotAt: 0, lastSpawnAt: 0, lastChargeAt: 1000, lastContactAt: 1000
  };
  game.bossConfig = {
    behavior: "chase", attackPattern: "fan", shotCooldownMs: 100,
    projectileSpeed: 200, projectileDamage: 1, projectileColor: "#b9edff",
    projectileType: "snowball", spawnIntervalMs: 100, contactDamage: 1
  };
  game.player = { x: 500, y: 100, radius: 14, health: 25, maxHealth: 25 };
  game.canvas = { width: 600, height: 300 };
  game.enemyBullets = [];
  game.enemies = [];
  game.spawnEnemy = function() { this.enemies.push({ type: "snowman" }); };
  game.onHealthChange = function() {};
  game.onDamage = function() {};
  game.addParticles = function() {};
  game.stop = function() {};
  game.onGameOver = function() {};

  game.updateBossExpansion(0, 101);

  assert.equal(game.enemyBullets.length, 3);
  assert.ok(game.enemyBullets.every(function(bullet) {
    return bullet.projectileType === "snowball" && bullet.damage === 1;
  }));
  assert.equal(game.enemies.length, 1);
});
