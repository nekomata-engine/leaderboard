-- A replay script that looks for what it mustn't find. Its recording is a list
-- of files to look for. It prints the result only when it finds nothing.

local function is_there(path)
  local file = io.open(path, "rb")
  if file then file:close() end
  return file ~= nil
end

function _init()
  assert(not os.getenv("ADMIN_KEY"), "the key")
  local file = assert(io.open(os.getenv("REPLAY_RECORDING"), "rb"))
  for path in file:lines() do assert(not is_there(path), path) end
  file:close()
  for id in io.popen("ls /proc"):lines() do
    local environ = id:match("^%d+$") and io.open("/proc/" .. id .. "/environ", "rb")
    assert(not (environ and environ:read("a"):find("ADMIN_KEY")), "the key of another process")
  end
  for line in io.lines("/proc/net/dev") do
    local name = line:match("^%s*(%w+):")
    assert(not name or name == "lo", "a network")
  end
  for _, path in ipairs({ "main.lua", os.getenv("REPLAY_RECORDING"), "/usr/bin/written" }) do
    assert(not io.open(path, "a"), "a file to write: " .. path)
  end
  print("replayed\t10\t1\t3\t60")
  neko.quit()
end
