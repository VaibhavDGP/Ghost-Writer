export const SHARED_DOCUMENT_LUA = `
local function gwRenderDocument(doc, selected, selectedBody)
  local pieces = {}

  for index, name in ipairs(doc.names) do
    local fn = doc.functions[name]
    table.insert(pieces, doc.parts[index])

    if selected == "*" then
      table.insert(pieces, fn.body)
    elseif name == selected then
      table.insert(pieces, selectedBody)
    else
      table.insert(pieces, fn.official)
    end
  end

  table.insert(pieces, doc.parts[#doc.names + 1])
  return table.concat(pieces)
end


-- Stored only inside the private challenge. Every retained event contains
-- a full visible-source snapshot, so removing older events is safe.
local function gwRecordReplay(room, private, kind, actorId, detail, now)
  local doc = private.collaboration
  if not doc or not room.challenge then return end
  local log = private.replayLog
  if not log or log.matchId ~= room.challenge.matchId then
    log = {matchId=room.challenge.matchId, nextId=0, events={}, bytes=0,
      dropped=0, incompleteStart=true}
    private.replayLog = log
  end
  local actorName = cjson.null
  for _, player in ipairs(room.players or {}) do
    if player.id == actorId then actorName = player.displayName break end
  end
  log.nextId = log.nextId + 1
  local event = {
    id=log.nextId, at=now, kind=kind,
    actorId=actorId or cjson.null, actorName=actorName,
    detail=detail or {}, revision=doc.revision,
    codeVersion=room.challenge.codeVersion,
    source=gwRenderDocument(doc, "*", nil)
  }
  local encoded = cjson.encode(event)
  table.insert(log.events, encoded)
  log.bytes = log.bytes + #encoded
  while #log.events > 200 or log.bytes > 2097152 do
    local removed = table.remove(log.events, 1)
    log.bytes = log.bytes - #removed
    log.dropped = log.dropped + 1
  end
end

local function gwReleaseFunction(doc, fn)
  local lock = fn.lock
  if not lock then return end

  if lock.hacker then
    fn.body = lock.baseline
    fn.revision = fn.revision + 1
  end

  fn.lock = nil
  doc.revision = doc.revision + 1
end

local function gwCleanDocument(room, private, now)
  local doc = private.collaboration
  if not doc then return false end

  local active = {}
  for _, player in ipairs(room.players or {}) do
    if not player.eliminated then
      active[player.id] = true
    end
  end

  local changed = false

  for _, name in ipairs(doc.names) do
    local fn = doc.functions[name]
    local lock = fn.lock

    if lock then
      if room.phase ~= "IN_PROGRESS" or not active[lock.owner] then
        local releasedOwner = lock.owner
        gwReleaseFunction(doc, fn)
        gwRecordReplay(room, private, "FUNCTION_AUTO_RELEASED", releasedOwner,
          {functionName=name}, now)
        changed = true
      elseif lock.checking and now >= lock.checking.expiresAt then
        lock.checking = nil
        doc.revision = doc.revision + 1
        changed = true
      end
    end
  end

  return changed
end

local function gwAcceptRepair(private, playerId, source, version, now)
  local doc = private.collaboration
  if not doc then return false end

  for _, name in ipairs(doc.names) do
    local fn = doc.functions[name]
    local lock = fn.lock
    local check = lock and lock.checking

    if lock and lock.owner == playerId and check then
      if lock.hacker or
         check.source ~= source or
         check.baseVersion ~= version or
         check.revision ~= fn.revision or
         now >= check.expiresAt or
         gwRenderDocument(doc, name, fn.body) ~= source then
        return false
      end

      fn.official = fn.body
      fn.accepted = true
      fn.lock = nil
      doc.revision = doc.revision + 1
      return true
    end
  end

  return false
end
`;