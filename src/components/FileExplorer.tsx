// src/components/FileExplorer.tsx
import { useState, useEffect, useCallback, type ReactNode } from "react";
import {
  listFiles, createFile, createFolder, deleteFile, renameFile, ensureProjectFolder, FileNode,
} from "../api/fileSystem";
import { openPath } from "@tauri-apps/plugin-opener";

interface FileExplorerProps {
  projectId: string;
  domain: string;
  activeFilePath: string | null;
  onFileSelect: (path: string) => void;
}

export default function FileExplorer({ projectId, domain, activeFilePath, onFileSelect }: FileExplorerProps) {
  const [files, setFiles] = useState<FileNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState<"file" | "folder" | null>(null);
  const [newName, setNewName] = useState("");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; path: string } | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const f = await listFiles(projectId, domain);
      setFiles(f);
    } catch (err) {
      console.error("Failed to list files:", err);
      setError(err instanceof Error ? err.message : "Could not read project files");
    } finally {
      setLoading(false);
    }
  }, [projectId, domain]);

  useEffect(() => { refresh(); }, [refresh]);

  const handleCreate = async () => {
    if (!creating) return;
    if (!newName.trim()) { setCreating(null); return; }
    const type = creating;
    setCreating(null);
    try {
      if (type === "file") await createFile(projectId, domain, newName.trim());
      else await createFolder(projectId, domain, newName.trim());
      setNewName("");
      await refresh();
    } catch (err) {
      console.error("Create failed:", err);
      setError(err instanceof Error ? err.message : "Could not create file or folder");
    }
  };

  const handleRename = async (oldPath: string) => {
    if (!renameValue.trim()) { setRenamingPath(null); return; }
    const separatorIndex = Math.max(oldPath.lastIndexOf("/"), oldPath.lastIndexOf("\\"));
    const dir = oldPath.substring(0, separatorIndex);
    const nextName = renameValue.trim();
    if (/[\\/<>:"|?*\u0000-\u001f]/.test(nextName) || nextName === "." || nextName === "..") {
      setError("Use a valid file or folder name without path separators");
      return;
    }
    const newPath = `${dir}${oldPath[separatorIndex] ?? "\\"}${nextName}`;
    try {
      await renameFile(oldPath, newPath);
      setRenamingPath(null);
      await refresh();
    } catch (err) {
      console.error("Rename failed:", err);
      setError(err instanceof Error ? err.message : "Could not rename file");
    }
  };

  const handleDelete = async (path: string) => {
    try {
      await deleteFile(path);
      setContextMenu(null);
      await refresh();
    } catch (err) {
      console.error("Delete failed:", err);
      setError(err instanceof Error ? err.message : "Could not delete file");
    }
  };

  const handleOpenInSystem = async () => {
    try {
      await openPath(await ensureProjectFolder(projectId, domain));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open this workspace in the system file manager");
    }
  };

  const getFileIcon = (name: string) => {
    const ext = name.split(".").pop()?.toLowerCase();
    const map: Record<string, string> = {
      tsx: "⚛️", ts: "🔷", js: "💛", jsx: "⚛️", json: "📋",
      css: "🎨", html: "🌐", md: "📝", sql: "🗄️", yml: "⚙️", yaml: "⚙️",
    };
    return map[ext ?? ""] ?? "📄";
  };

  const renderNode = (file: FileNode, depth = 0): ReactNode => (
    <div key={file.path}>
      {renamingPath === file.path ? (
        <input
          autoFocus
          className="file-explorer-rename-input"
          style={{ marginLeft: `${depth * 14}px` }}
          value={renameValue}
          onChange={(event) => setRenameValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void handleRename(file.path);
            if (event.key === "Escape") setRenamingPath(null);
          }}
          onClick={(event) => event.stopPropagation()}
        />
      ) : (
        <div
          className={`editor-file ${activeFilePath === file.path ? "active" : ""}`}
          style={{ paddingLeft: `${12 + depth * 14}px` }}
          onClick={() => !file.isDirectory && onFileSelect(file.path)}
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setContextMenu({ x: event.clientX, y: event.clientY, path: file.path });
          }}
        >
          <span>{file.isDirectory ? "📁" : getFileIcon(file.name)}</span> {file.name}
        </div>
      )}
      {file.children?.map((child) => renderNode(child, depth + 1))}
    </div>
  );

  return (
    <div className="file-explorer" onClick={() => setContextMenu(null)}>
      <div className="file-explorer-header">
        <span>EXPLORER</span>
        <div className="file-explorer-actions">
          <button title="New File" onClick={() => { setCreating("file"); setNewName(""); }}>📄+</button>
          <button title="New Folder" onClick={() => { setCreating("folder"); setNewName(""); }}>📁+</button>
          <button title="Open in system file manager" onClick={() => void handleOpenInSystem()}>↗</button>
          <button title="Refresh" onClick={refresh}>↻</button>
        </div>
      </div>

      <div className="file-explorer-section">
        <p className="file-explorer-label">▾ {domain.toUpperCase()}</p>

        {loading && <div className="file-explorer-loading">Loading...</div>}

        {creating && (
          <div className="file-explorer-new-row">
            <span>{creating === "file" ? "📄" : "📁"}</span>
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleCreate(); if (e.key === "Escape") setCreating(null); }}
              placeholder={creating === "file" ? "filename.tsx" : "folder-name"}
            />
          </div>
        )}

        {!loading && files.length === 0 && !creating && (
          <p className="file-explorer-empty">No files yet — create one above</p>
        )}
        {error && <p role="alert" className="file-explorer-empty">{error}</p>}

        {files.map((file) => renderNode(file))}
      </div>

      {contextMenu && (
        <div className="file-context-menu" style={{ top: contextMenu.y, left: contextMenu.x }} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => { setRenamingPath(contextMenu.path); setRenameValue(contextMenu.path.split(/[\\/]/).pop() ?? ""); setContextMenu(null); }}>
            ✏️ Rename
          </button>
          <button onClick={() => handleDelete(contextMenu.path)} className="file-context-danger">
            🗑️ Delete
          </button>
        </div>
      )}
    </div>
  );
}