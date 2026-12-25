import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DestinationFolder } from '../../api/notesApi';
import { moveNoteStyles as styles } from './moveNote.styles';

export interface SelectedMoveTarget {
  notebookId: string;
  folderId: string | null;
  displayPath: string;
}

export interface DestinationFolderBranchProps {
  folders: DestinationFolder[];
  nbId: string;
  parentPath: string;
  depth?: number;
  noteId: string;
  currentNotebookId?: string;
  currentParentId?: string | null;
  descendantFolderIds: Set<string>;
  selectedTarget: SelectedMoveTarget | null;
  onSelectTarget: (target: SelectedMoveTarget) => void;
}

/**
 * 递归渲染移动弹窗中的嵌套文件夹选项分支
 */
export default function DestinationFolderBranch({
  folders,
  nbId,
  parentPath,
  depth = 1,
  noteId,
  currentNotebookId,
  currentParentId = null,
  descendantFolderIds,
  selectedTarget,
  onSelectTarget,
}: DestinationFolderBranchProps) {
  return (
    <>
      {folders.map(folder => {
        const isSelf = folder.id === noteId;
        const isDescendant = descendantFolderIds.has(folder.id);
        const isCurrentLoc = currentParentId === folder.id && currentNotebookId === nbId;
        const isDisabled = isSelf || isDescendant || isCurrentLoc;
        const isSelected =
          selectedTarget?.folderId === folder.id && selectedTarget?.notebookId === nbId;

        let statusBadge = '';
        if (isCurrentLoc) statusBadge = '当前位置';
        else if (isSelf || isDescendant) statusBadge = '不可选';

        const nextPath = `${parentPath} / ${folder.title}`;

        return (
          <View key={folder.id}>
            <TouchableOpacity
              activeOpacity={0.7}
              disabled={isDisabled}
              style={[
                styles.folderRow,
                { paddingLeft: 16 + depth * 18 },
                isSelected && styles.selectedRow,
                isDisabled && styles.disabledRow,
              ]}
              onPress={() =>
                onSelectTarget({
                  notebookId: nbId,
                  folderId: folder.id,
                  displayPath: nextPath,
                })
              }
            >
              <Ionicons
                name={isSelected ? 'folder' : 'folder-outline'}
                size={17}
                color={isSelected ? '#1890ff' : isDisabled ? '#94a3b8' : '#64748b'}
                style={styles.rowIcon}
              />
              <Text
                style={[
                  styles.folderTitleText,
                  isSelected && styles.selectedText,
                  isDisabled && styles.disabledText,
                ]}
                numberOfLines={1}
              >
                {folder.title}
              </Text>

              {statusBadge ? (
                <View
                  style={[
                    styles.statusBadge,
                    isCurrentLoc ? styles.currentBadge : styles.invalidBadge,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusBadgeText,
                      isCurrentLoc ? styles.currentBadgeText : styles.invalidBadgeText,
                    ]}
                  >
                    {statusBadge}
                  </Text>
                </View>
              ) : (
                <View style={[styles.radioCircle, isSelected && styles.radioCircleActive]}>
                  {isSelected ? <View style={styles.radioInner} /> : null}
                </View>
              )}
            </TouchableOpacity>

            {folder.children && folder.children.length > 0 ? (
              <DestinationFolderBranch
                folders={folder.children}
                nbId={nbId}
                parentPath={nextPath}
                depth={depth + 1}
                noteId={noteId}
                currentNotebookId={currentNotebookId}
                currentParentId={currentParentId}
                descendantFolderIds={descendantFolderIds}
                selectedTarget={selectedTarget}
                onSelectTarget={onSelectTarget}
              />
            ) : null}
          </View>
        );
      })}
    </>
  );
}
