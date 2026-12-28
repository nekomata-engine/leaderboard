-- The replay script: plays a recorded run again and prints how it ended.

local Game = require("game")

local STEPS_PER_UPDATE = 10000 -- one _update may take 10 seconds at most

function _init()
  local file = assert(io.open(os.getenv("REPLAY_RECORDING"), "rb"))
  local text = file:read("a")
  file:close()
  local seed, start_wave, rest = text:match("^(%d+) (%d+)([%d ]*)$")
  assert(seed, "this isn't a recording")
  local stretches = {}
  for steps in rest:gmatch("%d+") do table.insert(stretches, math.tointeger(tonumber(steps))) end
  State = { game = Game.new(tonumber(seed), tonumber(start_wave)), stretches = stretches, at = 1 }
end

function _update()
  local game, stretches = State.game, State.stretches
  for _ = 1, STEPS_PER_UPDATE do
    while stretches[State.at] == 0 do State.at = State.at + 1 end
    if not stretches[State.at] then
      local run = Game.result(game)
      print(("replayed\t%d\t%d\t%d\t%.17g"):format(run.score, run.start_wave, run.wave, run.seconds))
      neko.quit()
      return
    end
    stretches[State.at] = stretches[State.at] - 1
    Game.step(game, State.at % 2 == 0)
  end
end
