import { getDb } from '../db';
import type { SharedFolder, FolderPermission } from '../../../shared/types';

interface SharedFolderRow {
  id: string;
  path: string;
  label: string;
  permissions: string;
  session_ids: string;
  created_at: number;
}

function rowToFolder(row: SharedFolderRow): SharedFolder {
  return {
    id: row.id,
    path: row.path,
    label: row.label,
    permissions: row.permissions as FolderPermission,
    sessionIds: JSON.parse(row.session_ids),
    createdAt: row.created_at,
  };
}

export class SharedFolderRepository {
  findAll(): SharedFolder[] {
    const rows = getDb()
      .prepare('SELECT * FROM shared_folders ORDER BY created_at DESC')
      .all() as SharedFolderRow[];
    return rows.map(rowToFolder);
  }

  findById(id: string): SharedFolder | null {
    const row = getDb()
      .prepare('SELECT * FROM shared_folders WHERE id = ?')
      .get(id) as SharedFolderRow | undefined;
    return row ? rowToFolder(row) : null;
  }

  findByPath(path: string): SharedFolder | null {
    const row = getDb()
      .prepare('SELECT * FROM shared_folders WHERE path = ?')
      .get(path) as SharedFolderRow | undefined;
    return row ? rowToFolder(row) : null;
  }

  insert(folder: SharedFolder): SharedFolder {
    getDb().prepare(`
      INSERT INTO shared_folders (id, path, label, permissions, session_ids, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      folder.id,
      folder.path,
      folder.label,
      folder.permissions,
      JSON.stringify(folder.sessionIds),
      folder.createdAt,
    );
    return folder;
  }

  update(id: string, updates: Partial<Pick<SharedFolder, 'label' | 'permissions' | 'sessionIds'>>): void {
    if (updates.label !== undefined) {
      getDb().prepare('UPDATE shared_folders SET label = ? WHERE id = ?').run(updates.label, id);
    }
    if (updates.permissions !== undefined) {
      getDb().prepare('UPDATE shared_folders SET permissions = ? WHERE id = ?').run(updates.permissions, id);
    }
    if (updates.sessionIds !== undefined) {
      getDb()
        .prepare('UPDATE shared_folders SET session_ids = ? WHERE id = ?')
        .run(JSON.stringify(updates.sessionIds), id);
    }
  }

  delete(id: string): void {
    getDb().prepare('DELETE FROM shared_folders WHERE id = ?').run(id);
  }
}

export const sharedFolderRepo = new SharedFolderRepository();
