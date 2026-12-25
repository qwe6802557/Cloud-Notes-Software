import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as notesApi from '../api/notesApi';
import { TargetDestination } from '../api/notesApi';
import {
  collectDescendantFolderIds,
  filterDestinations,
  resolveExpandedNotebookIds,
} from '../utils/destinationTreeHelper';
import { mobileSyncManager } from '../utils/storage/mobileSyncManager';
import { getErrorMessage, getHttpStatus, showNotice } from '../utils/uiFeedback';
import { moveNoteStyles as styles } from './moveNote/moveNote.styles';
import DestinationFolderBranch, {
  SelectedMoveTarget,
} from './moveNote/DestinationFolderBranch';

interface MoveNoteBottomSheetProps {
  visible: boolean;
  noteId: string;
  noteTitle: string;
  isFolder?: boolean;
  currentNotebookId?: string;
  currentParentId?: string | null;
  onClose: () => void;
  onSuccess: (targetNotebookId: string, targetParentId: string | null) => void;
}

export default function MoveNoteBottomSheet(props: MoveNoteBottomSheetProps) {
  if (!props.visible) return null;
  return <MoveNoteBottomSheetContent {...props} />;
}

function MoveNoteBottomSheetContent({
  visible,
  noteId,
  noteTitle,
  isFolder = false,
  currentNotebookId,
  currentParentId = null,
  onClose,
  onSuccess,
}: MoveNoteBottomSheetProps) {
  const { height: windowHeight } = useWindowDimensions();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [destinations, setDestinations] = useState<TargetDestination[]>([]);
  const [expandedNbIds, setExpandedNbIds] = useState<Set<string>>(new Set());
  const [selectedTarget, setSelectedTarget] = useState<SelectedMoveTarget | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    let active = true;
    const loadDestinations = async () => {
      try {
        const res = await notesApi.getTargetDestinations();
        if (!active) return;
        if (res?.code === 200 && Array.isArray(res?.data?.destinations)) {
          setDestinations(res.data.destinations);
          if (currentNotebookId) {
            setExpandedNbIds(new Set([currentNotebookId]));
          }
        } else {
          throw new Error(res?.message || '获取目标位置失败');
        }
      } catch (err: unknown) {
        if (active) Alert.alert('提示', getErrorMessage(err, '加载目录树失败'));
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadDestinations();
    return () => {
      active = false;
    };
  }, [currentNotebookId]);

  const descendantFolderIds = useMemo(
    () => (isFolder ? collectDescendantFolderIds(destinations, noteId) : new Set<string>()),
    [destinations, isFolder, noteId]
  );

  const filteredDestinations = useMemo(
    () => filterDestinations(destinations, searchQuery),
    [destinations, searchQuery]
  );

  const effectiveExpandedNbIds = useMemo(
    () => resolveExpandedNotebookIds(filteredDestinations, expandedNbIds, searchQuery),
    [expandedNbIds, filteredDestinations, searchQuery]
  );

  const toggleNotebook = (nbId: string) => {
    setExpandedNbIds(prev => {
      const next = new Set(prev);
      if (next.has(nbId)) next.delete(nbId);
      else next.add(nbId);
      return next;
    });
  };

  const handleConfirmMove = async () => {
    if (!selectedTarget) {
      Alert.alert('提示', '请选择要移动到的目标位置');
      return;
    }

    try {
      setSubmitting(true);
      const res = await notesApi.moveNote(noteId, {
        targetParentId: selectedTarget.folderId,
        notebookId: selectedTarget.notebookId,
      });

      if (res?.code === 200) {
        const effectiveNbId = res?.data?.targetNotebookId || selectedTarget.notebookId;
        onSuccess(effectiveNbId, selectedTarget.folderId);
        onClose();
      } else {
        throw new Error(res?.message || '移动失败');
      }
    } catch (err: unknown) {
      // 纯断网无响应时入离线队列，联网后由 syncQueueFlusher 自动重放
      if (!getHttpStatus(err)) {
        await mobileSyncManager.queueOfflineAction(noteId, 'move', {
          targetParentId: selectedTarget.folderId,
          notebookId: selectedTarget.notebookId,
        });
        showNotice('已离线暂存', '网络恢复后将自动同步移动操作');
        onSuccess(selectedTarget.notebookId, selectedTarget.folderId);
        onClose();
        return;
      }
      Alert.alert('移动失败', getErrorMessage(err, '网络异常，请重试'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal animationType="slide" transparent visible={visible} onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback>
            <View
              style={[
                styles.sheetContainer,
                {
                  maxHeight: windowHeight * 0.78,
                  minHeight: windowHeight * 0.52,
                },
              ]}
            >
              <View style={styles.handleBar} />

              <View style={styles.header}>
                <View style={styles.headerLeft}>
                  <Text style={styles.headerTitle}>移动到目标位置</Text>
                  <Text style={styles.headerSubtitle} numberOfLines={1}>
                    将「{noteTitle || '当前笔记'}」移至
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.closeBtn}
                  onPress={onClose}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close" size={20} color="#64748b" />
                </TouchableOpacity>
              </View>

              <View style={styles.searchBox}>
                <Ionicons
                  name="search-outline"
                  size={16}
                  color="#94a3b8"
                  style={styles.searchIcon}
                />
                <TextInput
                  style={styles.searchInput}
                  placeholder="搜索笔记本或目录..."
                  placeholderTextColor="#94a3b8"
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  clearButtonMode="while-editing"
                />
              </View>

              {loading ? (
                <View style={styles.loadingContainer}>
                  <ActivityIndicator size="small" color="#1890ff" />
                  <Text style={styles.loadingText}>正在获取目录结构...</Text>
                </View>
              ) : (
                <ScrollView
                  style={styles.treeScroll}
                  contentContainerStyle={styles.treeScrollContent}
                >
                  {filteredDestinations.length === 0 ? (
                    <View style={styles.emptyContainer}>
                      <Ionicons name="folder-open-outline" size={32} color="#cbd5e1" />
                      <Text style={styles.emptyText}>未找到匹配的目标位置</Text>
                    </View>
                  ) : (
                    filteredDestinations.map(nb => {
                      const isCurrentRoot = !currentParentId && currentNotebookId === nb.id;
                      const isSelected =
                        selectedTarget?.notebookId === nb.id &&
                        selectedTarget?.folderId === null;
                      const isExpanded = effectiveExpandedNbIds.has(nb.id);
                      const hasFolders = nb.folders && nb.folders.length > 0;

                      return (
                        <View key={nb.id} style={styles.notebookSection}>
                          <View
                            style={[
                              styles.notebookRow,
                              isSelected && styles.selectedRow,
                              isCurrentRoot && styles.disabledRow,
                            ]}
                          >
                            {hasFolders ? (
                              <TouchableOpacity
                                style={styles.expandTrigger}
                                onPress={() => toggleNotebook(nb.id)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                              >
                                <Ionicons
                                  name={isExpanded ? 'chevron-down' : 'chevron-forward'}
                                  size={16}
                                  color="#64748b"
                                />
                              </TouchableOpacity>
                            ) : (
                              <View style={styles.expandPlaceholder} />
                            )}

                            <TouchableOpacity
                              style={styles.notebookTitleTouchable}
                              activeOpacity={0.7}
                              disabled={isCurrentRoot}
                              onPress={() =>
                                setSelectedTarget({
                                  notebookId: nb.id,
                                  folderId: null,
                                  displayPath: `${nb.name} (根目录)`,
                                })
                              }
                            >
                              <Ionicons
                                name={isSelected ? 'book' : 'book-outline'}
                                size={18}
                                color={isSelected ? '#1890ff' : '#475569'}
                                style={styles.rowIcon}
                              />
                              <Text
                                style={[
                                  styles.notebookTitleText,
                                  isSelected && styles.selectedText,
                                  isCurrentRoot && styles.disabledText,
                                ]}
                                numberOfLines={1}
                              >
                                {nb.name}
                              </Text>

                              {isCurrentRoot ? (
                                <View style={[styles.statusBadge, styles.currentBadge]}>
                                  <Text style={[styles.statusBadgeText, styles.currentBadgeText]}>
                                    当前根目录
                                  </Text>
                                </View>
                              ) : (
                                <View
                                  style={[
                                    styles.radioCircle,
                                    isSelected && styles.radioCircleActive,
                                  ]}
                                >
                                  {isSelected ? <View style={styles.radioInner} /> : null}
                                </View>
                              )}
                            </TouchableOpacity>
                          </View>

                          {hasFolders && isExpanded ? (
                            <View style={styles.foldersContainer}>
                              <DestinationFolderBranch
                                folders={nb.folders}
                                nbId={nb.id}
                                parentPath={nb.name}
                                noteId={noteId}
                                currentNotebookId={currentNotebookId}
                                currentParentId={currentParentId}
                                descendantFolderIds={descendantFolderIds}
                                selectedTarget={selectedTarget}
                                onSelectTarget={setSelectedTarget}
                              />
                            </View>
                          ) : null}
                        </View>
                      );
                    })
                  )}
                </ScrollView>
              )}

              <View style={styles.footer}>
                <View style={styles.selectedPathBox}>
                  <Text style={styles.selectedPathLabel}>移动目标：</Text>
                  <Text style={styles.selectedPathValue} numberOfLines={1}>
                    {selectedTarget?.displayPath || '请在上方点选笔记本或目录'}
                  </Text>
                </View>

                <TouchableOpacity
                  style={[
                    styles.confirmButton,
                    (!selectedTarget || submitting) && styles.confirmButtonDisabled,
                  ]}
                  activeOpacity={0.8}
                  disabled={!selectedTarget || submitting}
                  onPress={() => void handleConfirmMove()}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text style={styles.confirmButtonText}>确认移动</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}
