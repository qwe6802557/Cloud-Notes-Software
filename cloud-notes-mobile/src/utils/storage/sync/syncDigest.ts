/**
 * 仅在内存态生成非持久化 FNV-1a 双哈希摘要，用于同明文加密笔记多次重加密后的幂等合并
 */
export function computeInMemoryContentDigest(text = ''): string {
  const str = String(text ?? '');
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (code + i) & 0xffff;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${str.length}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
}
