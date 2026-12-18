// server/src/index.ts
import express, { Request, Response } from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import cors from "cors";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import { connectDB, prisma } from "./database";
import authRoutes from "./routes/auth";
import projectRoutes from "./routes/projects";
import aiRoutes from "./routes/ai";
import { errorHandler } from "./middleware/errorHandler";

dotenv.config();

if (process.env.NODE_ENV === "production") {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET === "devspace_secret")
    throw new Error("JWT_SECRET must be set to a strong production secret");
  if (!process.env.DATABASE_URL)
    throw new Error("DATABASE_URL must be configured in production");
  if (!process.env.CORS_ORIGIN)
    throw new Error("CORS_ORIGIN must be configured in production");
}

const app = express();
const httpServer = createServer(app);

const allowedOrigins = (process.env.CORS_ORIGIN || "http://localhost:1420,http://localhost:5173").split(",").map((origin) => origin.trim()).filter(Boolean);

const io = new Server(httpServer, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true,
  },
});

io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (typeof token !== "string") return next(new Error("Authentication required"));
  try {
    socket.data.user = jwt.verify(token, process.env.JWT_SECRET || "devspace_secret") as {
      id: string;
      email: string;
      name: string;
    };
    next();
  } catch {
    next(new Error("Invalid or expired token"));
  }
});

app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});
const authAttempts = new Map<string, { count: number; resetAt: number }>();
app.use("/api/auth", (req, res, next) => {
  const ip = req.ip || "unknown";
  const now = Date.now();
  const entry = authAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    authAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  if (entry.count >= 30) {
    return res.status(429).json({ error: "Too many auth requests. Please wait a minute." });
  }
  entry.count += 1;
  next();
});
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

app.use("/api/auth", authRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/ai", aiRoutes);

app.get("/api/health", (req: Request, res: Response) => {
  res.json({ status: "DevSpace server running", timestamp: new Date().toISOString() });
});

app.use((req: Request, res: Response) => {
  res.status(404).json({ error: "Route not found" });
});

app.use(errorHandler);

// Socket.io
io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  socket.on("join-project", async (data: {
    projectId: string;
    domain?: string;
    filePath?: string;
    user?: { color?: string };
  }) => {
    if (typeof data?.projectId !== "string") return;
    try {
      const project = await prisma.project.findFirst({
        where: {
          id: data.projectId,
          OR: [
            { ownerId: socket.data.user.id },
            { members: { some: { userId: socket.data.user.id } } },
          ],
        },
        include: { members: true },
      });
      if (!project) {
        socket.emit("project-error", "You do not have access to this project");
        return;
      }
      const assignedMember = project.members.find((member) => member.userId === socket.data.user.id);
      if (project.ownerId !== socket.data.user.id && assignedMember?.domain !== data.domain) {
        socket.emit("project-error", "You can only join your assigned project domain");
        return;
      }
      socket.join(data.projectId);
      socket.data.projectId = data.projectId;
      socket.data.projectDomain = data.domain;
      socket.data.color = data.user?.color ?? "#6c63ff";
      socket.to(data.projectId).emit("user-joined", {
        socketId: socket.id,
        user: { id: socket.data.user.id, name: socket.data.user.name, color: socket.data.color },
        timestamp: Date.now(),
      });
      if (data.domain && data.filePath) {
        const file = await prisma.sharedWorkspaceFile.findUnique({
          where: {
            projectId_domain_path: {
              projectId: data.projectId,
              domain: data.domain,
              path: data.filePath,
            },
          },
        });
        if (file) socket.emit("code-state", { domain: file.domain, filePath: file.path, code: file.content });
      }
    } catch {
      socket.emit("project-error", "Could not join this project");
    }
  });

  socket.on("open-file", async (data: { projectId: string; domain: string; filePath: string }) => {
    if (
      data?.projectId !== socket.data.projectId ||
      data.domain !== socket.data.projectDomain ||
      !data.filePath
    ) return;
    try {
      const file = await prisma.sharedWorkspaceFile.findUnique({
        where: {
          projectId_domain_path: {
            projectId: data.projectId,
            domain: data.domain,
            path: data.filePath,
          },
        },
      });
      if (file) socket.emit("code-state", { domain: file.domain, filePath: file.path, code: file.content });
    } catch (error) {
      console.error("Could not load shared workspace file:", error);
    }
  });

  socket.on("leave-project", (projectId: string) => {
    if (projectId !== socket.data.projectId) return;
    socket.leave(projectId);
    socket.to(projectId).emit("user-left", { socketId: socket.id, timestamp: Date.now() });
  });

  socket.on("code-change", async (data: {
    projectId: string;
    code: string;
    domain: string;
    filePath: string;
  }) => {
    if (
      data?.projectId !== socket.data.projectId ||
      data.domain !== socket.data.projectDomain ||
      typeof data.code !== "string" ||
      data.code.length > 250_000 ||
      typeof data.domain !== "string" ||
      typeof data.filePath !== "string"
    ) return;
    try {
      await prisma.sharedWorkspaceFile.upsert({
        where: {
          projectId_domain_path: {
            projectId: data.projectId,
            domain: data.domain,
            path: data.filePath,
          },
        },
        update: {
          content: data.code,
          updatedBy: socket.data.user.id,
        },
        create: {
          projectId: data.projectId,
          domain: data.domain,
          path: data.filePath,
          content: data.code,
          updatedBy: socket.data.user.id,
        },
      });
      socket.to(data.projectId).emit("code-update", {
        ...data,
        userId: socket.data.user.id,
        timestamp: Date.now(),
      });
    } catch (error) {
      console.error("Could not save shared workspace file:", error);
      socket.emit("project-error", "Could not save the shared editor state");
    }
  });

  socket.on("cursor-move", (data: { projectId: string; domain: string; position: { lineNumber: number; column: number }; userId?: string; userName?: string; color?: string }) => {
    if (data?.projectId !== socket.data.projectId || data.domain !== socket.data.projectDomain || !data.position) return;
    socket.to(data.projectId).emit("cursor-update", {
      ...data,
      userId: socket.data.user.id,
      userName: socket.data.user.name,
      color: socket.data.color,
      socketId: socket.id,
      timestamp: Date.now(),
    });
  });

  socket.on("call-join", async (data: { roomId: string }) => {
    if (typeof data?.roomId !== "string") return;
    try {
      const project = await prisma.project.findFirst({
        where: {
          id: data.roomId,
          OR: [
            { ownerId: socket.data.user.id },
            { members: { some: { userId: socket.data.user.id } } },
          ],
        },
      });
      if (!project) return socket.emit("project-error", "You do not have access to this project");
      socket.join(`call-${data.roomId}`);
      socket.data.callRoomId = data.roomId;
      socket.to(`call-${data.roomId}`).emit("call-user-joined", {
        socketId: socket.id,
        user: { id: socket.data.user.id, name: socket.data.user.name },
      });
    } catch {
      socket.emit("project-error", "Could not join this meeting");
    }
  });

  socket.on("call-leave", (roomId: string) => {
    if (roomId !== socket.data.callRoomId) return;
    socket.leave(`call-${roomId}`);
    socket.to(`call-${roomId}`).emit("call-user-left", { socketId: socket.id });
    socket.data.callRoomId = undefined;
  });

  socket.on("call-chat", (data: { roomId: string; sender: string; text: string; time: string }) => {
    if (!data || data.roomId !== socket.data.callRoomId || typeof data.text !== "string") return;
    socket.to(`call-${data.roomId}`).emit("call-chat", {
      sender: socket.data.user?.name || data.sender,
      text: data.text.slice(0, 1000),
      time: data.time,
    });
  });

  const canSignal = (target: string) => {
    const roomId = socket.data.callRoomId as string | undefined;
    return !!roomId && typeof target === "string" && io.sockets.adapter.rooms.get(`call-${roomId}`)?.has(target);
  };

  socket.on("webrtc-offer", (data: { to: string; offer: RTCSessionDescriptionInit }) => {
    if (!data || !canSignal(data.to)) return;
    io.to(data.to).emit("webrtc-offer", { from: socket.id, offer: data.offer });
  });

  socket.on("webrtc-answer", (data: { to: string; answer: RTCSessionDescriptionInit }) => {
    if (!data || !canSignal(data.to)) return;
    io.to(data.to).emit("webrtc-answer", { from: socket.id, answer: data.answer });
  });

  socket.on("webrtc-ice", (data: { to: string; candidate: RTCIceCandidateInit }) => {
    if (!data || !canSignal(data.to)) return;
    io.to(data.to).emit("webrtc-ice", { from: socket.id, candidate: data.candidate });
  });

  socket.on("disconnect", () => {
    if (socket.data.projectId) {
      socket.to(socket.data.projectId).emit("user-left", { socketId: socket.id });
    }
    if (socket.data.callRoomId) {
      socket.to(`call-${socket.data.callRoomId}`).emit("call-user-left", { socketId: socket.id });
    }
    console.log("User disconnected:", socket.id);
  });

  socket.on("error", (error) => {
    console.error("Socket error:", error);
  });
});

const PORT = process.env.PORT || 3001;
void connectDB().then(() => {
  httpServer.listen(PORT, () => {
    console.log(`DevSpace server running on port ${PORT}`);
  });
});

export { io };