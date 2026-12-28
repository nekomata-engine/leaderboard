-- Goes through what a game does with the `leaderboard` library, for
-- library.test.js, which reads what it prints. It draws nothing.

Leaderboard = require("leaderboard")
local settings = require("settings")
Leaderboard.setup(settings)

local STEP_SECONDS = 10

function _config()
  -- Nothing gives the window the focus
  return { name = "Library test", network = true, pause_on_focus_lost = false }
end

function _init()
  State = { board = Leaderboard.new(), step = 1, seconds = 0 }
end

local function own_entry(board)
  local own = board.list and board.list.own
  return own and board.list.entries[own.rank]
end

-- Each step starts something, and is over once `done` returns true.
local STEPS = {
  {
    name = "post a score",
    start = function(board)
      Leaderboard.sign(board, "NEK")
      Leaderboard.post(board, { score = 1200, seconds = 95.5, recording = settings.recording })
    end,
    done = function(board)
      local entry = own_entry(board)
      return not board.unsent and board.posted and board.posted.rank == 1 and board.posted.score == 1200
        and entry and entry.letters == "NEK" and entry.score == 1200
    end,
  },
  {
    name = "sign with refused letters",
    start = function(board) Leaderboard.sign(board, "KKK") end,
    done = Leaderboard.needs_letters,
  },
  {
    name = "change the letters",
    start = function(board) Leaderboard.sign(board, "OMA") end,
    done = function(board)
      local entry = own_entry(board)
      return not board.player.waiting and entry and entry.letters == "OMA"
    end,
  },
  {
    name = "remove the entry",
    start = Leaderboard.leave,
    done = function(board) return not board.player.waiting and #board.list.entries == 0 end,
  },
}

local function finish(result)
  print(result)
  neko.quit()
end

function _update(dt)
  local step = STEPS[State.step]
  if not step then return end
  if State.seconds == 0 then step.start(State.board) end
  State.seconds = State.seconds + dt
  Leaderboard.update(State.board, dt, true)
  if step.done(State.board) then
    State.step, State.seconds = State.step + 1, 0
    if not STEPS[State.step] then finish("all steps passed") end
  elseif State.seconds > STEP_SECONDS then
    State.step = #STEPS + 1
    finish("failed: " .. step.name)
  end
end
