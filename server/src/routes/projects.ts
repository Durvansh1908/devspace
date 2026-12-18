import { randomBytes, createHash } from "crypto";
import { Router, Response } from "express";
import { prisma } from "../database";
import { AuthRequest, authenticateToken } from "../middleware/auth";

const router = Router();
const DOMAINS = new Set(["Frontend", "Backend", "Database", "DevOps", "UI/UX"]);
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}[character] ?? character));

type ProjectWithMembers = {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  createdAt: Date;
  updatedAt: Date;
  members: Array<{
    id: string;
    userId: string | null;
    email: string | null;
    name: string;
    domain: string | null;
    role: string;
  }>;
};

function serializeProject(project: ProjectWithMembers | null) {
  if (!project) return null;
  return {
    id: project.id,
    name: project.name,
    description: project.description ?? "",
    ownerId: project.ownerId,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    members: project.members.map((member) => ({
      id: member.id,
      userId: member.userId,
      email: member.email,
      name: member.name,
      domain: member.domain ?? null,
      role: member.role ?? "editor",
    })),
  };
}

async function getAccessibleProject(projectId: string, userId: string) {
  return prisma.project.findFirst({
    where: {
      id: projectId,
      OR: [
        { ownerId: userId },
        { members: { some: { userId } } },
      ],
    },
    include: { members: true },
  });
}

router.use(authenticateToken);

router.get("/", async (req: AuthRequest, res: Response) => {
  try {
    const projects = await prisma.project.findMany({
      where: {
        OR: [
          { ownerId: req.user!.id },
          { members: { some: { userId: req.user!.id } } },
        ],
      },
      include: { members: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(projects.map((project) => serializeProject(project)));
  } catch (error) {
    console.error("Fetch projects failed:", error);
    res.status(500).json({ error: "Failed to fetch projects" });
  }
});

router.post("/", async (req: AuthRequest, res: Response) => {
  try {
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    if (!name) return res.status(400).json({ error: "Project name required" });

    const project = await prisma.project.create({
      data: {
        name,
        description: typeof req.body.description === "string" ? req.body.description.trim() : "",
        createdBy: req.user!.name,
        ownerId: req.user!.id,
        members: {
          create: [{
            userId: req.user!.id,
            email: req.user!.email,
            name: req.user!.name,
            role: "owner",
          }],
        },
      },
      include: { members: true },
    });
    res.status(201).json(serializeProject(project));
  } catch (error) {
    console.error("Create project failed:", error);
    res.status(500).json({ error: "Failed to create project" });
  }
});

router.post("/:id/invitations", async (req: AuthRequest, res: Response) => {
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const requestedDomain = typeof req.body.domain === "string" ? req.body.domain : "";
  const domain = requestedDomain && DOMAINS.has(requestedDomain) ? requestedDomain : null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return res.status(400).json({ error: "A valid email address is required" });
  if (!domain) return res.status(400).json({ error: "Choose a domain for this teammate" });

  try {
    const project = await prisma.project.findFirst({
      where: { id: String(req.params.id), ownerId: req.user!.id },
      include: { members: true },
    });
    if (!project) return res.status(404).json({ error: "Project not found or you are not its owner" });
    if (project.members.some((member) => member.email === email))
      return res.status(409).json({ error: "This email is already a project member" });

    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await prisma.projectInvitation.create({
      data: {
        tokenHash,
        projectId: project.id,
        email,
        domain,
        invitedBy: req.user!.id,
        expiresAt,
      },
    });

    const appUrl = (process.env.APP_URL || req.get("origin") || "http://localhost:1420").replace(/\/+$/, "");
    const inviteParams = new URLSearchParams({
      invite: rawToken,
      projectId: project.id,
      domain,
    });
    const inviteUrl = `${appUrl}/?${inviteParams.toString()}`;
    if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
      return res.status(201).json({
        message: `Invitation link created for ${email} (${domain}). Copy and share it manually; automatic email delivery needs RESEND_API_KEY and EMAIL_FROM.`,
        inviteUrl,
        emailSent: false,
      });
    }

    const safeInviterName = escapeHtml(req.user!.name);
    const safeProjectName = escapeHtml(project.name);
    const safeEmail = escapeHtml(email);
    const mailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [email],
        subject: `You're invited to collaborate on ${project.name}`,
        html: `<p>${safeInviterName} invited you to collaborate on <strong>${safeProjectName}</strong> in the <strong>${domain}</strong> domain.</p><p>You'll work with the team in this shared project workspace.</p><p><a href="${inviteUrl}">Join ${safeProjectName} — ${domain} workspace</a></p><p>This invitation expires in 7 days and can only be accepted by ${safeEmail}.</p>`,
        text: `${req.user!.name} invited you to collaborate on ${project.name} in the ${domain} domain.\n\nJoin the shared project workspace: ${inviteUrl}\n\nThis invitation expires in 7 days and can only be accepted by ${email}.`,
      }),
    });
    if (!mailResponse.ok) {
      console.error("Invitation email delivery failed:", mailResponse.status, await mailResponse.text());
      return res.status(201).json({
        message: `Email delivery failed, but a valid invitation link was created for ${email}. Copy and share it manually.`,
        inviteUrl,
        emailSent: false,
      });
    }
    res.status(201).json({
      message: `Invitation sent to ${email}`,
      inviteUrl,
      emailSent: true,
    });
  } catch (error) {
    console.error("Create invitation failed:", error);
    res.status(500).json({ error: "Failed to send invitation" });
  }
});

router.post("/accept-invitation", async (req: AuthRequest, res: Response) => {
  const token = typeof req.body.token === "string" ? req.body.token : "";
  if (!token) return res.status(400).json({ error: "Invitation token required" });
  try {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const invitation = await prisma.projectInvitation.findFirst({
      where: {
        tokenHash,
        email: req.user!.email.toLowerCase(),
        acceptedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (!invitation) return res.status(404).json({ error: "Invitation is invalid, expired, or belongs to another email" });

    let project = await prisma.project.findUnique({
      where: { id: invitation.projectId },
      include: { members: true },
    });
    if (!project) return res.status(404).json({ error: "The invited project no longer exists" });

    if (!project.members.some((member) => member.userId === req.user!.id)) {
      project = await prisma.project.update({
        where: { id: project.id },
        data: {
          members: {
            create: {
              userId: req.user!.id,
              email: req.user!.email,
              name: req.user!.name,
              domain: invitation.domain ?? null,
              role: "editor",
            },
          },
        },
        include: { members: true },
      });
    }

    await prisma.projectInvitation.update({
      where: { id: invitation.id },
      data: { acceptedAt: new Date() },
    });

    res.json(serializeProject(project));
  } catch (error) {
    console.error("Accept invitation failed:", error);
    res.status(500).json({ error: "Failed to accept invitation" });
  }
});

router.get("/:id", async (req: AuthRequest, res: Response) => {
  try {
    const project = await getAccessibleProject(String(req.params.id), req.user!.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    res.json(serializeProject(project));
  } catch (error) {
    console.error("Fetch project failed:", error);
    res.status(400).json({ error: "Invalid project ID" });
  }
});

router.put("/:id", async (req: AuthRequest, res: Response) => {
  try {
    const existing = await prisma.project.findFirst({
      where: { id: String(req.params.id), ownerId: req.user!.id },
    });
    if (!existing) return res.status(404).json({ error: "Project not found or you are not its owner" });

    const data: { name?: string; description?: string } = {};
    if (typeof req.body.name === "string" && req.body.name.trim()) data.name = req.body.name.trim();
    if (typeof req.body.description === "string") data.description = req.body.description.trim();

    const project = await prisma.project.update({
      where: { id: existing.id },
      data,
      include: { members: true },
    });
    res.json(serializeProject(project));
  } catch (error) {
    console.error("Update project failed:", error);
    res.status(400).json({ error: "Failed to update project" });
  }
});

router.delete("/:id", async (req: AuthRequest, res: Response) => {
  try {
    const existing = await prisma.project.findFirst({
      where: { id: String(req.params.id), ownerId: req.user!.id },
    });
    if (!existing) return res.status(404).json({ error: "Project not found or you are not its owner" });

    await prisma.projectInvitation.deleteMany({ where: { projectId: existing.id } });
    await prisma.sharedWorkspaceFile.deleteMany({ where: { projectId: existing.id } });
    await prisma.project.delete({ where: { id: existing.id } });
    res.json({ message: "Project deleted" });
  } catch (error) {
    console.error("Delete project failed:", error);
    res.status(400).json({ error: "Failed to delete project" });
  }
});

router.patch("/:id/members/:memberId/domain", async (req: AuthRequest, res: Response) => {
  const domain = typeof req.body.domain === "string" && DOMAINS.has(req.body.domain) ? req.body.domain : null;
  if (!domain) return res.status(400).json({ error: "Valid domain required" });
  try {
    const project = await prisma.project.findFirst({
      where: { id: String(req.params.id), ownerId: req.user!.id },
      include: { members: true },
    });
    if (!project) return res.status(404).json({ error: "Project not found or you are not its owner" });

    await prisma.projectMember.update({
      where: { id: String(req.params.memberId) },
      data: { domain },
    });
    const updated = await prisma.project.findUnique({
      where: { id: project.id },
      include: { members: true },
    });
    res.json(serializeProject(updated));
  } catch (error) {
    console.error("Update member domain failed:", error);
    res.status(400).json({ error: "Failed to update member domain" });
  }
});

router.get("/:id/analytics", async (req: AuthRequest, res: Response) => {
  try {
    const project = await getAccessibleProject(String(req.params.id), req.user!.id);
    if (!project) return res.status(404).json({ error: "Project not found" });

    const [pendingInvitations, sharedFiles] = await Promise.all([
      prisma.projectInvitation.count({ where: { projectId: project.id, acceptedAt: null } }),
      prisma.sharedWorkspaceFile.findMany({
        where: { projectId: project.id },
        select: { domain: true, updatedAt: true },
      }),
    ]);

    const domainBreakdown: Record<string, number> = {};
    for (const member of project.members) {
      const key = member.domain || "Unassigned";
      domainBreakdown[key] = (domainBreakdown[key] || 0) + 1;
    }

    res.json({
      projectId: project.id,
      memberCount: project.members.length,
      pendingInvitations,
      sharedFilesCount: sharedFiles.length,
      domainBreakdown,
      lastUpdated: sharedFiles.reduce<Date | null>(
        (latest, f) => (!latest || f.updatedAt > latest ? f.updatedAt : latest),
        null,
      ),
    });
  } catch (error) {
    console.error("Fetch analytics failed:", error);
    res.status(500).json({ error: "Failed to fetch project analytics" });
  }
});

router.get("/:id/tasks", async (req: AuthRequest, res: Response) => {
  try {
    const project = await getAccessibleProject(String(req.params.id), req.user!.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    const tasks = await prisma.task.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
    });
    res.json(tasks);
  } catch (error) {
    console.error("Fetch tasks failed:", error);
    res.status(500).json({ error: "Failed to fetch tasks" });
  }
});

router.post("/:id/tasks", async (req: AuthRequest, res: Response) => {
  const title = typeof req.body.title === "string" ? req.body.title.trim() : "";
  if (!title) return res.status(400).json({ error: "Task title required" });
  try {
    const project = await getAccessibleProject(String(req.params.id), req.user!.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    const task = await prisma.task.create({
      data: {
        projectId: project.id,
        title,
        status: ["todo", "in_progress", "done"].includes(req.body.status) ? req.body.status : "todo",
        domain: typeof req.body.domain === "string" && DOMAINS.has(req.body.domain) ? req.body.domain : null,
        assignee: typeof req.body.assignee === "string" ? req.body.assignee.trim() || null : null,
        createdBy: req.user!.name,
      },
    });
    res.status(201).json(task);
  } catch (error) {
    console.error("Create task failed:", error);
    res.status(500).json({ error: "Failed to create task" });
  }
});

router.patch("/:id/tasks/:taskId", async (req: AuthRequest, res: Response) => {
  try {
    const project = await getAccessibleProject(String(req.params.id), req.user!.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    const data: { status?: string; title?: string } = {};
    if (["todo", "in_progress", "done"].includes(req.body.status)) data.status = req.body.status;
    if (typeof req.body.title === "string" && req.body.title.trim()) data.title = req.body.title.trim();
    const task = await prisma.task.update({
      where: { id: String(req.params.taskId) },
      data,
    });
    res.json(task);
  } catch (error) {
    console.error("Update task failed:", error);
    res.status(400).json({ error: "Failed to update task" });
  }
});

router.delete("/:id/tasks/:taskId", async (req: AuthRequest, res: Response) => {
  try {
    const project = await getAccessibleProject(String(req.params.id), req.user!.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    await prisma.task.delete({ where: { id: String(req.params.taskId) } });
    res.json({ message: "Task deleted" });
  } catch (error) {
    console.error("Delete task failed:", error);
    res.status(400).json({ error: "Failed to delete task" });
  }
});

router.get("/:id/messages", async (req: AuthRequest, res: Response) => {
  try {
    const project = await getAccessibleProject(String(req.params.id), req.user!.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    const messages = await prisma.projectMessage.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "asc" },
      take: 100,
    });
    res.json(messages);
  } catch (error) {
    console.error("Fetch messages failed:", error);
    res.status(500).json({ error: "Failed to fetch messages" });
  }
});

router.post("/:id/messages", async (req: AuthRequest, res: Response) => {
  const text = typeof req.body.text === "string" ? req.body.text.trim().slice(0, 2000) : "";
  if (!text) return res.status(400).json({ error: "Message text required" });
  try {
    const project = await getAccessibleProject(String(req.params.id), req.user!.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    const message = await prisma.projectMessage.create({
      data: {
        projectId: project.id,
        sender: req.user!.name,
        userId: req.user!.id,
        text,
      },
    });
    res.status(201).json(message);
  } catch (error) {
    console.error("Send message failed:", error);
    res.status(500).json({ error: "Failed to send message" });
  }
});

router.patch("/:id/members/:memberId/role", async (req: AuthRequest, res: Response) => {
  const role = ["owner", "editor", "viewer"].includes(req.body.role) ? req.body.role : null;
  if (!role) return res.status(400).json({ error: "Valid role required" });
  try {
    const project = await prisma.project.findFirst({
      where: { id: String(req.params.id), ownerId: req.user!.id },
    });
    if (!project) return res.status(404).json({ error: "Project not found or you are not its owner" });
    await prisma.projectMember.update({
      where: { id: String(req.params.memberId) },
      data: { role },
    });
    const updated = await prisma.project.findUnique({ where: { id: project.id }, include: { members: true } });
    res.json(serializeProject(updated));
  } catch (error) {
    console.error("Update member role failed:", error);
    res.status(400).json({ error: "Failed to update member role" });
  }
});

router.delete("/:id/members/:memberId", async (req: AuthRequest, res: Response) => {
  try {
    const project = await prisma.project.findFirst({
      where: { id: String(req.params.id), ownerId: req.user!.id },
    });
    if (!project) return res.status(404).json({ error: "Project not found or you are not its owner" });
    await prisma.projectMember.delete({ where: { id: String(req.params.memberId) } });
    const updated = await prisma.project.findUnique({ where: { id: project.id }, include: { members: true } });
    res.json(serializeProject(updated));
  } catch (error) {
    console.error("Remove member failed:", error);
    res.status(400).json({ error: "Failed to remove member" });
  }
});

export default router;
