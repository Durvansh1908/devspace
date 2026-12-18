import { useEffect, useState } from "react";
import { api } from "../api/client";

interface TaskItem {
  id: string;
  title: string;
  status: string;
  domain?: string | null;
  createdBy: string;
}

interface AnalyticsData {
  memberCount: number;
  pendingInvitations: number;
  sharedFilesCount: number;
  domainBreakdown: Record<string, number>;
  lastUpdated: string | null;
}

export default function TasksAnalytics({ projectId }: { projectId: string }) {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newDomain, setNewDomain] = useState("Frontend");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.getTasks(projectId), api.getAnalytics(projectId)])
      .then(([t, a]) => {
        if (!cancelled) {
          setTasks(t);
          setAnalytics(a);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load");
      });
    return () => { cancelled = true; };
  }, [projectId]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    try {
      const created = await api.createTask(projectId, newTitle.trim(), newDomain);
      setTasks((prev) => [created, ...prev]);
      setNewTitle("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create task");
    }
  };

  const handleMove = async (taskId: string, status: string) => {
    try {
      const updated = await api.updateTask(projectId, taskId, status);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status: updated.status } : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update task");
    }
  };

  const handleDelete = async (taskId: string) => {
    try {
      await api.deleteTask(projectId, taskId);
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete task");
    }
  };

  const columns = [
    { key: "todo", label: "To Do" },
    { key: "in_progress", label: "In Progress" },
    { key: "done", label: "Done" },
  ];

  return (
    <div style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "20px" }}>
      {error && <div style={{ color: "#f87171", fontSize: "13px" }}>{error}</div>}

      {analytics && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "12px" }}>
          <div style={{ background: "rgba(255,255,255,0.04)", padding: "14px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.08)" }}>
            <div style={{ fontSize: "11px", color: "#9ca3af" }}>TEAM MEMBERS</div>
            <div style={{ fontSize: "22px", fontWeight: 700, marginTop: "4px" }}>{analytics.memberCount}</div>
          </div>
          <div style={{ background: "rgba(255,255,255,0.04)", padding: "14px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.08)" }}>
            <div style={{ fontSize: "11px", color: "#9ca3af" }}>PENDING INVITES</div>
            <div style={{ fontSize: "22px", fontWeight: 700, marginTop: "4px" }}>{analytics.pendingInvitations}</div>
          </div>
          <div style={{ background: "rgba(255,255,255,0.04)", padding: "14px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.08)" }}>
            <div style={{ fontSize: "11px", color: "#9ca3af" }}>SHARED FILES</div>
            <div style={{ fontSize: "22px", fontWeight: 700, marginTop: "4px" }}>{analytics.sharedFilesCount}</div>
          </div>
          <div style={{ background: "rgba(255,255,255,0.04)", padding: "14px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.08)" }}>
            <div style={{ fontSize: "11px", color: "#9ca3af" }}>TOTAL TASKS</div>
            <div style={{ fontSize: "22px", fontWeight: 700, marginTop: "4px" }}>{tasks.length}</div>
          </div>
        </div>
      )}

      <form onSubmit={handleAdd} style={{ display: "flex", gap: "8px" }}>
        <input
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="Add a new task..."
          style={{ flex: 1, padding: "8px 12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.12)", background: "#0e1017", color: "#fff" }}
        />
        <select
          value={newDomain}
          onChange={(e) => setNewDomain(e.target.value)}
          style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.12)", background: "#0e1017", color: "#fff" }}
        >
          {["Frontend", "Backend", "Database", "DevOps", "UI/UX"].map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
        <button type="submit" style={{ padding: "8px 16px", borderRadius: "8px", border: "none", background: "#6c63ff", color: "#fff", cursor: "pointer", fontWeight: 600 }}>
          + Add Task
        </button>
      </form>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "14px" }}>
        {columns.map((col) => (
          <div key={col.key} style={{ background: "rgba(255,255,255,0.03)", borderRadius: "10px", padding: "12px", border: "1px solid rgba(255,255,255,0.07)" }}>
            <div style={{ fontSize: "12px", fontWeight: 700, color: "#9ca3af", marginBottom: "10px" }}>
              {col.label} ({tasks.filter((t) => t.status === col.key).length})
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {tasks.filter((t) => t.status === col.key).map((task) => (
                <div key={task.id} style={{ background: "#12141f", padding: "10px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.08)" }}>
                  <div style={{ fontSize: "13px", fontWeight: 500 }}>{task.title}</div>
                  {task.domain && <span style={{ fontSize: "10px", color: "#a78bfa" }}>{task.domain}</span>}
                  <div style={{ display: "flex", gap: "6px", marginTop: "8px" }}>
                    {col.key !== "todo" && (
                      <button onClick={() => handleMove(task.id, "todo")} style={{ fontSize: "11px", background: "rgba(255,255,255,0.08)", border: "none", color: "#d1d5db", borderRadius: "4px", padding: "2px 6px", cursor: "pointer" }}>
                        To Do
                      </button>
                    )}
                    {col.key !== "in_progress" && (
                      <button onClick={() => handleMove(task.id, "in_progress")} style={{ fontSize: "11px", background: "rgba(255,255,255,0.08)", border: "none", color: "#d1d5db", borderRadius: "4px", padding: "2px 6px", cursor: "pointer" }}>
                        In Progress
                      </button>
                    )}
                    {col.key !== "done" && (
                      <button onClick={() => handleMove(task.id, "done")} style={{ fontSize: "11px", background: "rgba(16,185,129,0.2)", border: "none", color: "#34d399", borderRadius: "4px", padding: "2px 6px", cursor: "pointer" }}>
                        Done
                      </button>
                    )}
                    <button onClick={() => handleDelete(task.id)} style={{ fontSize: "11px", background: "none", border: "none", color: "#f87171", marginLeft: "auto", cursor: "pointer" }}>
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
