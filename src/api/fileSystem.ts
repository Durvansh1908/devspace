// src/api/fileSystem.ts
// Real disk operations for project files, scoped to $HOME/devspace-projects/**
// (matches the fs plugin scope set in tauri.conf.json)

import { mkdir, writeTextFile, readTextFile, readDir, remove, rename, exists } from "@tauri-apps/plugin-fs";
import { homeDir, join } from "@tauri-apps/api/path";

export interface FileNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileNode[];
}

async function getProjectRoot(projectId: string, domain: string): Promise<string> {
  const home = await homeDir();
  return join(home, "devspace-projects", projectId, domain);
}

export async function ensureProjectFolder(projectId: string, domain: string): Promise<string> {
  const path = await getProjectRoot(projectId, domain);
  const alreadyExists = await exists(path);
  if (!alreadyExists) {
    await mkdir(path, { recursive: true });
  }
  return path;
}

export async function listFiles(projectId: string, domain: string): Promise<FileNode[]> {
  const root = await ensureProjectFolder(projectId, domain);
  const readTree = async (directory: string): Promise<FileNode[]> => {
    const entries = await readDir(directory);
    const nodes = await Promise.all(entries.map(async (entry) => {
      const name = entry.name ?? "unknown";
      const path = await join(directory, name);
      return {
        name,
        path,
        isDirectory: entry.isDirectory,
        ...(entry.isDirectory ? { children: await readTree(path) } : {}),
      };
    }));
    return nodes.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  };
  return readTree(root);
}

export async function createFile(projectId: string, domain: string, fileName: string, content = ""): Promise<string> {
  validateEntryName(fileName);
  const root = await ensureProjectFolder(projectId, domain);
  const path = await join(root, fileName);
  if (await exists(path)) throw new Error("A file or folder with that name already exists");
  await writeTextFile(path, content);
  return path;
}

export async function createFolder(projectId: string, domain: string, folderName: string): Promise<string> {
  validateEntryName(folderName);
  const root = await ensureProjectFolder(projectId, domain);
  const path = await join(root, folderName);
  if (await exists(path)) throw new Error("A file or folder with that name already exists");
  await mkdir(path, { recursive: true });
  return path;
}

function validateEntryName(name: string) {
  if (!name.trim() || name === "." || name === ".." || /[\\/<>:"|?*\u0000-\u001f]/.test(name)) {
    throw new Error("Use a valid file or folder name without path separators");
  }
}

export async function readFile(path: string): Promise<string> {
  return readTextFile(path);
}

export async function saveFile(path: string, content: string): Promise<void> {
  await writeTextFile(path, content);
}

export async function deleteFile(path: string): Promise<void> {
  await remove(path, { recursive: true });
}

export async function renameFile(oldPath: string, newPath: string): Promise<void> {
  await rename(oldPath, newPath);
}