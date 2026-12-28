-- A replay script that takes more memory than it can have.

function _init()
  local all = ("x"):rep(3 * 2 ^ 30)
  print(("replayed\t%d\t1\t1\t1"):format(#all))
  neko.quit()
end
