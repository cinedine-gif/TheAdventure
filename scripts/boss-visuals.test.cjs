const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const bossConfigsSource = html.slice(
  html.indexOf("    const BOSS_EXPANSION_CONFIGS ="),
  html.indexOf("    const BOSS_CONFIGS =")
);
const drawBossSource = html.slice(
  html.indexOf("    Game.prototype.drawExpansionBoss = function()"),
  html.indexOf("    Game.prototype.drawBossTank = function()")
);

test("each expansion boss renders a distinct angular sprite", function() {
  const context = vm.createContext({ Game: function() {} });
  vm.runInContext(drawBossSource + bossConfigsSource, context);

  const configs = vm.runInContext("BOSS_EXPANSION_CONFIGS", context);
  assert.equal(configs.length, 9);

  for (const config of configs) {
    const calls = [];
    const canvasContext = new Proxy({}, {
      get: function(target, property) {
        return function() { calls.push(property); };
      },
      set: function(target, property, value) {
        target[property] = value;
        return true;
      }
    });
    const game = new context.Game();
    game.ctx = canvasContext;
    game.boss = { x: 100, y: 100, radius: 50 };
    game.bossConfig = config;

    game.drawExpansionBoss();

    assert.ok(calls.filter(function(name) { return name === "lineTo"; }).length >= 10, config.visual);
    assert.ok(calls.filter(function(name) { return name === "closePath"; }).length >= 3, config.visual);
    assert.equal(calls[calls.length - 1], "restore", config.visual);
  }
});
