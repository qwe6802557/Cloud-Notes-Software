import { StashFile } from '../../api/types';
import { QuickMemoItem, resolveQuickMemoUrl } from '../../api/quickNotesApi';
import { buildDefaultNoteTitle, getUtf8ByteLength } from '../../utils/quickNoteHelper';

export type PreviewableFile = StashFile | QuickMemoItem;
export type FilePreviewCategory = 'image' | 'text' | 'video' | 'audio' | 'pdf' | 'unsupported';

export const MOBILE_TEXT_CHUNK_CHARS = 80000;

export interface NormalizedPreviewMeta {
  originalName: string;
  size: number;
  mimetype: string;
  url: string;
  storageType: 'temp' | 'permanent';
  expireAt: string | null;
  remainingSeconds: number | null;
  convertedNoteId: string | null;
  isInlineMemo: boolean;
  inlineContent: string;
}

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp']);
const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'json', 'js', 'ts', 'tsx', 'py', 'html', 'css', 'less',
  'java', 'c', 'cpp', 'sql', 'sh', 'yaml', 'yml', 'xml', 'log',
]);
const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'm4v', 'avi']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac']);

export function normalizePreviewMeta(file: PreviewableFile): NormalizedPreviewMeta {
  if ('attachment' in file) {
    if (!file.attachment) {
      const content = file.content || '';
      return {
        originalName: buildDefaultNoteTitle(file),
        size: getUtf8ByteLength(content),
        mimetype: 'text/plain',
        url: '',
        storageType: file.storageType,
        expireAt: file.expireAt,
        remainingSeconds: file.remainingSeconds,
        convertedNoteId: file.convertedNoteId,
        isInlineMemo: true,
        inlineContent: content,
      };
    }
    const att = file.attachment;
    return {
      originalName: att.originalName || att.filename || '未命名文件',
      size: att.size || 0,
      mimetype: att.mimetype || 'application/octet-stream',
      url: resolveQuickMemoUrl(att.url),
      storageType: file.storageType,
      expireAt: file.expireAt,
      remainingSeconds: file.remainingSeconds,
      convertedNoteId: file.convertedNoteId,
      isInlineMemo: false,
      inlineContent: '',
    };
  }

  return {
    originalName: file.originalName || file.filename || '未命名文件',
    size: file.size || 0,
    mimetype: file.mimetype || 'application/octet-stream',
    url: resolveQuickMemoUrl(file.url),
    storageType: file.storageType,
    expireAt: file.expireAt,
    remainingSeconds: file.remainingSeconds,
    convertedNoteId: null,
    isInlineMemo: false,
    inlineContent: '',
  };
}

export function getFileCategory(filename = '', mimetype = ''): FilePreviewCategory {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (IMAGE_EXTENSIONS.has(ext) || mimetype.startsWith('image/')) return 'image';
  if (TEXT_EXTENSIONS.has(ext) || mimetype.startsWith('text/')) return 'text';
  if (VIDEO_EXTENSIONS.has(ext) || mimetype.startsWith('video/')) return 'video';
  if (AUDIO_EXTENSIONS.has(ext) || mimetype.startsWith('audio/')) return 'audio';
  if (ext === 'pdf' || mimetype.includes('pdf')) return 'pdf';
  return 'unsupported';
}
