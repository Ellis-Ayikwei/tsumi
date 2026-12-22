import axios from "axios";
import { Server } from "socket.io";
import { redisClient } from "../server";
import { AuthenticatedSocket } from "../middleware/auth";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MESSAGE_LENGTH = 2000;

type Ack = (result: { ok: true } | { ok: false; error: { code: string; message: string } }) => void;

// Known limit: a runner taken off an errand stays in its room until they disconnect.
export const socketHandler = (io: Server, socket: AuthenticatedSocket) => {
  const { userId, userType, token } = socket.data;
  const apiUrl = process.env.API_URL || "http://localhost:8000";

  const roomOf = (errandId: string) => `errand:${errandId}`;
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

  socket.join(`user:${userId}`);
  if (userType === "agent") {
    socket.join("agents");
  }

  socket.on("errand:join", async (errandId: unknown, ack?: unknown) => {
    const reply = (error?: { code: string; message: string }) => {
      if (typeof ack === "function") {
        (ack as Ack)(error ? { ok: false, error } : { ok: true });
      } else if (error) {
        socket.emit("errand:error", error);
      }
    };

    if (typeof errandId !== "string" || !UUID_RE.test(errandId)) {
      return reply({ code: "invalid_errand_id", message: "errandId must be a UUID." });
    }

    try {
      const res = await axios.get(`${apiUrl}/tsumi/api/v1/errands/${errandId}/`, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 5000,
      });
      // Agents can read any OPEN errand, so a 200 alone does not prove participation.
      const errand = res.data as { customer?: { id?: unknown } | null; agent?: { id?: unknown } | null };
      const isParticipant =
        userType === "admin" ||
        String(errand?.customer?.id) === userId ||
        (errand?.agent != null && String(errand.agent.id) === userId);
      if (!isParticipant) {
        return reply({ code: "forbidden", message: "You are not part of this errand." });
      }
      await socket.join(roomOf(errandId));
      reply();
    } catch {
      reply({ code: "join_failed", message: "Could not join this errand." });
    }
  });

  socket.on("errand:leave", (errandId: unknown) => {
    if (typeof errandId === "string") {
      socket.leave(roomOf(errandId));
    }
  });

  socket.on("location:update", async (data: unknown) => {
    try {
      if (userType !== "agent" || !isObject(data) || typeof data.errand_id !== "string") return;
      const { latitude, longitude, errand_id } = data;
      if (
        !socket.rooms.has(roomOf(errand_id)) ||
        typeof latitude !== "number" ||
        typeof longitude !== "number" ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        Math.abs(latitude) > 90 ||
        Math.abs(longitude) > 180
      ) {
        return;
      }

      // Broadcast first: with Redis down, node-redis queues commands and the await would never settle.
      io.to(roomOf(errand_id)).emit("location:updated", { agent_id: userId, latitude, longitude });

      try {
        await redisClient.setEx(
          `location:${userId}`,
          300,
          JSON.stringify({ latitude, longitude, errand_id, updated_at: new Date().toISOString() })
        );
      } catch (err) {
        console.error(`Location cache write failed for ${userId}`, (err as Error).message);
      }
    } catch (err) {
      console.error(`location:update failed for ${userId}`, (err as Error).message);
    }
  });

  socket.on("chat:message", (data: unknown) => {
    if (!isObject(data) || typeof data.errand_id !== "string" || typeof data.message !== "string") return;
    const message = data.message.trim();
    if (!message || message.length > MAX_MESSAGE_LENGTH || !socket.rooms.has(roomOf(data.errand_id))) return;

    io.to(roomOf(data.errand_id)).emit("chat:message", {
      sender_id: userId,
      message,
      timestamp: new Date().toISOString(),
    });
  });

  socket.on("disconnect", () => {
    console.log(`User disconnected: ${userId}`);
  });
};
