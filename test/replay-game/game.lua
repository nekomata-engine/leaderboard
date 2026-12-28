-- A small game for the tests: hold the button while the light is on. It's
-- played in fixed steps of 1/60 s, and everything that happens follows from the
-- seed, the starting wave and the button.

local Game = {}

local STEPS_PER_WAVE = 300
local LAST_WAVE = 10

function Game.new(seed, start_wave)
  math.randomseed(seed)
  return { start_wave = start_wave, wave = start_wave, score = 0, steps = 0, is_lit = false, left = 0 }
end

function Game.step(game, is_held)
  game.steps = game.steps + 1
  if game.left == 0 then
    game.is_lit, game.left = not game.is_lit, math.random(5, 40)
  end
  game.left = game.left - 1
  if is_held then game.score = math.max(0, game.score + (game.is_lit and game.wave or -1)) end
  if game.steps % STEPS_PER_WAVE == 0 and game.wave < LAST_WAVE then game.wave = game.wave + 1 end
end

-- What the game posts, and what a replay has to give again.
function Game.result(game)
  return { score = game.score, start_wave = game.start_wave, wave = game.wave, seconds = game.steps / 60 }
end

return Game
