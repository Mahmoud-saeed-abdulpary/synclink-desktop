import fs from 'fs';
import path from 'path';
import { v4 as uuid } from 'uuid';
import { sharedFolderRepo } from '../database/repositories/shared-folder.repo';
import { permissionEngine } from '../permissions/permission.engine';
import { now } from '../database/db';
import type { SharedFolder, FolderPermission } from '../../shared/types';

export interface FileEntry {
  name: string;
  path: string;           // relative to shared folder root
  absolutePath: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
  mimeType: string;
}

class SharedFilesService {
  // ── Folder Management ─────────────────────────────────

  addFolder(folderPath: string, label: string, permissions: FolderPermission): SharedFolder {
    if (!fs.existsSync(folderPath)) {
      throw new Error(`Path does not exist: ${folderPath}`);
    }

    const existing = sharedFolderRepo.findByPath(folderPath);
    if (existing) throw new Error('Folder already shared');

    const folder: SharedFolder = {
      id: uuid(),
      path: folderPath,
      label: label || path.basename(folderPath),
      permissions,
      sessionIds: [],
      createdAt: now(),
    };

    return sharedFolderRepo.insert(folder);
  }

  removeFolder(id: string): void {
    sharedFolderRepo.delete(id);
  }

  updateFolder(id: string, updates: Partial<Pick<SharedFolder, 'label' | 'permissions' | 'sessionIds'>>): void {
    sharedFolderRepo.update(id, updates);
  }

  listFolders(): SharedFolder[] {
    return sharedFolderRepo.findAll();
  }

  // ── File Browsing (from mobile) ───────────────────────

  listDirectory(sessionId: string, sharedFolderId: string, subPath = ''): FileEntry[] {
    permissionEngine.assert(sessionId, 'browse');

    const folder = sharedFolderRepo.findById(sharedFolderId);
    if (!folder) throw new Error('Shared folder not found');

    // Check folder is accessible for this session
    if (folder.sessionIds.length > 0 && !folder.sessionIds.includes(sessionId)) {
      throw Object.assign(new Error('This folder is not accessible to your session'), { status: 403 });
    }

    // Sanitize subPath — prevent path traversal
    const safeSub = this.sanitizePath(subPath);
    const absoluteDir = path.join(folder.path, safeSub);

    // Ensure we're still within the shared root
    if (!absoluteDir.startsWith(folder.path)) {
      throw Object.assign(new Error('Path traversal not allowed'), { status: 403 });
    }

    if (!fs.existsSync(absoluteDir)) throw new Error('Directory not found');

    const entries = fs.readdirSync(absoluteDir, { withFileTypes: true });

    return entries
      .filter((e) => !e.name.startsWith('.'))    // hide hidden files
      .map((e) => {
        const abs = path.join(absoluteDir, e.name);
        const rel = path.join(safeSub, e.name);
        let size = 0;
        let modifiedAt = 0;

        try {
          const stat = fs.statSync(abs);
          size = stat.isFile() ? stat.size : 0;
          modifiedAt = stat.mtimeMs;
        } catch {
          // file may have disappeared
        }

        return {
          name: e.name,
          path: rel,
          absolutePath: abs,
          isDirectory: e.isDirectory(),
          size,
          modifiedAt,
          mimeType: e.isDirectory() ? 'inode/directory' : this.guessMime(e.name),
        } satisfies FileEntry;
      })
      .sort((a, b) => {
        // Directories first, then alphabetical
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }

  resolveFileForDownload(
    sessionId: string,
    sharedFolderId: string,
    relativePath: string,
  ): string {
    permissionEngine.assert(sessionId, 'download');

    const folder = sharedFolderRepo.findById(sharedFolderId);
    if (!folder) throw new Error('Shared folder not found');

    const safePath = this.sanitizePath(relativePath);
    const absolutePath = path.join(folder.path, safePath);

    if (!absolutePath.startsWith(folder.path)) {
      throw Object.assign(new Error('Path traversal not allowed'), { status: 403 });
    }

    if (!fs.existsSync(absolutePath)) throw new Error('File not found');
    if (fs.statSync(absolutePath).isDirectory()) throw new Error('Cannot download a directory');

    return absolutePath;
  }

  resolveUploadTarget(sessionId: string, fileName: string): string {
    permissionEngine.assert(sessionId, 'upload');

    const { sessionRepo } = require('../database/repositories/session.repo');
    const session = sessionRepo.findById(sessionId);
    if (!session) throw new Error('Session not found');

    const dir = session.savePath;
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, this.sanitizeFileName(fileName));
  }

  // ── Helpers ───────────────────────────────────────────

  private sanitizePath(rawPath: string): string {
    // Remove leading slashes, normalize, strip '..'
    const normalized = path.normalize(rawPath).replace(/^(\.\.\/|\/)+/, '');
    // Double-check no '..' remains
    if (normalized.includes('..')) return '';
    return normalized;
  }

  private sanitizeFileName(name: string): string {
    return path.basename(name).replace(/[/\\:*?"<>|]/g, '_');
  }

  private guessMime(filename: string): string {
    const ext = path.extname(filename).toLowerCase();
    const map: Record<string, string> = {
      '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
      '.png': 'image/png', '.gif': 'image/gif',
      '.webp': 'image/webp', '.svg': 'image/svg+xml',
      '.mp4': 'video/mp4', '.mov': 'video/quicktime',
      '.webm': 'video/webm', '.avi': 'video/x-msvideo',
      '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
      '.pdf': 'application/pdf',
      '.zip': 'application/zip', '.tar': 'application/x-tar',
      '.gz': 'application/gzip',
      '.txt': 'text/plain', '.md': 'text/markdown',
      '.json': 'application/json',
      '.doc': 'application/msword',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.xls': 'application/vnd.ms-excel',
      '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
    return map[ext] ?? 'application/octet-stream';
  }
}

export const sharedFilesService = new SharedFilesService();
