export interface User {
  _id: string;
  username: string;
  email: string;
  avatar?: string;
  role?: string;
  createdAt?: string;
}

export interface Notebook {
  _id: string;
  title: string;
  name?: string;
  parentId?: string | null;
  userId?: string;
  icon?: string;
  color?: string;
  children?: Notebook[];
  noteCount?: number;
  isDefault?: boolean;
  isEncrypted?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Note {
  _id: string;
  title: string;
  content: string;
  excerpt?: string;
  notebookId: string;
  userId: string;
  type?: 'note' | 'folder';
  parentId?: string | null;
  isStarred?: boolean;
  isDeleted?: boolean;
  isEncrypted?: boolean;
  encryptedData?: string;
  backlinkCount?: number;
  outlinkCount?: number;
  childCount?: number;
  contentVersion?: number;
  contentUpdatedAt?: string;
  contentHash?: string;
  clientId?: string | null;
  deletedAt?: string | null;
  tags?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface NoteHistoryItem {
  _id: string;
  noteId: string;
  title: string;
  content?: string;
  saveType?: string;
  version?: number;
  trigger?: string;
  wordCount?: number;
  charCount?: number;
  createdAt: string;
}

export interface CaptchaData {
  svg: string;
  captchaKey: string;
  dataUri?: string;
}

export interface LoginResponseData {
  user: User;
  token: string;
}

export interface RegisterPayload {
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
  verificationCode: string;
}

export interface SendVerifyCodeData {
  verifyCode?: string;
}

export interface StashFile {
  _id: string;
  id?: string;
  userId: string;
  filename: string;
  originalName: string;
  size: number;
  mimetype: string;
  storageType: 'temp' | 'permanent';
  expireAt: string | null;
  url: string;
  createdAt: string;
  updatedAt: string;
  remainingSeconds: number | null;
  relativePath?: string;
  folderName?: string;
  isFolder?: boolean;
}

export interface StashListResponse {
  files: StashFile[];
  tempCount: number;
  permanentCount: number;
}

export interface ApiResponse<T = unknown> {
  code: number;
  message: string;
  data: T;
}
