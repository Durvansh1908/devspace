import type { Project, ProjectMember, User, ApiResponse } from "../types/shared";

const configuredApiUrl = import.meta.env.VITE_API_URL || "http://localhost:3001";
const API_BASE = `${configuredApiUrl.replace(/\/+$/, "").replace(/\/api$/, "")}/api`;

class ApiClient {
  setToken(token: string) {
    localStorage.setItem("token", token);
  }

  getToken() {
    return localStorage.getItem("token") || localStorage.getItem("auth_token");
  }

  clearToken() {
    localStorage.removeItem("token");
    localStorage.removeItem("auth_token");
  }

  private async request<T>(method: string, endpoint: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    const token = this.getToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await fetch(`${API_BASE}${endpoint}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        this.clearToken();
        window.dispatchEvent(new Event("devspace:session-expired"));
      }
      throw new Error(result.error || `Request failed (${response.status})`);
    }
    return result as T;
  }

  async signup(name: string, email: string, password: string) {
    const result = await this.request<{ token: string; user: User }>("POST", "/auth/signup", { name, email, password });
    this.setToken(result.token);
    return result.user;
  }

  async login(email: string, password: string) {
    const result = await this.request<{ token: string; user: User }>("POST", "/auth/login", { email, password });
    this.setToken(result.token);
    return result.user;
  }

  getMe() {
    return this.request<User>("GET", "/auth/me");
  }

  logout() {
    this.clearToken();
  }

  getProjects() {
    return this.request<Project[]>("GET", "/projects");
  }

  getProject(id: string) {
    return this.request<Project>("GET", `/projects/${encodeURIComponent(id)}`);
  }

  createProject(name: string, description?: string, _members?: ProjectMember[]) {
    return this.request<Project>("POST", "/projects", { name, description });
  }

  inviteToProject(id: string, email: string, domain?: string) {
    return this.request<{ message: string; inviteUrl: string; emailSent: boolean }>(
      "POST",
      `/projects/${encodeURIComponent(id)}/invitations`,
      { email, domain },
    );
  }

  acceptInvitation(token: string) {
    return this.request<Project>("POST", "/projects/accept-invitation", { token });
  }

  updateProject(id: string, name: string, description?: string) {
    return this.request<Project>("PUT", `/projects/${encodeURIComponent(id)}`, { name, description });
  }

  deleteProject(id: string) {
    return this.request<ApiResponse>("DELETE", `/projects/${encodeURIComponent(id)}`);
  }

  getAnalytics(projectId: string) {
    return this.request<{
      projectId: string;
      memberCount: number;
      pendingInvitations: number;
      sharedFilesCount: number;
      domainBreakdown: Record<string, number>;
      lastUpdated: string | null;
    }>("GET", `/projects/${encodeURIComponent(projectId)}/analytics`);
  }

  getTasks(projectId: string) {
    return this.request<Array<{ id: string; title: string; status: string; domain?: string | null; createdBy: string }>>(
      "GET",
      `/projects/${encodeURIComponent(projectId)}/tasks`,
    );
  }

  createTask(projectId: string, title: string, domain?: string) {
    return this.request<{ id: string; title: string; status: string; domain?: string | null; createdBy: string }>(
      "POST",
      `/projects/${encodeURIComponent(projectId)}/tasks`,
      { title, domain },
    );
  }

  updateTask(projectId: string, taskId: string, status: string) {
    return this.request<{ id: string; title: string; status: string }>(
      "PATCH",
      `/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
      { status },
    );
  }

  deleteTask(projectId: string, taskId: string) {
    return this.request<ApiResponse>(
      "DELETE",
      `/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
    );
  }

  getMessages(projectId: string) {
    return this.request<Array<{ id: string; sender: string; text: string; createdAt: string }>>(
      "GET",
      `/projects/${encodeURIComponent(projectId)}/messages`,
    );
  }

  sendMessage(projectId: string, text: string) {
    return this.request<{ id: string; sender: string; text: string; createdAt: string }>(
      "POST",
      `/projects/${encodeURIComponent(projectId)}/messages`,
      { text },
    );
  }

  updateMemberRole(projectId: string, memberId: string, role: "owner" | "editor" | "viewer") {
    return this.request<Project>(
      "PATCH",
      `/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(memberId)}/role`,
      { role },
    );
  }

  removeMember(projectId: string, memberId: string) {
    return this.request<Project>(
      "DELETE",
      `/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(memberId)}`,
    );
  }
}

export const api = new ApiClient();
