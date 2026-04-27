import { sessionRepo } from '../database/repositories/session.repo';
import type { SessionPermissions, DirectionMode } from '../../shared/types';

export type PermissionCheck =
  | 'browse'
  | 'upload'
  | 'download'
  | 'delete'
  | 'rename'
  | 'overwrite'
  | 'folder_browse'
  | 'media_preview';

export interface PermissionResult {
  allowed: boolean;
  reason?: string;
}

export class PermissionEngine {
  /**
   * Central check — call this before any file operation.
   * Throws if session not found; returns PermissionResult otherwise.
   */
  check(sessionId: string, operation: PermissionCheck): PermissionResult {
    const session = sessionRepo.findById(sessionId);
    if (!session) {
      return { allowed: false, reason: 'Session not found' };
    }

    if (session.status === 'blocked') {
      return { allowed: false, reason: 'Session is blocked' };
    }

    if (session.status === 'ended') {
      return { allowed: false, reason: 'Session has ended' };
    }

    if (session.status === 'paused') {
      return { allowed: false, reason: 'Session is paused' };
    }

    return this.checkPermissions(session.permissions, operation);
  }

  checkPermissions(perms: SessionPermissions, operation: PermissionCheck): PermissionResult {
    switch (operation) {
      case 'browse':
        return perms.allowRemoteBrowsing
          ? { allowed: true }
          : { allowed: false, reason: 'Remote browsing not permitted' };

      case 'upload':
        if (!this.canMobileSendToPC(perms.direction)) {
          return { allowed: false, reason: 'Upload direction not permitted' };
        }
        return perms.allowUploadToPC
          ? { allowed: true }
          : { allowed: false, reason: 'Upload to PC not permitted' };

      case 'download':
        if (!this.canPCSendToMobile(perms.direction)) {
          return { allowed: false, reason: 'Download direction not permitted' };
        }
        return perms.allowDownloadFromPC
          ? { allowed: true }
          : { allowed: false, reason: 'Download from PC not permitted' };

      case 'delete':
        return perms.allowDelete
          ? { allowed: true }
          : { allowed: false, reason: 'Delete not permitted' };

      case 'rename':
        return perms.allowRename
          ? { allowed: true }
          : { allowed: false, reason: 'Rename not permitted' };

      case 'overwrite':
        return perms.allowOverwrite
          ? { allowed: true }
          : { allowed: false, reason: 'Overwrite not permitted — file already exists' };

      case 'folder_browse':
        return perms.allowFolderBrowsing
          ? { allowed: true }
          : { allowed: false, reason: 'Folder browsing not permitted' };

      case 'media_preview':
        return perms.allowMediaPreview
          ? { allowed: true }
          : { allowed: false, reason: 'Media preview not permitted' };

      default:
        return { allowed: false, reason: 'Unknown operation' };
    }
  }

  requiresApproval(sessionId: string): boolean {
    const session = sessionRepo.findById(sessionId);
    return session?.permissions.requireApprovalBeforeReceive ?? false;
  }

  private canMobileSendToPC(direction: DirectionMode): boolean {
    return direction === 'bidirectional' || direction === 'mobile_to_pc';
  }

  private canPCSendToMobile(direction: DirectionMode): boolean {
    return direction === 'bidirectional' || direction === 'pc_to_mobile';
  }

  /**
   * Assert — throws an HTTP-style error if not permitted.
   * Use in route handlers.
   */
  assert(sessionId: string, operation: PermissionCheck): void {
    const result = this.check(sessionId, operation);
    if (!result.allowed) {
      const error = new Error(result.reason ?? 'Permission denied') as Error & { status: number };
      error.status = 403;
      throw error;
    }
  }
}

export const permissionEngine = new PermissionEngine();
