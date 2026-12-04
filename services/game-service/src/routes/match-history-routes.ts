import { Router } from "express";
import { redis } from "../config/redis.js";
import { hashSessionToken, readBearerToken } from "../services/session-service.js";
import { SHARED_DOCUMENT_LUA } from "../stores/shared-document-lua.js";

export const matchHistoryRouter = Router();

// Authorize and read in one Redis operation. History never enters the
// public room snapshots or WebSocket messages during a match.
const READ_HISTORY = SHARED_DOCUMENT_LUA + `
local raw = redis.call("GET", KEYS[1])
if not raw then return cjson.encode({outcome="NOT_FOUND"}) end
local room = cjson.decode(raw)
local playerId = redis.call("HGET", KEYS[2], ARGV[1])
local member = false
for _, player in ipairs(room.players or {}) do
  if player.id == playerId then member = true break end
end
if not playerId or not member then
  return cjson.encode({outcome="UNAUTHORIZED"})
end
local result = room.results
if room.phase ~= "RESULTS" or not result or result.matchId ~= ARGV[2] then
  return cjson.encode({outcome="NOT_RESULTS"})
end
local clock = redis.call("TIME")
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2])/1000)
if now >= result.expiresAt then return cjson.encode({outcome="NOT_FOUND"}) end
local privateRaw = redis.call("GET", KEYS[3])
if not privateRaw then return cjson.encode({outcome="NO_HISTORY"}) end
local private = cjson.decode(privateRaw)
local log = private.replayLog
if not log or log.matchId ~= ARGV[2] then
  return cjson.encode({outcome="NO_HISTORY"})
end
local events = {}
for _, encoded in ipairs(log.events or {}) do
  table.insert(events, cjson.decode(encoded))
end
-- The final result is authoritative room state, not a fabricated action.
-- Its snapshot is captured at read time and labelled separately in the UI.
return cjson.encode({outcome="OK", matchId=result.matchId,
  events=events, dropped=log.dropped or 0,
  incompleteStart=log.incompleteStart == true,
  finishedAt=result.finishedAt, winner=result.winner, reason=result.reason,
  finalSource=private.collaboration and
    gwRenderDocument(private.collaboration, "*", nil) or "",
  expiresAt=result.expiresAt})
`;

matchHistoryRouter.get("/:code/history", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const code = req.params.code.trim().toUpperCase();
  const matchId = req.query.matchId;
  const token = readBearerToken(req.get("Authorization"));
  if (!token) {
    res.status(401).json({ error: "A player session is required." });
    return;
  }
  if (!/^[0-9A-F]{6}$/.test(code) || typeof matchId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(matchId)) {
    res.status(400).json({ error: "Invalid room or match ID." });
    return;
  }
  try {
    const key = `ghost-writer:room:${code}`;
    const raw = await redis.eval(READ_HISTORY, {
      keys: [key, `${key}:sessions`, `${key}:server-challenge`],
      arguments: [hashSessionToken(token), matchId],
    });
    if (typeof raw !== "string") throw new Error("Invalid history reply");
    const data = JSON.parse(raw) as { outcome: string; events?: unknown[] };
    if (data.outcome === "OK") {
      res.json({ ...data, events: Array.isArray(data.events) ? data.events : [] });
      return;
    }
    const errors: Record<string, [number, string]> = {
      NOT_FOUND: [404, "The results period ended or the room expired."],
      UNAUTHORIZED: [401, "Your player session is no longer valid."],
      NOT_RESULTS: [409, "Replay is available only after this match ends."],
      NO_HISTORY: [404, "No replay exists for this match. Start a new match after installing the feature."],
    };
    const [status, error] = errors[data.outcome] ?? [503, "History is unavailable."];
    res.status(status).json({ error });
  } catch {
    res.status(503).json({ error: "Could not load match history." });
  }
});
