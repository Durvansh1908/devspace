import { useEffect, useState } from "react";
import { api } from "../api/client";

interface ChatMsg {
  id: string;
  sender: string;
  text: string;
  createdAt: string;
}

export default function ProjectChat({ projectId }: { projectId: string }) {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api.getMessages(projectId)
      .then((msgs) => { if (!cancelled) setMessages(msgs); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load chat"); });
    return () => { cancelled = true; };
  }, [projectId]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    try {
      const msg = await api.sendMessage(projectId, text);
      setMessages((prev) => [...prev, msg]);
      setInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message");
    }
  };

  return (
    <div style={{ padding: "20px", display: "flex", flexDirection: "column", height: "calc(100vh - 120px)", gap: "12px" }}>
      <h3 style={{ margin: 0, fontSize: "16px" }}>💬 Team Chat</h3>
      {error && <div style={{ color: "#f87171", fontSize: "13px" }}>{error}</div>}
      <div style={{ flex: 1, overflowY: "auto", background: "rgba(255,255,255,0.03)", borderRadius: "10px", padding: "14px", border: "1px solid rgba(255,255,255,0.07)", display: "flex", flexDirection: "column", gap: "10px" }}>
        {messages.length === 0 ? (
          <p style={{ color: "#6b7280", textAlign: "center", marginTop: "40px" }}>No messages yet. Start the conversation!</p>
        ) : (
          messages.map((m) => (
            <div key={m.id} style={{ background: "#12141f", padding: "10px 12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.06)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "#9ca3af", marginBottom: "4px" }}>
                <strong style={{ color: "#a78bfa" }}>{m.sender}</strong>
                <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
              </div>
              <div style={{ fontSize: "13px" }}>{m.text}</div>
            </div>
          ))
        )}
      </div>
      <form onSubmit={handleSend} style={{ display: "flex", gap: "8px" }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Message your team..."
          style={{ flex: 1, padding: "10px 14px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.12)", background: "#0e1017", color: "#fff" }}
        />
        <button type="submit" style={{ padding: "10px 18px", borderRadius: "8px", border: "none", background: "#6c63ff", color: "#fff", cursor: "pointer", fontWeight: 600 }}>
          Send
        </button>
      </form>
    </div>
  );
}
