// src/CodeEditor.tsx
import Editor, { OnMount, loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";

loader.config({ monaco });
import { useState, useRef, useEffect, useCallback } from "react";
import AIAssistant from "./AIAssistant";
import FileExplorer from "./components/FileExplorer";
import Terminal from "./components/Terminal";
import ThemeToggle from "./components/ThemeToggle";
import { useTheme } from "./context/ThemeContext";
import { io, Socket } from "socket.io-client";
import { openPath } from "@tauri-apps/plugin-opener";
import { ensureProjectFolder, readFile, saveFile, createFile } from "./api/fileSystem";
import { api } from "./api/client";

const SOCKET_URL = import.meta.env.VITE_API_URL?.replace("/api", "") || "http://localhost:3001";

const DEFAULT_CODE: Record<string, string> = {
  Frontend: `// Frontend Workspace\nimport React from 'react';\n\nfunction App() {\n  return (\n    <div className="app">\n      <h1>Hello DevSpace</h1>\n    </div>\n  );\n}\n\nexport default App;`,
  Backend: `// Backend Workspace\nimport express from 'express';\n\nconst app = express();\nconst PORT = 3001;\n\napp.get('/', (req, res) => {\n  res.json({ message: 'DevSpace API running' });\n});\n\napp.listen(PORT, () => {\n  console.log(\`Server running on port \${PORT}\`);\n});`,
  Database: `-- Database Workspace\nCREATE TABLE users (\n  id SERIAL PRIMARY KEY,\n  name VARCHAR(100) NOT NULL,\n  email VARCHAR(255) UNIQUE NOT NULL,\n  created_at TIMESTAMP DEFAULT NOW()\n);`,
  DevOps: `# DevOps Workspace\nversion: '3.8'\n\nservices:\n  app:\n    build: .\n    ports:\n      - "3001:3001"`,
  "UI/UX": `/* UI/UX Workspace */\n:root {\n  --primary: #6c63ff;\n  --secondary: #00d4ff;\n  --bg: #06060f;\n}`,
};

const LANGUAGE_MAP: Record<string, string> = {
  Frontend: "typescript", Backend: "typescript", Database: "sql", DevOps: "yaml", "UI/UX": "css",
};

const EXT_MAP: Record<string, string> = {
  tsx: "typescript", ts: "typescript", js: "javascript", jsx: "typescript",
  json: "json", css: "css", html: "html", md: "markdown", sql: "sql", yml: "yaml", yaml: "yaml",
};

const CURSOR_COLORS = ["#ff6b6b", "#ffd93d", "#6bcb77", "#4d96ff", "#c77dff", "#ff9f43"];

interface Collaborator {
  socketId: string; name: string; color: string;
  position?: { lineNumber: number; column: number };
}

interface CodeEditorProps {
  domain: string;
  memberName: string;
  projectId?: string;
  userId?: string;
  allDomainCode?: Record<string, string>;
  onBack: () => void;
  onCodeChange?: (domain: string, code: string) => void;
}

function getExt(d: string) {
  if (d === "Database") return "sql";
  if (d === "DevOps") return "yml";
  if (d === "UI/UX") return "css";
  return "tsx";
}

function getWorkspaceFileKey(path: string | null, root: string, fallback: string) {
  if (!path || !root) return fallback;
  const normalizedPath = path.replace(/\\/g, "/");
  const normalizedRoot = root.replace(/\\/g, "/").replace(/\/+$/, "");
  return normalizedPath.startsWith(`${normalizedRoot}/`)
    ? normalizedPath.slice(normalizedRoot.length + 1)
    : normalizedPath.split("/").pop() ?? fallback;
}

export default function CodeEditor({
  domain, memberName, projectId, userId, allDomainCode, onBack, onCodeChange,
}: CodeEditorProps) {
  const effectiveProjectId = projectId ?? "local";
  const { resolvedTheme } = useTheme();
  const [code, setCode] = useState(DEFAULT_CODE[domain] ?? "// Start coding...");
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);
  const [activeFileName, setActiveFileName] = useState(`${domain.toLowerCase()}.${getExt(domain)}`);
  const [projectRoot, setProjectRoot] = useState<string>("");
  const [collaborators, setCollaborators] = useState<Record<string, Collaborator>>({});
  const [isSaved, setIsSaved] = useState(true);
  const [isTauri, setIsTauri] = useState(false);
  const [showExplorer, setShowExplorer] = useState(true);
  const [showTerminal, setShowTerminal] = useState(true);
  const [showPreview, setShowPreview] = useState(false);
  const [showAI, setShowAI] = useState(true);
  const [showPalette, setShowPalette] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [cursorPos, setCursorPos] = useState({ lineNumber: 1, column: 1 });
  const [collaborationError, setCollaborationError] = useState("");
  const [saveError, setSaveError] = useState("");
  const socketRef = useRef<Socket | null>(null);
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const decorationsRef = useRef<string[]>([]);
  const myColor = useRef(CURSOR_COLORS[Math.floor(Math.random() * CURSOR_COLORS.length)]);
  const suppressEmit = useRef(false);
  const fileKeyRef = useRef(activeFileName);
  const changeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  fileKeyRef.current = getWorkspaceFileKey(activeFilePath, projectRoot, activeFileName);

  // Detect Tauri environment — fs/terminal only work in the desktop app
  useEffect(() => {
    setIsTauri(typeof (window as any).__TAURI_INTERNALS__ !== "undefined");
  }, []);

  // VS Code-style keyboard shortcuts: Ctrl+B (Explorer), Ctrl+` (Terminal)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setShowExplorer((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.key === "`") {
        e.preventDefault();
        setShowTerminal((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setShowPalette((prev) => !prev);
        setPaletteQuery("");
      } else if (e.key === "Escape") {
        setShowPalette(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Resolve / create the on-disk project folder for this domain
  useEffect(() => {
    if (!isTauri) return;
    ensureProjectFolder(effectiveProjectId, domain)
      .then(setProjectRoot)
      .catch((err) => console.error("Failed to set up project folder:", err));
  }, [isTauri, effectiveProjectId, domain]);

  // Socket setup — real-time collaboration
  useEffect(() => {
    if (!projectId) return;
    const socket = io(SOCKET_URL, { auth: { token: api.getToken() } });
    socketRef.current = socket;

    socket.emit("join-project", {
      projectId,
      domain,
      filePath: fileKeyRef.current,
      user: { id: userId || socket.id, name: memberName, color: myColor.current },
    });

    socket.on("user-joined", ({ socketId, user }: { socketId: string; user: { name: string; color: string } }) => {
      setCollaborators((prev) => ({ ...prev, [socketId]: { socketId, name: user.name, color: user.color } }));
    });

    socket.on("user-left", ({ socketId }: { socketId: string }) => {
      setCollaborators((prev) => { const n = { ...prev }; delete n[socketId]; return n; });
    });

    socket.on("code-update", ({ code: incoming, domain: d, filePath }: { code: string; domain: string; filePath: string }) => {
      if (d !== domain || filePath !== fileKeyRef.current) return;
      suppressEmit.current = true;
      setCode(incoming);
      setTimeout(() => { suppressEmit.current = false; }, 50);
    });

    socket.on("code-state", ({ code: incoming, domain: d, filePath }: { code: string; domain: string; filePath: string }) => {
      if (d !== domain || filePath !== fileKeyRef.current) return;
      suppressEmit.current = true;
      setCode(incoming);
      setIsSaved(false);
      onCodeChange?.(domain, incoming);
      setTimeout(() => { suppressEmit.current = false; }, 50);
    });

    socket.on("cursor-update", ({ socketId, position, userName, color, domain: d }: { socketId: string; position: { lineNumber: number; column: number }; userName: string; color: string; domain: string }) => {
      if (d !== domain) return;
      setCollaborators((prev) => ({ ...prev, [socketId]: { socketId, name: userName, color, position } }));
    });
    socket.on("project-error", (message: string) => setCollaborationError(message));
    socket.on("connect_error", () => setCollaborationError("Collaboration requires a valid signed-in session."));

    return () => {
      socket.emit("leave-project", projectId);
      socket.disconnect();
      if (changeTimerRef.current) clearTimeout(changeTimerRef.current);
    };
  }, [projectId, domain, memberName, userId, onCodeChange]);

  // Inject per-user cursor styles dynamically so each collaborator
  // gets their own color without conflicting with global CSS.
  useEffect(() => {
    const styleId = "devspace-remote-cursors";
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }

    const rules = Object.values(collaborators).map((c) => {
      const safeId = c.socketId.replace(/[^a-z0-9]/gi, "");
      return `
        .remote-cursor-${safeId} {
          border-left: 2px solid ${c.color} !important;
          margin-left: -1px;
          pointer-events: none;
          animation: remote-cursor-blink 1.2s ease-in-out infinite;
        }
        .remote-cursor-${safeId}::before {
          content: "${c.name.replace(/"/g, "")}";
          position: absolute;
          top: -20px;
          left: -1px;
          background: ${c.color};
          color: #ffffff;
          font-size: 10px;
          font-weight: 700;
          font-family: 'Inter', sans-serif;
          padding: 1px 6px;
          border-radius: 3px 3px 3px 0;
          white-space: nowrap;
          pointer-events: none;
          z-index: 999;
          line-height: 16px;
        }
      `;
    });

    styleEl.textContent = `
      @keyframes remote-cursor-blink {
        0%, 100% { opacity: 1; }
        50%       { opacity: 0.4; }
      }
      ${rules.join("\n")}
    `;

    return () => { styleEl && (styleEl.textContent = ""); };
  }, [collaborators]);

  // Apply Monaco decorations using the per-user class names
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const decorations = Object.values(collaborators)
      .filter((c) => c.position)
      .map((c) => {
        const safeId = c.socketId.replace(/[^a-z0-9]/gi, "");
        return {
          range: {
            startLineNumber: c.position!.lineNumber,
            startColumn: c.position!.column,
            endLineNumber: c.position!.lineNumber,
            endColumn: c.position!.column + 1,
          },
          options: {
            className: `remote-cursor-${safeId}`,
            stickiness: 1,
            zIndex: 100,
            hoverMessage: { value: `**${c.name}** is editing here` },
          },
        };
      });
    decorationsRef.current = (editor as any).deltaDecorations(
      decorationsRef.current,
      decorations
    );
  }, [collaborators]);

  const handleCodeChange = useCallback((val: string | undefined) => {
    const newCode = val ?? "";
    setCode(newCode);
    setIsSaved(false);
    onCodeChange?.(domain, newCode);
    if (!suppressEmit.current && projectId && socketRef.current) {
      if (changeTimerRef.current) clearTimeout(changeTimerRef.current);
      changeTimerRef.current = setTimeout(() => {
        socketRef.current?.emit("code-change", {
          projectId,
          code: newCode,
          domain,
          filePath: fileKeyRef.current,
        });
      }, 300);
    }
  }, [domain, projectId, onCodeChange]);

  const handleEditorMount: OnMount = (editor) => {
    editorRef.current = editor;
    editor.onDidChangeCursorPosition((e) => {
      if (projectId && socketRef.current) {
        socketRef.current.emit("cursor-move", {
          projectId, domain, position: { lineNumber: e.position.lineNumber, column: e.position.column },
          userId, userName: memberName, color: myColor.current,
        });
      }
    });
  };

  // File selection from the real explorer — reads actual disk content
  const handleFileSelect = async (path: string) => {
    if (!isTauri) return;
    try {
      const content = await readFile(path);
      setCode(content);
      setActiveFilePath(path);
      setActiveFileName(path.split(/[\\/]/).pop() ?? "file");
      setIsSaved(true);
      setSaveError("");
      socketRef.current?.emit("open-file", {
        projectId,
        domain,
        filePath: getWorkspaceFileKey(path, projectRoot, path.split(/[\\/]/).pop() ?? "file"),
      });
    } catch (err) {
      console.error("Failed to read file:", err);
      setSaveError(err instanceof Error ? err.message : "Could not read this file");
    }
  };

  const handleSave = async () => {
    if (isTauri && activeFilePath) {
      try {
        await saveFile(activeFilePath, code);
        setIsSaved(true);
        setSaveError("");
      } catch (err) {
        console.error("Save failed:", err);
      }
    } else if (isTauri && projectRoot) {
      // No file selected yet — create the default domain file
      try {
        const defaultName = `${domain.toLowerCase()}.${getExt(domain)}`;
        const path = await createFile(effectiveProjectId, domain, defaultName, code);
        setActiveFilePath(path);
        setActiveFileName(defaultName);
        setIsSaved(true);
        setSaveError("");
      } catch (err) {
        console.error("Save failed:", err);
        setSaveError(err instanceof Error ? err.message : "Could not save this file");
      }
    } else {
      socketRef.current?.emit("code-change", {
        projectId,
        code,
        domain,
        filePath: fileKeyRef.current,
      });
      setIsSaved(true);
      setSaveError("");
    }
  };

  const detectedLanguage = (() => {
    const ext = activeFileName.split(".").pop()?.toLowerCase() ?? "";
    return EXT_MAP[ext] ?? LANGUAGE_MAP[domain] ?? "typescript";
  })();

  const collabList = Object.values(collaborators);

  return (
    <div
      className="editor-container"
      data-editor-theme={resolvedTheme}
      style={{ display: "flex", flexDirection: "column", height: "100vh", overflow: "hidden" }}
    >
      <div className="editor-topbar">
        <div className="editor-topbar-left">
          <button className="editor-back-btn" onClick={onBack}>←</button>
          <div className="editor-project-info">
            <span className="editor-domain-badge">{domain}</span>
            <span className="editor-member">{memberName}</span>
          </div>
        </div>
        <div className="editor-tabs">
          <div className="editor-tab active" style={{ borderTop: `2px solid ${myColor.current}` }}>
            <span className="tab-dot" />
            {activeFileName}
          </div>
          <button
            type="button"
            onClick={() => { setPaletteQuery(""); setShowPalette(true); }}
            title="Command Palette (Ctrl+Shift+P)"
            style={{
              marginLeft: "12px",
              padding: "4px 14px",
              borderRadius: "6px",
              border: "1px solid #3c3c3c",
              background: "#252526",
              color: "#9ca3af",
              fontSize: "12px",
              cursor: "pointer",
              minWidth: "200px",
              textAlign: "left",
            }}
          >
            🔍 Search or run command (Ctrl+Shift+P)
          </button>
        </div>
        <div className="editor-topbar-right">
          <ThemeToggle />
          <div className="editor-collaborators">
            <div className="collab-avatar" style={{ background: myColor.current }} title={memberName}>
              {memberName[0].toUpperCase()}
            </div>
            {collabList.map((c) => (
              <div key={c.socketId} className="collab-avatar" style={{ background: c.color }} title={c.name}>
                {c.name[0].toUpperCase()}
              </div>
            ))}
            {collabList.length > 0 && <span className="collab-count">{collabList.length + 1} online</span>}
            {collaborationError && <span role="status" className="collab-count">{collaborationError}</span>}
          </div>
          <button className="editor-action-btn save" onClick={handleSave} title={saveError || undefined}>
            {saveError ? "⚠ Save issue" : isSaved ? "✓ Saved" : "💾 Save"}
          </button>
          <AIAssistant
            code={code} domain={domain} allDomainCode={allDomainCode}
            onFixApplied={(fixed) => { setCode(fixed); setIsSaved(false); }}
          />
        </div>
      </div>

      <div className="editor-body" style={{ display: "flex", position: "relative", flex: 1, minHeight: 0, overflow: "hidden" }}>
        {/* VS Code-style Activity Bar */}
        <div
          style={{
            width: "48px",
            background: "#181818",
            borderRight: "1px solid #2b2b2b",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            paddingTop: "8px",
            gap: "8px",
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={() => setShowExplorer((v) => !v)}
            title="Explorer (Ctrl+B)"
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "6px",
              border: "none",
              background: showExplorer ? "rgba(255,255,255,0.1)" : "transparent",
              color: showExplorer ? "#ffffff" : "#858585",
              cursor: "pointer",
              fontSize: "18px",
            }}
          >
            📁
          </button>
          <button
            type="button"
            onClick={() => setShowTerminal((v) => !v)}
            title="Terminal (Ctrl+`)"
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "6px",
              border: "none",
              background: showTerminal ? "rgba(255,255,255,0.1)" : "transparent",
              color: showTerminal ? "#ffffff" : "#858585",
              cursor: "pointer",
              fontSize: "16px",
            }}
          >
            ⌨️
          </button>
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            title="Live Web Preview"
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "6px",
              border: "none",
              background: showPreview ? "rgba(255,255,255,0.1)" : "transparent",
              color: showPreview ? "#ffffff" : "#858585",
              cursor: "pointer",
              fontSize: "16px",
            }}
          >
            👁️
          </button>
          <button
            type="button"
            onClick={() => setShowAI((v) => !v)}
            title="Toggle AI Chat Sidebar"
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "6px",
              border: "none",
              background: showAI ? "rgba(255,255,255,0.1)" : "transparent",
              color: showAI ? "#ffffff" : "#858585",
              cursor: "pointer",
              fontSize: "16px",
            }}
          >
            ✨
          </button>
          {isTauri && projectRoot && (
            <button
              type="button"
              onClick={() => openPath(projectRoot).catch((err) => console.error("Failed to open folder:", err))}
              title={`Open ${projectRoot} in OS`}
              style={{
                width: "36px",
                height: "36px",
                borderRadius: "6px",
                border: "none",
                background: "transparent",
                color: "#858585",
                cursor: "pointer",
                fontSize: "16px",
              }}
            >
              📂
            </button>
          )}
        </div>
        {showExplorer && (isTauri ? (
          <FileExplorer
            projectId={effectiveProjectId}
            domain={domain}
            activeFilePath={activeFilePath}
            onFileSelect={handleFileSelect}
          />
        ) : (
          <div className="file-explorer">
            <div className="file-explorer-header"><span>EXPLORER</span></div>
            <div className="file-explorer-section">
              <p className="file-explorer-empty">File system access requires the DevSpace desktop app. Running in browser preview mode — changes aren't saved to disk.</p>
            </div>
          </div>
        ))}

        {/* Collaborator presence — shows below file explorer */}
        {collabList.length > 0 && (
          <div style={{
            position: "absolute", bottom: 200, left: 0, width: 220,
            background: "#1e1e1e", borderTop: "1px solid #3c3c3c",
            padding: "8px 0",
          }}>
            <p style={{ fontSize: "10px", fontWeight: 700, color: "#858585", letterSpacing: "1px", padding: "0 12px 6px", margin: 0 }}>
              ▾ COLLABORATORS
            </p>
            {collabList.map((c) => (
              <div key={c.socketId} style={{
                display: "flex", alignItems: "center", gap: "8px",
                padding: "4px 12px", fontSize: "12px", color: "#cccccc",
              }}>
                <span style={{
                  width: 8, height: 8, borderRadius: "50%",
                  background: c.color, flexShrink: 0,
                  boxShadow: `0 0 6px ${c.color}88`,
                }} />
                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {c.name}
                </span>
                {c.position && (
                  <span style={{ fontSize: "10px", color: "#6b7280", fontFamily: "monospace" }}>
                    L{c.position.lineNumber}:{c.position.column}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
          <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Editor
              height="100%"
              language={detectedLanguage}
              value={code}
              onChange={handleCodeChange}
              onMount={(editor, monaco) => {
                handleEditorMount(editor, monaco);
                editor.onDidChangeCursorPosition((e) => {
                  setCursorPos({ lineNumber: e.position.lineNumber, column: e.position.column });
                });
              }}
              theme={resolvedTheme === "light" ? "devspace-light" : "vs-dark"}
              beforeMount={(monaco) => {
                monaco.editor.defineTheme("devspace-light", {
                  base: "vs",
                  inherit: true,
                  rules: [],
                  colors: {
                    "editor.background": "#ffffff",
                    "editor.foreground": "#1a1a2e",
                    "editorLineNumber.foreground": "#9ca3af",
                    "editorLineNumber.activeForeground": "#6c63ff",
                    "editor.lineHighlightBackground": "#f0f1f7",
                    "editorCursor.foreground": "#6c63ff",
                    "editor.selectionBackground": "#6c63ff33",
                  },
                });
              }}
              options={{
                fontSize: 14,
                fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
                minimap: { enabled: true },
                lineNumbers: "on",
                roundedSelection: true,
                scrollBeyondLastLine: false,
                automaticLayout: true,
                tabSize: 2,
                wordWrap: "on",
                cursorBlinking: "smooth",
                cursorSmoothCaretAnimation: "on",
                smoothScrolling: true,
                padding: { top: 16 },
                renderLineHighlight: "all",
                bracketPairColorization: { enabled: true },
              }}
            />
            </div>
            {showPreview && (
              <div style={{ width: "42%", borderLeft: "1px solid #3c3c3c", background: "#ffffff", display: "flex", flexDirection: "column" }}>
                <div style={{ height: "28px", background: "#252526", color: "#cccccc", fontSize: "11px", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 10px", borderBottom: "1px solid #3c3c3c" }}>
                  <span>LIVE PREVIEW</span>
                  <button type="button" onClick={() => setShowPreview(false)} style={{ background: "none", border: "none", color: "#9ca3af", cursor: "pointer" }}>✕</button>
                </div>
                <iframe
                  title="DevSpace Live Preview"
                  sandbox="allow-scripts"
                  srcDoc={detectedLanguage === "css" ? `<style>${code}</style><div style="padding:20px;font-family:sans-serif"><h1>CSS Preview</h1><p>Edit CSS to see live styles.</p></div>` : code}
                  style={{ flex: 1, border: "none", width: "100%", background: "#ffffff" }}
                />
              </div>
            )}
          </div>

          {showTerminal && (
            <div style={{ height: "200px", borderTop: "1px solid #3c3c3c", flexShrink: 0 }}>
              {isTauri && projectRoot ? (
                <Terminal cwd={projectRoot} />
              ) : (
                <div className="real-terminal">
                  <div className="real-terminal-body">
                    <div className="real-terminal-line real-terminal-info">
                      Terminal requires the DevSpace desktop app to access your OS shell.
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {showAI && (
          <div style={{ width: "340px", borderLeft: "1px solid #2b2b2b", background: "#181818", display: "flex", flexDirection: "column", flexShrink: 0, overflow: "hidden" }}>
            <AIAssistant
              code={code} domain={domain} allDomainCode={allDomainCode}
              onFixApplied={(fixed) => { setCode(fixed); setIsSaved(false); }}
            />
          </div>
        )}
      </div>

      <div
        className="editor-statusbar"
        style={{
          height: "24px",
          background: "#007acc",
          color: "#ffffff",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 12px",
          fontSize: "12px",
          flexShrink: 0,
          userSelect: "none",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <button
            type="button"
            onClick={() => setShowExplorer((v) => !v)}
            title="Toggle Explorer (Ctrl+B)"
            style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: 0, fontSize: "12px" }}
          >
            {showExplorer ? "▾ Explorer" : "▸ Explorer"}
          </button>
          <button
            type="button"
            onClick={() => setShowTerminal((v) => !v)}
            title="Toggle Terminal (Ctrl+`)"
            style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: 0, fontSize: "12px" }}
          >
            {showTerminal ? "▾ Terminal" : "▸ Terminal"}
          </button>
          {isTauri && projectRoot && (
            <button
              type="button"
              onClick={() => openPath(projectRoot).catch((err) => console.error("Failed to open folder:", err))}
              title={`Open ${projectRoot} in OS File Explorer`}
              style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: 0, fontSize: "12px" }}
            >
              📁 Open in OS
            </button>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <span>Ln {cursorPos.lineNumber}, Col {cursorPos.column}</span>
          <span>UTF-8</span>
          <span style={{ textTransform: "uppercase" }}>{detectedLanguage}</span>
          <span>{isTauri ? "Desktop OS" : "Browser"}</span>
        </div>
      </div>
      {showPalette && (
        <div
          onClick={() => setShowPalette(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.45)",
            display: "flex",
            justifyContent: "center",
            alignItems: "flex-start",
            paddingTop: "64px",
            zIndex: 100,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "480px",
              background: "#252526",
              border: "1px solid #3c3c3c",
              borderRadius: "8px",
              boxShadow: "0 16px 40px rgba(0,0,0,0.6)",
              overflow: "hidden",
            }}
          >
            <input
              autoFocus
              value={paletteQuery}
              onChange={(e) => setPaletteQuery(e.target.value)}
              placeholder="> Type a command..."
              style={{
                width: "100%",
                padding: "10px 14px",
                background: "#3c3c3c",
                border: "none",
                borderBottom: "1px solid #4b4b4b",
                color: "#ffffff",
                fontSize: "13px",
                outline: "none",
              }}
            />
            <div style={{ maxHeight: "260px", overflowY: "auto" }}>
              {[
                { label: "View: Toggle Explorer (Ctrl+B)", action: () => setShowExplorer((v) => !v) },
                { label: "View: Toggle Terminal (Ctrl+`)", action: () => setShowTerminal((v) => !v) },
                { label: "View: Toggle Live Web Preview", action: () => setShowPreview((v) => !v) },
                { label: "View: Toggle AI Chat Sidebar", action: () => setShowAI((v) => !v) },
                { label: "File: Save Active File", action: () => handleSave() },
                ...(isTauri && projectRoot
                  ? [{ label: "OS: Open Project Folder in Explorer", action: () => openPath(projectRoot).catch(() => {}) }]
                  : []),
              ]
                .filter((cmd) => cmd.label.toLowerCase().includes(paletteQuery.toLowerCase()))
                .map((cmd) => (
                  <button
                    key={cmd.label}
                    type="button"
                    onClick={() => {
                      cmd.action();
                      setShowPalette(false);
                    }}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "8px 14px",
                      background: "transparent",
                      border: "none",
                      color: "#cccccc",
                      fontSize: "13px",
                      cursor: "pointer",
                    }}
                  >
                    {cmd.label}
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}