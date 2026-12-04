import express from "express";
import { matchHistoryRouter } from "./routes/match-history-routes.js";
import { redis } from "./config/redis.js";
import { roomRouter } from "./routes/room-routes.js";
import { runRouter } from "./routes/run-routes.js";
import { submitRouter } from "./routes/submit-routes.js";
import { replayRouter } from "./routes/replay-routes.js";
import { sabotageRouter } from "./routes/sabotage-routes.js";
import { clockRouter } from "./routes/clock-routes.js";
import { meetingRouter } from "./routes/meeting-routes.js";
import { presenceRouter } from "./routes/presence-routes.js";
import { hackerRouter } from "./routes/hacker-routes.js";
import { sharedDocumentRouter } from "./routes/shared-document-routes.js";
import { judgeQueueRouter } from "./services/judge-slot.js";
import {
  judgeAvailabilityRouter,
  startJudgeMonitor,
} from "./services/judge-availability.js";
import { startPresenceSweeper } from "./stores/presence-store.js";
import { attachSharedRealtime } from "./real-time.js";
import { aiReviewRouter } from "./routes/ai-review-routes.js";
const app = express();
const PORT = 3001;

app.use(express.json({ limit: "512kb" }));

app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "game-service",
  });
});
app.use("/rooms", aiReviewRouter);
app.use("/rooms", matchHistoryRouter);
app.use("/rooms", judgeAvailabilityRouter);
app.use("/rooms", judgeQueueRouter);

app.use("/rooms", presenceRouter);
app.use("/rooms", meetingRouter);
app.use("/rooms", hackerRouter);
app.use("/rooms", sharedDocumentRouter);

app.use("/rooms", roomRouter);
app.use("/rooms", runRouter);
app.use("/rooms", submitRouter);
app.use("/rooms", replayRouter);
app.use("/rooms", sabotageRouter);
app.use("/rooms", clockRouter);

async function startServer() {
  await redis.connect();
  console.log("Connected to Redis");

  const stopJudgeMonitor = await startJudgeMonitor();

  const server = app.listen(PORT, () => {
    console.log(`Game Service running at http://localhost:${PORT}`);
  });

  attachSharedRealtime(server);

  const stopPresenceSweeper = startPresenceSweeper();

  server.on("close", () => {
    stopPresenceSweeper();
    stopJudgeMonitor();
  });
}

startServer().catch((error) => {
  console.error("Failed to start Game Service:", error);
  process.exit(1);
});