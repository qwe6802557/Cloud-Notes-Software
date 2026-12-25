import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Note, Notebook } from '../../../api/types';
import { Daylight } from '../../../constants/theme';
import { formatEditorialDate, parseDisplayTitle } from '../../../utils/noteSnippet';
import { notebooksStyles as styles } from '../notebooks.styles';

export interface NotebookChildrenCardProps {
  selectedNotebook: Notebook | null;
  items: Note[];
  isLoading: boolean;
  onOpenInWorkspace: (notebook: Notebook) => void;
  onCreateFirstNote: () => void;
  onOpenItem: (item: Note) => void;
}

/**
 * 当前选中笔记本的顶层子目录与子笔记白卡
 */
export default function NotebookChildrenCard({
  selectedNotebook,
  items,
  isLoading,
  onOpenInWorkspace,
  onCreateFirstNote,
  onOpenItem,
}: NotebookChildrenCardProps) {
  return (
    <>
      <View style={[styles.sectionHeaderRow, styles.childrenSectionHeader]}>
        <Text style={styles.sectionTitle}>当前目录子项</Text>
        {selectedNotebook ? (
          <TouchableOpacity
            style={styles.workspaceJumpBtn}
            onPress={() => onOpenInWorkspace(selectedNotebook)}
            activeOpacity={0.75}
          >
            <Text style={styles.workspaceJumpText}>在工作台查看</Text>
            <Ionicons name="arrow-forward" size={12} color={Daylight.brandCta} />
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.childrenCard}>
        {isLoading ? (
          <View style={styles.childrenLoadingBox}>
            <ActivityIndicator size="small" color={Daylight.brandCta} />
          </View>
        ) : items.length === 0 ? (
          <View style={styles.childrenEmptyBox}>
            <Text style={styles.childrenEmptyText}>当前笔记本顶层暂无子项</Text>
            {selectedNotebook ? (
              <TouchableOpacity
                style={styles.quickNewNoteBtn}
                onPress={onCreateFirstNote}
              >
                <Ionicons name="add" size={14} color={Daylight.brandCta} />
                <Text style={styles.quickNewNoteText}>新建第一篇笔记</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : (
          items.map((item, idx) => {
            const isFolder = item.type === 'folder';
            const isLast = idx === items.length - 1;
            const cleanTitle = parseDisplayTitle(item.title).title;

            return (
              <TouchableOpacity
                key={item._id}
                style={[styles.childRow, isLast && styles.childRowLast]}
                onPress={() => onOpenItem(item)}
                activeOpacity={0.75}
              >
                <View style={styles.childRowLeft}>
                  <Ionicons
                    name={
                      isFolder
                        ? 'folder-outline'
                        : item.isEncrypted
                        ? 'lock-closed-outline'
                        : 'document-text-outline'
                    }
                    size={16}
                    color={
                      isFolder
                        ? Daylight.brandCta
                        : item.isEncrypted
                        ? Daylight.amber
                        : Daylight.inkSecondary
                    }
                    style={styles.childRowIcon}
                  />
                  <Text style={styles.childRowTitle} numberOfLines={1}>
                    {cleanTitle || (isFolder ? '未命名文件夹' : '无标题笔记')}
                  </Text>
                </View>
                <View style={styles.childRowRight}>
                  <Text style={styles.childRowMeta}>
                    {isFolder
                      ? `${item.childCount ?? 0} 项`
                      : formatEditorialDate(item.updatedAt || item.createdAt)}
                  </Text>
                  <Ionicons name="chevron-forward" size={14} color={Daylight.inkMuted} />
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </View>
    </>
  );
}
