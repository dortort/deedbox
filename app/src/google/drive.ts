import type { Http } from './http.ts';

export interface DriveUser {
  displayName: string;
  permissionId: string;
  emailAddress?: string;
  photoLink?: string;
}

export interface About {
  user: DriveUser;
  /** Byte counts are decimal strings, as Drive sends them. No limit means unlimited storage. */
  storageQuota: {
    limit?: string;
    usage: string;
    usageInDrive?: string;
    usageInDriveTrash?: string;
  };
  canCreateDrives: boolean;
}

export interface Capabilities {
  canEdit: boolean;
  canTrash: boolean;
  canDelete: boolean;
  canShare: boolean;
  canAddChildren: boolean;
}

export interface DriveItem {
  id: string;
  name: string;
  originalFilename?: string;
  mimeType: string;
  parents?: string[];
  appProperties?: Record<string, string>;
  size?: string;
  md5Checksum?: string;
  sha256Checksum?: string;
  headRevisionId?: string;
  createdTime: string;
  modifiedTime: string;
  trashed: boolean;
  ownedByMe?: boolean;
  owners?: DriveUser[];
  lastModifyingUser?: DriveUser;
  driveId?: string;
  webViewLink?: string;
  thumbnailLink?: string;
  shortcutDetails?: { targetId: string; targetMimeType: string };
  capabilities: Capabilities;
  permissionIds?: string[];
  hasAugmentedPermissions?: boolean;
  inheritedPermissionsDisabled?: boolean;
}

export const ITEM_FIELDS =
  'id,name,originalFilename,mimeType,parents,appProperties,size,md5Checksum,sha256Checksum,' +
  'headRevisionId,createdTime,modifiedTime,trashed,ownedByMe,owners,lastModifyingUser,driveId,' +
  'webViewLink,thumbnailLink,shortcutDetails,' +
  'capabilities(canEdit,canTrash,canDelete,canShare,canAddChildren),' +
  'permissionIds,hasAugmentedPermissions,inheritedPermissionsDisabled';

export interface NewItem {
  id?: string;
  name: string;
  parents: string[];
  mimeType?: string;
  originalFilename?: string;
  appProperties?: Record<string, string>;
}

export interface ItemUpdate {
  name?: string;
  appProperties?: Record<string, string | null>;
  trashed?: boolean;
  addParents?: string[];
  removeParents?: string[];
}

export interface Change {
  fileId: string;
  removed: boolean;
  file?: DriveItem;
}

export interface Revision {
  id: string;
  modifiedTime: string;
  keepForever: boolean;
  lastModifyingUser?: { displayName: string; permissionId: string };
}

export interface Permission {
  id: string;
  type: 'user' | 'group' | 'domain' | 'anyone';
  role: string;
  emailAddress?: string;
  displayName?: string;
  expirationTime?: string;
  inherited: boolean;
}

export interface NewPermission {
  type: 'user' | 'anyone';
  role: 'reader' | 'writer' | 'fileOrganizer';
  emailAddress?: string;
  emailMessage?: string;
  notify?: boolean;
  expirationTime?: string;
}

export interface PermissionUpdate {
  role?: string;
  expirationTime?: string | null;
}

export interface Drive {
  about(): Promise<About>;
  setResourceKeys(keys: ReadonlyMap<string, string>): void;
  get(id: string): Promise<DriveItem>;
  list(
    q: string,
    opts?: { driveId?: string; space?: 'drive' | 'appDataFolder'; orderBy?: string },
  ): AsyncIterable<DriveItem>;
  ids(count: number, space?: 'drive' | 'appDataFolder'): Promise<string[]>;
  createFolder(m: NewItem): Promise<DriveItem>;
  createText(m: NewItem, text: string): Promise<DriveItem>;
  replaceText(id: string, text: string, mimeType: string): Promise<DriveItem>;
  update(id: string, m: ItemUpdate): Promise<DriveItem>;
  copy(id: string, m: NewItem): Promise<DriveItem>;
  createShortcut(m: NewItem, targetId: string): Promise<DriveItem>;
  delete(id: string): Promise<void>;
  content(id: string, opts?: { revisionId?: string; signal?: AbortSignal }): Promise<Blob>;
  startPageToken(driveId?: string): Promise<string>;
  changes(
    token: string,
    driveId?: string,
  ): Promise<{ changes: Change[]; next?: string; newStart?: string }>;
  revisions(id: string): Promise<Revision[]>;
  keepRevision(id: string, revisionId: string, keep: boolean): Promise<void>;
  deleteRevision(id: string, revisionId: string): Promise<void>;
  permissions: {
    list(id: string): Promise<Permission[]>;
    create(id: string, p: NewPermission): Promise<Permission>;
    update(id: string, permissionId: string, p: PermissionUpdate): Promise<Permission>;
    delete(id: string, permissionId: string): Promise<void>;
  };
}

export function createDrive(http: Http): Drive {
  throw new Error('not implemented');
}
