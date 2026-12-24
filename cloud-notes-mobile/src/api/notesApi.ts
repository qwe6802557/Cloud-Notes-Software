import { Platform } from 'react-native';
import request from './client';
import { ApiResponse, Note, Notebook, NoteHistoryItem } from './types';

// 获取笔记本列表
export const getNotebooks = async (): Promise<ApiResponse<Notebook[]>> => {
  const res: any = await request({
    url: '/notebooks',
    method: 'get',
  });
  const rawData = res?.data;
  const rawList: any[] = Array.isArray(rawData) ? rawData : (rawData?.notebooks || []);
  const list: Notebook[] = rawList.map(item => ({
    ...item,
    title: item.title || item.name || '未命名笔记本',
    name: item.name || item.title || '未命名笔记本',
  }));
  return { ...res, data: list };
};

// 创建笔记本
export const createNotebook = async (data: { title: string; parentId?: string | null; name?: string }): Promise<ApiResponse<Notebook>> => {
  const notebookName = data.name || data.title || '';
  const res: any = await request({
    url: '/notebooks',
    method: 'post',
    data: {
      ...data,
      name: notebookName,
      title: notebookName,
    },
  });
  const rawNb = res?.data?.notebook || res?.data;
  const normalizedNb = rawNb ? {
    ...rawNb,
    title: rawNb.title || rawNb.name || notebookName,
    name: rawNb.name || rawNb.title || notebookName,
  } : rawNb;
  return { ...res, data: normalizedNb };
};

// 获取指定笔记本下的笔记列表
export const getNotebookNotes = async (
  notebookId: string,
  params?: { search?: string; parentId?: string | null; all?: string }
): Promise<ApiResponse<Note[]>> => {
  const res: any = await request({
    url: `/notes/notebook/${notebookId}`,
    method: 'get',
    params,
  });
  const rawData = res?.data;
  const list = Array.isArray(rawData) ? rawData : (rawData?.notes || []);
  return { ...res, data: list };
};

// 获取最近文档（支持全局过滤 type / rootOnly / sort / limit）
export const getRecentNotes = async (params?: {
  page?: number;
  limit?: number;
  type?: 'note' | 'folder';
  rootOnly?: boolean;
  sort?: 'updated' | 'recent';
}): Promise<ApiResponse<Note[]>> => {
  const res: any = await request({
    url: '/notes/recent',
    method: 'get',
    params: params
      ? {
          ...params,
          rootOnly: params.rootOnly ? 'true' : undefined,
        }
      : undefined,
  });
  const rawData = res?.data;
  const list = Array.isArray(rawData) ? rawData : (rawData?.notes || []);
  return { ...res, data: list };
};

// 恢复已删除笔记
export const restoreNote = async (noteId: string): Promise<ApiResponse<Note>> => {
  const res: any = await request({
    url: `/notes/${noteId}/restore`,
    method: 'put',
  });
  return { ...res, data: res?.data?.note || res?.data };
};

// 获取回收站笔记与目录列表
export const getDeletedNotes = async (params?: {
  page?: number;
  limit?: number;
  keyword?: string;
}): Promise<ApiResponse<{ notes: Note[]; total: number }>> => {
  const res: any = await request({
    url: '/notes/deleted',
    method: 'get',
    params,
  });
  const data = res?.data;
  const notes: Note[] = Array.isArray(data?.notes) ? data.notes : [];
  return { ...res, data: { notes, total: Number(data?.total ?? notes.length) } };
};

// 彻底物理删除回收站单篇笔记或目录
export const permanentlyDeleteNote = (noteId: string): Promise<ApiResponse<{ deletedCount: number }>> => {
  return request({
    url: `/notes/${noteId}/permanent`,
    method: 'delete',
  });
};

// 一键清空当前用户回收站
export const emptyTrash = (): Promise<ApiResponse<{ deletedCount: number }>> => {
  return request({
    url: '/notes/trash',
    method: 'delete',
  });
};
export const getStarredNotes = async (params?: {
  page?: number;
  limit?: number;
}): Promise<ApiResponse<Note[]>> => {
  const res: any = await request({
    url: '/notes/starred',
    method: 'get',
    params,
  });
  const rawData = res?.data;
  const list = Array.isArray(rawData) ? rawData : (rawData?.notes || []);
  return { ...res, data: list };
};

// 获取笔记详情
export const getNoteDetail = async (noteId: string): Promise<ApiResponse<Note>> => {
  const res: any = await request({
    url: `/notes/${noteId}`,
    method: 'get',
  });
  return { ...res, data: res?.data?.note || res?.data };
};

// 创建笔记
export const createNote = async (data: {
  title: string;
  content?: string;
  notebookId: string;
  parentId?: string | null;
  type?: 'note' | 'folder';
  isEncrypted?: boolean;
  encryptedData?: string | null;
  clientId?: string;
}): Promise<ApiResponse<Note>> => {
  const res: any = await request({
    url: '/notes',
    method: 'post',
    data,
  });
  return { ...res, data: res?.data?.note || res?.data };
};

// 更新笔记本
export const updateNotebook = async (notebookId: string, data: { title?: string; name?: string; isEncrypted?: boolean }): Promise<ApiResponse<Notebook>> => {
  const res: any = await request({
    url: `/notebooks/${notebookId}`,
    method: 'put',
    data,
  });
  const rawNb = res?.data?.notebook || res?.data;
  const normalizedNb = rawNb ? {
    ...rawNb,
    title: rawNb.title || rawNb.name || data.title || data.name || '未命名笔记本',
    name: rawNb.name || rawNb.title || data.name || data.title || '未命名笔记本',
  } : rawNb;
  return { ...res, data: normalizedNb };
};

// 删除笔记本
export const deleteNotebook = (notebookId: string): Promise<ApiResponse<any>> => {
  return request({
    url: `/notebooks/${notebookId}`,
    method: 'delete',
  });
};

export const updateNote = async (
  noteId: string,
  data: {
    title?: string;
    content?: string;
    isEncrypted?: boolean;
    encryptedData?: string | null;
    expectedVersion?: number;
    force?: boolean;
    saveType?: 'manual' | 'auto' | 'rollback' | 'conflict';
  }
): Promise<ApiResponse<Note>> => {
  const res: any = await request({
    url: `/notes/${noteId}`,
    method: 'put',
    data,
  });
  return { ...res, data: res?.data?.note || res?.data };
};

// 更新笔记收藏状态
export const updateNoteStarred = async (noteId: string, isStarred: boolean): Promise<ApiResponse<Note>> => {
  const res: any = await request({
    url: `/notes/${noteId}/starred`,
    method: 'put',
    data: { isStarred },
  });
  return { ...res, data: res?.data?.note || res?.data };
};



// 删除笔记
export const deleteNote = (noteId: string): Promise<ApiResponse<any>> => {
  return request({
    url: `/notes/${noteId}`,
    method: 'delete',
  });
};

// 移动端/Web端相册或拍照上传笔记插图
export const uploadNoteImage = async (
  fileOrAsset: any
): Promise<ApiResponse<{ url: string; filename: string }>> => {
  const formData = new FormData();

  if (Platform.OS === 'web') {
    let fileToAppend: any = null;
    let filename = 'mobile_img.jpg';

    if (typeof fileOrAsset === 'string') {
      filename = fileOrAsset.split('/').pop()?.split('?')[0] || `img_${Date.now()}.jpg`;
      const res = await fetch(fileOrAsset);
      const blob = await res.blob();
      fileToAppend = new File([blob], filename, { type: blob.type || 'image/jpeg' });
    } else if (fileOrAsset && fileOrAsset.file instanceof File) {
      fileToAppend = fileOrAsset.file;
      filename = fileOrAsset.fileName || fileOrAsset.file.name || `img_${Date.now()}.jpg`;
    } else if (fileOrAsset && fileOrAsset.uri) {
      filename = fileOrAsset.fileName || fileOrAsset.uri.split('/').pop()?.split('?')[0] || `img_${Date.now()}.jpg`;
      const res = await fetch(fileOrAsset.uri);
      const blob = await res.blob();
      const mime = fileOrAsset.mimeType || fileOrAsset.type || blob.type || 'image/jpeg';
      fileToAppend = new File([blob], filename, { type: mime });
    } else if (fileOrAsset instanceof Blob) {
      filename = (fileOrAsset as any).name || `img_${Date.now()}.jpg`;
      fileToAppend = fileOrAsset;
    }

    if (fileToAppend) {
      formData.append('image', fileToAppend, filename);
    }
  } else {
    const fileUri = typeof fileOrAsset === 'string' ? fileOrAsset : fileOrAsset.uri || '';
    const filename = (typeof fileOrAsset !== 'string' && fileOrAsset.fileName)
      ? fileOrAsset.fileName
      : (fileUri.split('/').pop()?.split('?')[0] || `mobile_img_${Date.now()}.jpg`);
    const match = /\.(\w+)$/.exec(filename);
    const type = (typeof fileOrAsset !== 'string' && (fileOrAsset.mimeType || fileOrAsset.type))
      ? (fileOrAsset.mimeType || fileOrAsset.type)
      : (match ? `image/${match[1]}` : 'image/jpeg');

    formData.append('image', {
      uri: fileUri,
      name: filename,
      type,
    } as any);
  }

  return request({
    url: '/uploads/notes',
    method: 'post',
    data: formData,
    headers: Platform.OS === 'web' ? undefined : {
      'Content-Type': 'multipart/form-data',
    },
  });
};

// 获取笔记历史版本列表
export const getNoteHistories = (noteId: string): Promise<ApiResponse<{ histories: NoteHistoryItem[] }>> => {
  return request({
    url: `/notes/${noteId}/histories`,
    method: 'get',
  });
};

// 获取单个历史版本详情
export const getNoteHistoryDetail = (noteId: string, historyId: string): Promise<ApiResponse<{ history: NoteHistoryItem }>> => {
  return request({
    url: `/notes/${noteId}/histories/${historyId}`,
    method: 'get',
  });
};

// 回滚至指定历史版本
export const rollbackNoteHistory = (noteId: string, historyId: string): Promise<ApiResponse<{ note: Note }>> => {
  return request({
    url: `/notes/${noteId}/histories/${historyId}/rollback`,
    method: 'post',
  });
};

// 获取单篇笔记的反向链接 (Backlinks)
export const getNoteBacklinks = (noteId: string): Promise<ApiResponse<{ backlinks: any[]; unresolvedBacklinks?: any[]; unresolvedMentions?: any[]; totalCount?: number }>> => {
  return request({
    url: `/notes/${noteId}/backlinks`,
    method: 'get',
  });
};

// 联想笔记双链候选项
export const suggestNoteLinks = (keyword: string): Promise<ApiResponse<{ suggestions: any[] }>> => {
  return request({
    url: '/notes/suggest-links',
    method: 'get',
    params: { keyword },
  });
};

// 获取用户全量或局部知识网络图谱
export const getKnowledgeGraph = (params?: {
  focusNoteId?: string;
  notebookId?: string;
  depth?: number;
}): Promise<ApiResponse<{
  nodes: {
    id: string;
    title: string;
    notebookId: string;
    notebookName: string;
    notebookColor: string;
    totalDegree?: number;
  }[];
  links: {
    source: string;
    target: string;
  }[];
  notebooks: {
    id: string;
    name: string;
    color: string;
  }[];
  isLocal?: boolean;
  focusId?: string;
}>> => {
  return request({
    url: '/notes/graph',
    method: 'get',
    params,
  });
};

// 获取知识库轻量词典（供 Ghost Link 主动概念感知毫秒级离线匹配）
export const getNoteDictionary = (): Promise<ApiResponse<{ dictionary: { _id: string; title: string; notebookName?: string }[] }>> => {
  return request({
    url: '/notes/dictionary',
    method: 'get',
  });
};

// 同步离线全库轻量索引（供 Local-First 离线即时倒排索引构建）
export interface NoteIndexItem {
  id: string;
  title: string;
  snippet: string;
  notebookId: string;
  notebookName: string;
  notebookColor: string;
  updatedAt: string;
  createdAt?: string;
  isStarred?: boolean;
}

export const syncNoteIndex = (params?: { since?: string }): Promise<ApiResponse<{ items: NoteIndexItem[]; serverTime: string }>> => {
  return request({
    url: '/notes/index-sync',
    method: 'get',
    params,
  });
};

export interface DeltaSyncCursor {
  since: string;
  cursorId: string;
}

export interface DeltaSyncResponse {
  items: Note[];
  notebooks: Notebook[];
  nextCursor: DeltaSyncCursor | null;
  hasMore: boolean;
  serverTime: string;
}

// 增量同步变更笔记与删除墓碑（支持游标分页与版本对账）
export const deltaSyncNotes = (params?: {
  since?: string;
  cursorId?: string;
  limit?: number;
  includeContent?: boolean | 'true' | 'false';
}): Promise<ApiResponse<DeltaSyncResponse>> => {
  return request({
    url: '/notes/delta-sync',
    method: 'get',
    params,
  });
};

export interface DestinationFolder {
  id: string;
  title: string;
  parentId: string | null;
  notebookId: string;
  children: DestinationFolder[];
}

export interface TargetDestination {
  id: string;
  name: string;
  isDefault: boolean;
  folders: DestinationFolder[];
}

// 获取全量可移动目标位置（笔记本与文件夹树）
export const getTargetDestinations = async (): Promise<ApiResponse<{ destinations: TargetDestination[] }>> => {
  const res: any = await request({
    url: '/notes/target-destinations',
    method: 'get',
  });
  return res;
};

// 移动笔记或目录到目标父级（支持跨笔记本）
export const moveNote = async (
  noteId: string,
  data: {
    targetParentId?: string | null;
    notebookId?: string;
    orderedSiblingIds?: string[];
  }
): Promise<ApiResponse<{ note: Note; targetNotebookId?: string }>> => {
  const res: any = await request({
    url: `/notes/${noteId}/move`,
    method: 'put',
    data,
  });
  return res;
};


