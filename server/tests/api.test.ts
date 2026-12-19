import { describe, it, expect } from "vitest";
import express from "express";
import request from "supertest";
import authRoutes from "../src/routes/auth";
import projectRoutes from "../src/routes/projects";
import aiRoutes from "../src/routes/ai";

const app = express();
app.use(express.json());
app.use("/api/auth", authRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/ai", aiRoutes);
app.get("/api/health", (_req, res) => {
  res.json({ status: "DevSpace server running", timestamp: new Date().toISOString() });
});
app.use((_req, res) => {
  res.status(404).json({ error: "Route not found" });
});

describe("DevSpace API & Auth Guards", () => {
  it("GET /api/health returns 200", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("DevSpace server running");
  });

  it("POST /api/auth/signup rejects missing fields with 400", async () => {
    const res = await request(app).post("/api/auth/signup").send({ email: "a@b.com" });
    expect(res.status).toBe(400);
  });

  it("POST /api/auth/login rejects missing fields with 400", async () => {
    const res = await request(app).post("/api/auth/login").send({});
    expect(res.status).toBe(400);
  });

  it("GET /api/auth/me rejects unauthenticated requests with 401", async () => {
    const res = await request(app).get("/api/auth/me");
    expect(res.status).toBe(401);
  });

  it("GET /api/projects rejects unauthenticated requests with 401", async () => {
    const res = await request(app).get("/api/projects");
    expect(res.status).toBe(401);
  });

  it("POST /api/ai/analyze rejects unauthenticated requests with 401", async () => {
    const res = await request(app).post("/api/ai/analyze").send({ code: "console.log(1)" });
    expect(res.status).toBe(401);
  });

  it("GET /api/unknown-route returns 404", async () => {
    const res = await request(app).get("/api/unknown-route");
    expect(res.status).toBe(404);
  });
});
