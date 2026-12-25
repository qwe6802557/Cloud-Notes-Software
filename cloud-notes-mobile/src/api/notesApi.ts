import { AxiosRequestConfig } from 'axios';
import { Platform } from 'react-native';
import request from './client';
import { ApiResponse, Note, Notebook, NoteHistoryItem } from './types';

function callApi<T = unknown>(config: AxiosRequestConfig): Promise<ApiResponse<T>> {
  return request(config) as unknown as Promise<ApiResponse<T>>;
}

export interface NoteBacklinkRecord {
  _id: string;
  title: string;
  snippet?: string;
  contextSnippet?: string;
  notebook?: { name?: string; color?: string };
  notebookId?: { name?: string; color?: string } | string;
}

export interface NoteLinkSuggestion {
  _id: string;
  id?: string;
  title: string;
  notebookId?: string | { name?: string; color?: string };
  updatedAt?: string;
}

export interface ImageUploadAsset {
  uri?: string;
  file?: File;
  fileName?: string | null;
  mimeType?: string | null;
  type?: string | null;
}

// 获取笔记本列表
export const getNotebooks = async (): Promise<ApiResponse<Notebook[]>> => {
  const res = await callApi<Notebook[] | { notebooks?: Notebook[] }>({
    url: '/notebooks',
    method: 'get',
  });
  const rawData = res?.data;
  const rawList: Notebook[] = Array.isArray(rawData) ? rawData : rawData?.notebooks || [];
  const list: Notebook[] = rawList.map(item => ({
    ...item,
    title: item.title || item.name || '未命名笔记本',
    name: item.name || item.title || '未命名笔记本',
  }));
  return { ...res, data: list };
};

// 创建笔记本
export const createNotebook = async (data: {
  title: string;
  parentId?: string | null;
  name?: string;
}): Promise<ApiResponse<Notebook>> => {
  const notebookName = data.name || data.title || '';
  const res = await callApi<Notebook | { notebook?: Notebook }>({
    url: '/notebooks',
    method: 'post',
    data: {
      ...data,
      name: notebookName,
      title: notebookName,
    },
  });
  const rawPayload = res?.data as { notebook?: Notebook } | Notebook | undefined;
  const rawNb =
    rawPayload && 'notebook' in rawPayload && rawPayload.notebook
      ? rawPayload.notebook
      : (rawPayload as Notebook | undefined);
  const normalizedNb = rawNb
    ? {
        ...rawNb,
        title: rawNb.title || rawNb.name || notebookName,
        name: rawNb.name || rawNb.title || notebookName,
      }
    : (rawNb as unknown as Notebook);
  return { ...res, data: normalizedNb };
};

// 获取指定笔记本下的笔记列表
export const getNotebookNotes = async (
  notebookId: string,
  params?: { search?: string; parentId?: string | null; all?: string }
): Promise<ApiResponse<Note[]>> => {
  const res = await callApi<Note[] | { notes?: Note[] }>({
    url: `/notes/notebook/${notebookId}`,
    method: 'get',
    params,
  });
  const rawData = res?.data;
  const list = Array.isArray(rawData) ? rawData : rawData?.notes || [];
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
  const res = await callApi<Note[] | { notes?: Note[] }>({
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
  const list = Array.isArray(rawData) ? rawData : rawData?.notes || [];
  return { ...res, data: list };
};

function unwrapNotePayload(payload: Note | { note?: Note } | undefined): Note {
  if (payload && 'note' in payload && payload.note) {
    return payload.note;
  }
  return payload as Note;
}

// 恢复已删除笔记
export const restoreNote = async (noteId: string): Promise<ApiResponse<Note>> => {
  const res = await callApi<Note | { note?: Note }>({
    url: `/notes/${noteId}/restore`,
    method: 'put',
  });
  return { ...res, data: unwrapNotePayload(res?.data) };
};

// 获取回收站笔记与目录列表
export const getDeletedNotes = async (params?: {
  page?: number;
  limit?: number;
  keyword?: string;
}): Promise<ApiResponse<{ notes: Note[]; total: number }>> => {
  const res = await callApi<{ notes?: Note[]; total?: number }>({
    url: '/notes/deleted',
    method: 'get',
    params,
  });
  const data = res?.data;
  const notes: Note[] = Array.isArray(data?.notes) ? data.notes : [];
  return { ...res, data: { notes, total: Number(data?.total ?? notes.length) } };
};

// 彻底物理删除回收站单篇笔记或目录
export const permanentlyDeleteNote = (
  noteId: string
): Promise<ApiResponse<{ deletedCount: number }>> => {
  return callApi({
    url: `/notes/${noteId}/permanent`,
    method: 'delete',
  });
};

// 一键清空当前用户回收站
export const emptyTrash = (): Promise<ApiResponse<{ deletedCount: number }>> => {
  return callApi({
    url: '/notes/trash',
    method: 'delete',
  });
};

export const getStarredNotes = async (params?: {
  page?: number;
  limit?: number;
}): Promise<ApiResponse<Note[]>> => {
  const res = await callApi<Note[] | { notes?: Note[] }>({
    url: '/notes/starred',
    method: 'get',
    params,
  });
  const rawData = res?.data;
  const list = Array.isArray(rawData) ? rawData : rawData?.notes || [];
  return { ...res, data: list };
};

// 获取笔记详情
export const getNoteDetail = async (noteId: string): Promise<ApiResponse<Note>> => {
  const res = await callApi<Note | { note?: Note }>({
    url: `/notes/${noteId}`,
    method: 'get',
  });
  return { ...res, data: unwrapNotePayload(res?.data) };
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
  const res = await callApi<Note | { note?: Note }>({
    url: '/notes',
    method: 'post',
    data,
  });
  return { ...res, data: unwrapNotePayload(res?.data) };
};

// 更新笔记本
export const updateNotebook = async (
  notebookId: string,
  data: { title?: string; name?: string; isEncrypted?: boolean }
): Promise<ApiResponse<Notebook>> => {
  const res = await callApi<Notebook | { notebook?: Notebook }>({
    url: `/notebooks/${notebookId}`,
    method: 'put',
    data,
  });
  const rawPayload = res?.data as { notebook?: Notebook } | Notebook | undefined;
  const rawNb =
    rawPayload && 'notebook' in rawPayload && rawPayload.notebook
      ? rawPayload.notebook
      : (rawPayload as Notebook | undefined);
  const normalizedNb = rawNb
    ? {
        ...rawNb,
        title: rawNb.title || rawNb.name || data.title || data.name || '未命名笔记本',
        name: rawNb.name || rawNb.title || data.name || data.title || '未命名笔记本',
      }
    : (rawNb as unknown as Notebook);
  return { ...res, data: normalizedNb };
};

// 删除笔记本
export const deleteNotebook = (notebookId: string): Promise<ApiResponse<unknown>> => {
  return callApi({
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
  const res = await callApi<Note | { note?: Note }>({
    url: `/notes/${noteId}`,
    method: 'put',
    data,
  });
  return { ...res, data: unwrapNotePayload(res?.data) };
};

// 更新笔记收藏状态
export const updateNoteStarred = async (
  noteId: string,
  isStarred: boolean
): Promise<ApiResponse<Note>> => {
  const res = await callApi<Note | { note?: Note }>({
    url: `/notes/${noteId}/starred`,
    method: 'put',
    data: { isStarred },
  });
  return { ...res, data: unwrapNotePayload(res?.data) };
};

// 删除笔记
export const deleteNote = (noteId: string): Promise<ApiResponse<unknown>> => {
  return callApi({
    url: `/notes/${noteId}`,
    method: 'delete',
  });
};

// 移动端/Web端相册或拍照上传笔记插图
export const uploadNoteImage = async (
  fileOrAsset: string | Blob | ImageUploadAsset
): Promise<ApiResponse<{ url: string; filename: string }>> => {
  const formData = new FormData();

  if (Platform.OS === 'web') {
    let fileToAppend: File | Blob | null = null;
    let filename = 'mobile_img.jpg';

    if (typeof fileOrAsset === 'string') {
      filename = fileOrAsset.split('/').pop()?.split('?')[0] || `img_${Date.now()}.jpg`;
      const res = await fetch(fileOrAsset);
      const blob = await res.blob();
      fileToAppend = new File([blob], filename, { type: blob.type || 'image/jpeg' });
    } else if (fileOrAsset instanceof Blob) {
      const namedBlob = fileOrAsset as Blob & { name?: string };
      filename = namedBlob.name || `img_${Date.now()}.jpg`;
      fileToAppend = fileOrAsset;
    } else if (fileOrAsset && fileOrAsset.file instanceof File) {
      fileToAppend = fileOrAsset.file;
      filename = fileOrAsset.fileName || fileOrAsset.file.name || `img_${Date.now()}.jpg`;
    } else if (fileOrAsset && fileOrAsset.uri) {
      filename =
        fileOrAsset.fileName ||
        fileOrAsset.uri.split('/').pop()?.split('?')[0] ||
        `img_${Date.now()}.jpg`;
      const res = await fetch(fileOrAsset.uri);
      const blob = await res.blob();
      const mime = fileOrAsset.mimeType || fileOrAsset.type || blob.type || 'image/jpeg';
      fileToAppend = new File([blob], filename, { type: mime });
    }

    if (fileToAppend) {
      formData.append('image', fileToAppend, filename);
    }
  } else {
    const assetObj =
      typeof fileOrAsset === 'string' || fileOrAsset instanceof Blob ? null : fileOrAsset;
    const fileUri = typeof fileOrAsset === 'string' ? fileOrAsset : assetObj?.uri || '';
    const filename =
      assetObj?.fileName ||
      fileUri.split('/').pop()?.split('?')[0] ||
      `mobile_img_${Date.now()}.jpg`;
    const match = /\.(\w+)$/.exec(filename);
    const type =
      assetObj?.mimeType ||
      assetObj?.type ||
      (match ? `image/${match[1]}` : 'image/jpeg');

    formData.append('image', {
      uri: fileUri,
      name: filename,
      type,
    } as unknown as Blob);
  }

  return callApi({
    url: '/uploads/notes',
    method: 'post',
    data: formData,
    headers:
      Platform.OS === 'web'
        ? undefined
        : {
            'Content-Type': 'multipart/form-data',
          },
  });
};

// 获取笔记历史版本列表
export const getNoteHistories = (
  noteId: string
): Promise<ApiResponse<{ histories: NoteHistoryItem[] }>> => {
  return callApi({
    url: `/notes/${noteId}/histories`,
    method: 'get',
  });
};

// 获取单个历史版本详情
export const getNoteHistoryDetail = (
  noteId: string,
  historyId: string
): Promise<ApiResponse<{ history: NoteHistoryItem }>> => {
  return callApi({
    url: `/notes/${noteId}/histories/${historyId}`,
    method: 'get',
  });
};

// 回滚至指定历史版本
export const rollbackNoteHistory = (
  noteId: string,
  historyId: string
): Promise<ApiResponse<{ note: Note }>> => {
  return callApi({
    url: `/notes/${noteId}/histories/${historyId}/rollback`,
    method: 'post',
  });
};

// 获取单篇笔记的反向链接 (Backlinks)
export const getNoteBacklinks = (
  noteId: string
): Promise<
  ApiResponse<{
    backlinks: NoteBacklinkRecord[];
    unresolvedBacklinks?: NoteBacklinkRecord[];
    unresolvedMentions?: NoteBacklinkRecord[];
    totalCount?: number;
  }>
> => {
  return callApi({
    url: `/notes/${noteId}/backlinks`,
    method: 'get',
  });
};

// 联想笔记双链候选项
export const suggestNoteLinks = (
  keyword: string
): Promise<ApiResponse<{ suggestions: NoteLinkSuggestion[] }>> => {
  return callApi({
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
}): Promise<
  ApiResponse<{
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
  }>
> => {
  return callApi({
    url: '/notes/graph',
    method: 'get',
    params,
  });
};

// 获取知识库轻量词典（供 Ghost Link 主动概念感知毫秒级离线匹配）
export const getNoteDictionary = (): Promise<
  ApiResponse<{ dictionary: { _id: string; title: string; notebookName?: string }[] }>
> => {
  return callApi({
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

export const syncNoteIndex = (params?: {
  since?: string;
}): Promise<ApiResponse<{ items: NoteIndexItem[]; serverTime: string }>> => {
  return callApi({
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
  return callApi({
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
export const getTargetDestinations = (): Promise<
  ApiResponse<{ destinations: TargetDestination[] }>
> => {
  return callApi({
    url: '/notes/target-destinations',
    method: 'get',
  });
};

// 移动笔记或目录到目标父级（支持跨笔记本）
export const moveNote = (
  noteId: string,
  data: {
    targetParentId?: string | null;
    notebookId?: string;
    orderedSiblingIds?: string[];
  }
): Promise<ApiResponse<{ note: Note; targetNotebookId?: string }>> => {
  return callApi({
    url: `/notes/${noteId}/move`,
    method: 'put',
    data,
  });
};
