import jwt from "jsonwebtoken";
import { Socket } from "socket.io";

export type UserType = "customer" | "agent" | "admin";

export interface AuthenticatedSocket extends Socket {
  data: {
    userId: string;
    userType: UserType;
    token: string;
  };
}

interface AccessTokenPayload extends jwt.JwtPayload {
  user_id?: unknown;
  user_type?: unknown;
  token_type?: unknown;
}

const USER_TYPES: readonly string[] = ["customer", "agent", "admin"];

export const authMiddleware = (socket: Socket, next: (err?: Error) => void) => {
  const raw = socket.handshake.auth?.token ?? socket.handshake.headers.authorization;
  const secret = process.env.JWT_SECRET;

  if (typeof raw !== "string" || !raw) {
    return next(new Error("Authentication error: No token provided"));
  }
  if (!secret) {
    return next(new Error("Authentication error: Server misconfigured"));
  }

  const token = raw.replace(/^Bearer /, "");

  try {
    const decoded = jwt.verify(token, secret, {
      algorithms: ["HS256"],
    }) as AccessTokenPayload | string;

    if (
      typeof decoded === "string" ||
      decoded.token_type !== "access" ||
      (typeof decoded.user_id !== "string" && typeof decoded.user_id !== "number") ||
      typeof decoded.user_type !== "string" ||
      !USER_TYPES.includes(decoded.user_type)
    ) {
      return next(new Error("Authentication error: Invalid token"));
    }

    socket.data.userId = String(decoded.user_id);
    socket.data.userType = decoded.user_type as UserType;
    socket.data.token = token;

    next();
  } catch {
    next(new Error("Authentication error: Invalid token"));
  }
};
