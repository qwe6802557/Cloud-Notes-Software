import { DestinationFolder, TargetDestination } from '../api/notesApi';

/**
 * 收集文件夹节点下全部子孙目录 ID，防止移动目录时形成环路
 */
export function collectDescendantFolderIds(
  destinations: TargetDestination[],
  folderId: string
): Set<string> {
  const result = new Set<string>();
  if (!folderId) return result;

  const collectChildren = (children: DestinationFolder[]) => {
    for (const child of children) {
      result.add(child.id);
      if (child.children?.length) {
        collectChildren(child.children);
      }
    }
  };

  const traverse = (folders: DestinationFolder[]): boolean => {
    for (const folder of folders) {
      if (folder.id === folderId) {
        if (folder.children?.length) {
          collectChildren(folder.children);
        }
        return true;
      }
      if (folder.children?.length && traverse(folder.children)) {
        return true;
      }
    }
    return false;
  };

  for (const nb of destinations) {
    if (traverse(nb.folders || [])) break;
  }
  return result;
}

/**
 * 按关键词过滤笔记本与嵌套目录树，保留匹配子文件夹的完整祖先路径
 */
export function filterDestinations(
  destinations: TargetDestination[],
  query: string
): TargetDestination[] {
  const q = query.trim().toLowerCase();
  if (!q) return destinations;

  const filterFolder = (folder: DestinationFolder): DestinationFolder | null => {
    const titleMatch = folder.title.toLowerCase().includes(q);
    const matchingChildren = (folder.children || [])
      .map(child => filterFolder(child))
      .filter((child): child is DestinationFolder => Boolean(child));

    if (titleMatch || matchingChildren.length > 0) {
      return {
        ...folder,
        children: matchingChildren,
      };
    }
    return null;
  };

  return destinations
    .map(nb => {
      const nbMatch = nb.name.toLowerCase().includes(q);
      const filteredFolders = (nb.folders || [])
        .map(folder => filterFolder(folder))
        .filter((folder): folder is DestinationFolder => Boolean(folder));

      if (nbMatch || filteredFolders.length > 0) {
        return {
          ...nb,
          folders: filteredFolders,
        };
      }
      return null;
    })
    .filter((nb): nb is TargetDestination => Boolean(nb));
}

/**
 * 搜索时自动展开包含命中目录的笔记本，避免匹配结果被折叠隐藏
 */
export function resolveExpandedNotebookIds(
  filteredDestinations: TargetDestination[],
  manualExpandedIds: Set<string>,
  query: string
): Set<string> {
  if (!query.trim()) return manualExpandedIds;
  const expanded = new Set(manualExpandedIds);
  for (const nb of filteredDestinations) {
    if (nb.folders && nb.folders.length > 0) {
      expanded.add(nb.id);
    }
  }
  return expanded;
}
