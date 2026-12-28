-- Plays a run by itself and records it, then prints what it would post.

local Game = require("game")

local SEED, START_WAVE, STEPS = 560, 2, 1000

-- A recording is the seed, the starting wave, and for how many steps in turn the
-- button was up and down.
local function play()
  local game = Game.new(SEED, START_WAVE)
  local is_held, stretch, recorded = false, 0, { SEED, START_WAVE }
  for _ = 1, STEPS do
    if is_held ~= game.is_lit then
      table.insert(recorded, stretch)
      is_held, stretch = game.is_lit, 0
    end
    Game.step(game, is_held)
    stretch = stretch + 1
  end
  table.insert(recorded, stretch)
  local run = Game.result(game)
  run.recording = table.concat(recorded, " ")
  return run
end

function _init()
  print("played\t" .. neko.to_json(play()))
  neko.quit()
end
