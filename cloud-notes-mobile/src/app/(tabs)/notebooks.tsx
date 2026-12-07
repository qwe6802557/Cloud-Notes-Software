import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as notesApi from '../../api/notesApi';
import { Note, Notebook } from '../../api/types';
import { Daylight, EditorialShadow, HeaderDotOverlayStyle, MonoFont } from '../../constants/theme';
import { Config } from '../../constants/Config';
import * as cryptoVault from '../../utils/cryptoVault';
import VaultUnlockModal from '../../components/VaultUnlockModal';
import ActionContextSheet, {
  ActionSheetItem,
  confirmAction,
  triggerHaptic,
} from '../../components/ActionContextSheet';
import TextPromptModal from '../../components/TextPromptModal';
import { showNotice } from '../../utils/noteContextActions';
import { formatEditorialDate, parseDisplayTitle } from '../../utils/noteSnippet';
import {
  getNotebooksDataVersion,
  markNotebooksDataDirty,
  markNotebookSelected,
  markNotesDataDirty,
} from '../../utils/notebookNavigationHelper';

const DEFAULT_GRID_LIMIT = 4;

export default function NotebooksScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [selectedNotebookId, setSelectedNotebookId] = useState<string | null>(null);
  const [currentItems, setCurrentItems] = useState<Note[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingItems, setIsLoadingItems] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showAllNotebooks, setShowAllNotebooks] = useState(false);

  const hasLoadedOnceRef = useRef(false);
  const lastFetchTimeRef = useRef(0);
  const loadedNotebooksVersionRef = useRef(-1);
  const selectedNbIdRef = useRef<string | null>(null);
  const itemsFetchSeqRef = useRef(0);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newNotebookTitle, setNewNotebookTitle] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const [showVaultModal, setShowVaultModal] = useState(false);
  const [pendingEncryptNotebook, setPendingEncryptNotebook] = useState<Notebook | null>(null);

  const [contextSheet, setContextSheet] = useState<{
    title: string;
    subtitle: string;
    items: ActionSheetItem[];
  } | null>(null);
  const [promptConfig, setPromptConfig] = useState<{
    mode: 'rename_notebook' | 'create_folder';
    notebook: Notebook;
    title: string;
    placeholder: string;
    defaultValue: string;
  } | null>(null);

  // 加载指定笔记本顶层子目录与子笔记，支撑区域 2「当前目录子项」统一白卡
  const loadNotebookChildren = useCallback(async (notebookId: string) => {
    const seq = ++itemsFetchSeqRef.current;
    setIsLoadingItems(true);
    try {
      const res = await notesApi.getNotebookNotes(notebookId, { parentId: 'null' });
      if (seq !== itemsFetchSeqRef.current) return;
      if (res.code === 200 && Array.isArray(res.data)) {
        setCurrentItems(res.data);
      } else {
        setCurrentItems([]);
      }
    } catch {
      if (seq === itemsFetchSeqRef.current) {
        setCurrentItems([]);
      }
    } finally {
      if (seq === itemsFetchSeqRef.current) {
        setIsLoadingItems(false);
      }
    }
  }, []);

  const loadNotebooks = useCallback(
    async (isRefresh = false) => {
      const isFirstLoad = !hasLoadedOnceRef.current;
      const now = Date.now();
      const currentVersion = getNotebooksDataVersion();
      const hasMutations = currentVersion !== loadedNotebooksVersionRef.current;

      if (!isRefresh && !isFirstLoad && !hasMutations && now - lastFetchTimeRef.current < 30000) {
        return;
      }

      try {
        if (isRefresh) {
          setIsRefreshing(true);
        } else if (isFirstLoad) {
          setIsLoading(true);
        }

        const res = await notesApi.getNotebooks();
        if (res.code === 200 && Array.isArray(res.data)) {
          const sorted = [...res.data].sort((a, b) => {
            const aDef = Boolean(a.isDefault || (a.title || a.name) === '默认笔记本');
            const bDef = Boolean(b.isDefault || (b.title || b.name) === '默认笔记本');
            if (aDef && !bDef) return -1;
            if (!aDef && bDef) return 1;
            return 0;
          });
          setNotebooks(sorted);
          lastFetchTimeRef.current = Date.now();
          loadedNotebooksVersionRef.current = getNotebooksDataVersion();

          const nextSelectedId =
            (selectedNbIdRef.current &&
              sorted.some(nb => nb._id === selectedNbIdRef.current) &&
              selectedNbIdRef.current) ||
            sorted[0]?._id ||
            null;

          if (nextSelectedId) {
            selectedNbIdRef.current = nextSelectedId;
            setSelectedNotebookId(nextSelectedId);
            void loadNotebookChildren(nextSelectedId);
          } else {
            setCurrentItems([]);
          }
        }
      } catch (e: any) {
        console.warn('Fetch notebooks failed:', e?.message);
      } finally {
        hasLoadedOnceRef.current = true;
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [loadNotebookChildren]
  );

  useFocusEffect(
    useCallback(() => {
      void loadNotebooks();
    }, [loadNotebooks])
  );

  const handleToggleNotebookEncryption = async (notebook: Notebook) => {
    const nextStatus = !notebook.isEncrypted;
    if (nextStatus && !cryptoVault.hasSessionKey()) {
      setPendingEncryptNotebook(notebook);
      setShowVaultModal(true);
      return;
    }

    try {
      const res = await notesApi.updateNotebook(notebook._id, { isEncrypted: nextStatus });
      if (res.code === 200) {
        showNotice('提示', nextStatus ? '已设为私密笔记本' : '已解除私密保护');
        void loadNotebooks(true);
      } else {
        throw new Error(res.message);
      }
    } catch (err: any) {
      showNotice('操作失败', err?.message || '网络异常');
    }
  };

  const handleDeleteNotebook = async (notebook: Notebook) => {
    try {
      const res = await notesApi.deleteNotebook(notebook._id);
      if (res?.code === 200 || res?.data !== undefined) {
        markNotebooksDataDirty();
        markNotesDataDirty();
        showNotice('已删除', '笔记本及所属目录已移入回收站');
        void loadNotebooks(true);
      } else {
        throw new Error(res?.message || '删除失败');
      }
    } catch (err: any) {
      showNotice('删除失败', err?.message || '默认笔记本不可删除或网络异常');
    }
  };

  const handleNotebookLongPress = (notebook: Notebook) => {
    triggerHaptic('light');
    const nbTitle = parseDisplayTitle(notebook.title || notebook.name || '笔记本').title;
    const isDefaultNb = Boolean(notebook.isDefault || nbTitle === '默认笔记本');
    const isEncrypted = Boolean(notebook.isEncrypted);

    const items: ActionSheetItem[] = [
      {
        key: 'new-note',
        label: '在此新建笔记',
        icon: 'document-text-outline',
        onPress: () => {
          router.push({
            pathname: '/note/edit',
            params: { notebookId: notebook._id },
          });
        },
      },
      {
        key: 'new-folder',
        label: '在此新建文件夹',
        icon: 'folder-outline',
        onPress: () => {
          setPromptConfig({
            mode: 'create_folder',
            notebook,
            title: '新建文件夹',
            placeholder: '请输入文件夹名称',
            defaultValue: '',
          });
        },
      },
      {
        key: 'rename',
        label: '重命名笔记本',
        icon: 'create-outline',
        onPress: () => {
          setPromptConfig({
            mode: 'rename_notebook',
            notebook,
            title: '重命名笔记本',
            placeholder: '请输入笔记本名称',
            defaultValue: notebook.title || notebook.name || '',
          });
        },
      },
      {
        key: 'encrypt',
        label: isEncrypted ? '解除私密保护' : '设为私密笔记本',
        icon: isEncrypted ? 'lock-open-outline' : 'lock-closed-outline',
        onPress: () => void handleToggleNotebookEncryption(notebook),
      },
      {
        key: 'delete',
        label: isDefaultNb ? '默认笔记本不可删除' : '删除笔记本',
        icon: 'trash-outline',
        danger: !isDefaultNb,
        disabled: isDefaultNb,
        dividerBefore: true,
        onPress: () => {
          confirmAction(
            '确认删除笔记本',
            `确定要删除笔记本“${nbTitle}”及其内部笔记吗？`,
            () => handleDeleteNotebook(notebook)
          );
        },
      },
    ];

    setContextSheet({
      title: nbTitle,
      subtitle: `${notebook.noteCount ?? 0} 篇 · ${isDefaultNb ? '默认笔记本' : '笔记本'}`,
      items,
    });
  };

  const handleSelectNotebookCard = (notebook: Notebook) => {
    if (selectedNotebookId === notebook._id) return;
    selectedNbIdRef.current = notebook._id;
    setSelectedNotebookId(notebook._id);
    void loadNotebookChildren(notebook._id);
  };

  const handleOpenInWorkspace = async (notebook: Notebook) => {
    await AsyncStorage.setItem(Config.storageKeys.activeNotebookId, notebook._id);
    const { selectionSeq } = markNotebookSelected(notebook._id);
    router.navigate({
      pathname: '/(tabs)',
      params: {
        notebookId: notebook._id,
        nbSelectSeq: String(selectionSeq),
      },
    });
  };

  const handleCreateNotebook = async () => {
    if (!newNotebookTitle.trim()) {
      Alert.alert('提示', '请输入笔记本名称');
      return;
    }

    try {
      setIsCreating(true);
      const res = await notesApi.createNotebook({ title: newNotebookTitle.trim() });
      if (res.code === 200) {
        markNotebooksDataDirty();
        setShowCreateModal(false);
        setNewNotebookTitle('');
        void loadNotebooks(true);
        showNotice('成功', '笔记本创建成功');
      } else {
        throw new Error(res.message);
      }
    } catch (e: any) {
      showNotice('创建失败', e?.message || '网络异常');
    } finally {
      setIsCreating(false);
    }
  };

  const selectedNotebook = useMemo(
    () => notebooks.find(nb => nb._id === selectedNotebookId) || notebooks[0] || null,
    [notebooks, selectedNotebookId]
  );

  const visibleNotebooks = useMemo(() => {
    if (showAllNotebooks || notebooks.length <= DEFAULT_GRID_LIMIT) {
      return notebooks;
    }
    const base = notebooks.slice(0, DEFAULT_GRID_LIMIT);
    const selectedIdx = notebooks.findIndex(nb => nb._id === selectedNotebookId);
    if (selectedIdx >= DEFAULT_GRID_LIMIT) {
      return [...notebooks.slice(0, DEFAULT_GRID_LIMIT - 1), notebooks[selectedIdx]];
    }
    return base;
  }, [notebooks, selectedNotebookId, showAllNotebooks]);

  const sortedChildren = useMemo(() => {
    const folders = currentItems.filter(it => it.type === 'folder');
    const docs = currentItems.filter(it => it.type !== 'folder');
    return [...folders, ...docs];
  }, [currentItems]);

  const selectedNbDisplayName = selectedNotebook
    ? parseDisplayTitle(selectedNotebook.title || selectedNotebook.name).title
    : '默认笔记本';

  return (
    <View style={styles.screenRoot}>
      <View style={HeaderDotOverlayStyle} />
      <View style={[styles.opticalWash, { pointerEvents: 'none' }]} />

      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingTop: Math.max(insets.top, 8) + 8 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void loadNotebooks(true)}
            colors={[Daylight.brandAccent]}
            tintColor={Daylight.brandAccent}
          />
        }
      >
        {/* Stitch 03 极简单行顶栏 */}
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle}>笔记本</Text>
          <TouchableOpacity
            style={styles.createPillBtn}
            onPress={() => setShowCreateModal(true)}
            activeOpacity={0.8}
          >
            <Ionicons name="add" size={16} color={Daylight.brandCta} />
            <Text style={styles.createPillText}>新建</Text>
          </TouchableOpacity>
        </View>

        {/* 面包屑导航白卡 */}
        <View style={styles.breadcrumbCard}>
          <View style={styles.breadcrumbTrail}>
            <Text style={styles.breadcrumbRoot}>全部笔记本</Text>
            <Text style={styles.breadcrumbSlash}>/</Text>
            <Text style={styles.breadcrumbActive} numberOfLines={1}>
              {selectedNbDisplayName}
            </Text>
          </View>
          <View style={styles.breadcrumbCountPill}>
            <Text style={styles.breadcrumbCountText}>
              {selectedNotebook?.noteCount ?? 0} 篇
            </Text>
          </View>
        </View>

        {isLoading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={Daylight.brandAccent} />
          </View>
        ) : notebooks.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="folder-open-outline" size={48} color={Daylight.borderStrong} />
            <Text style={styles.emptyTitle}>暂无笔记本</Text>
            <Text style={styles.emptyDesc}>点击右上角「新建」开始结构化归档</Text>
          </View>
        ) : (
          <>
            {/* 区域 1：2 列「笔记本空间」网格 */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>笔记本空间</Text>
              <Text style={styles.sectionCountMono}>{notebooks.length} 个空间</Text>
            </View>

            <View style={styles.notebookGrid}>
              {visibleNotebooks.map((nb, idx) => {
                const isSelected = nb._id === selectedNotebook?._id;
                const isDefault = Boolean(
                  nb.isDefault || (nb.title || nb.name) === '默认笔记本' || idx === 0
                );
                const { title: cleanName, isWarning } = parseDisplayTitle(nb.title || nb.name);

                return (
                  <TouchableOpacity
                    key={nb._id}
                    style={[
                      styles.gridCard,
                      isSelected && styles.gridCardSelected,
                    ]}
                    onPress={() => handleSelectNotebookCard(nb)}
                    onLongPress={() => handleNotebookLongPress(nb)}
                    delayLongPress={400}
                    activeOpacity={0.78}
                  >
                    {isSelected ? <View style={styles.activeTopBar} /> : null}

                    <View style={styles.gridCardTopRow}>
                      <View
                        style={[
                          styles.gridIconBox,
                          nb.isEncrypted && styles.gridIconBoxVault,
                          isWarning && !nb.isEncrypted && styles.gridIconBoxVault,
                        ]}
                      >
                        <Ionicons
                          name={
                            nb.isEncrypted
                              ? 'lock-closed-outline'
                              : isWarning
                              ? 'warning-outline'
                              : 'folder-outline'
                          }
                          size={16}
                          color={
                            nb.isEncrypted || isWarning ? Daylight.amber : Daylight.brandCta
                          }
                        />
                      </View>

                      {nb.isEncrypted ? (
                        <View style={styles.vaultBadge}>
                          <Text style={styles.vaultBadgeText}>端到端加密</Text>
                        </View>
                      ) : isDefault ? (
                        <View style={styles.defaultBadge}>
                          <View style={styles.defaultDot} />
                          <Text style={styles.defaultBadgeText}>默认</Text>
                        </View>
                      ) : null}
                    </View>

                    <Text style={styles.gridCardTitle} numberOfLines={1}>
                      {cleanName}
                    </Text>

                    <Text style={styles.gridCardCount}>{nb.noteCount ?? 0} 篇</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {notebooks.length > DEFAULT_GRID_LIMIT ? (
              <TouchableOpacity
                style={styles.expandGridBtn}
                onPress={() => setShowAllNotebooks(prev => !prev)}
                activeOpacity={0.75}
              >
                <Text style={styles.expandGridText}>
                  {showAllNotebooks
                    ? '收起笔记本空间'
                    : `展开全部 ${notebooks.length} 个笔记本`}
                </Text>
                <Ionicons
                  name={showAllNotebooks ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color={Daylight.brandCta}
                />
              </TouchableOpacity>
            ) : null}

            {/* 区域 2：统一白卡「当前目录子项」 */}
            <View style={[styles.sectionHeaderRow, { marginTop: 18 }]}>
              <Text style={styles.sectionTitle}>当前目录子项</Text>
              {selectedNotebook ? (
                <TouchableOpacity
                  style={styles.workspaceJumpBtn}
                  onPress={() => void handleOpenInWorkspace(selectedNotebook)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.workspaceJumpText}>在工作台查看</Text>
                  <Ionicons name="arrow-forward" size={12} color={Daylight.brandCta} />
                </TouchableOpacity>
              ) : null}
            </View>

            <View style={styles.childrenCard}>
              {isLoadingItems ? (
                <View style={styles.childrenLoadingBox}>
                  <ActivityIndicator size="small" color={Daylight.brandCta} />
                </View>
              ) : sortedChildren.length === 0 ? (
                <View style={styles.childrenEmptyBox}>
                  <Text style={styles.childrenEmptyText}>当前笔记本顶层暂无子项</Text>
                  {selectedNotebook ? (
                    <TouchableOpacity
                      style={styles.quickNewNoteBtn}
                      onPress={() =>
                        router.push({
                          pathname: '/note/edit',
                          params: { notebookId: selectedNotebook._id },
                        })
                      }
                    >
                      <Ionicons name="add" size={14} color={Daylight.brandCta} />
                      <Text style={styles.quickNewNoteText}>新建第一篇笔记</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : (
                sortedChildren.map((item, idx) => {
                  const isFolder = item.type === 'folder';
                  const isLast = idx === sortedChildren.length - 1;
                  const cleanTitle = parseDisplayTitle(item.title).title;

                  return (
                    <TouchableOpacity
                      key={item._id}
                      style={[styles.childRow, isLast && styles.childRowLast]}
                      onPress={() => {
                        if (isFolder) {
                          router.push({
                            pathname: '/folder/[id]',
                            params: {
                              id: item._id,
                              title: item.title,
                              notebookId: selectedNotebook?._id || '',
                              notebookName: selectedNbDisplayName,
                            },
                          });
                        } else {
                          router.push({
                            pathname: '/note/[id]',
                            params: { id: item._id },
                          });
                        }
                      }}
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
        )}
      </ScrollView>

      {/* 新建笔记本弹窗 */}
      <Modal
        visible={showCreateModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCreateModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>新建笔记本</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="请输入笔记本标题 (如：面试复习、读书笔记)"
              placeholderTextColor={Daylight.inkMuted}
              value={newNotebookTitle}
              onChangeText={setNewNotebookTitle}
              autoFocus
            />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalCancelBtn]}
                onPress={() => setShowCreateModal(false)}
                disabled={isCreating}
              >
                <Text style={styles.modalCancelText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalConfirmBtn]}
                onPress={() => void handleCreateNotebook()}
                disabled={isCreating}
              >
                {isCreating ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.modalConfirmText}>创建</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <VaultUnlockModal
        visible={showVaultModal}
        onClose={() => {
          setShowVaultModal(false);
          setPendingEncryptNotebook(null);
        }}
        onSuccess={() => {
          setShowVaultModal(false);
          if (pendingEncryptNotebook) {
            void handleToggleNotebookEncryption(pendingEncryptNotebook);
            setPendingEncryptNotebook(null);
          }
        }}
      />

      <ActionContextSheet
        visible={Boolean(contextSheet)}
        title={contextSheet?.title}
        subtitle={contextSheet?.subtitle}
        items={contextSheet?.items || []}
        onClose={() => setContextSheet(null)}
      />

      <TextPromptModal
        visible={Boolean(promptConfig)}
        title={promptConfig?.title || ''}
        placeholder={promptConfig?.placeholder}
        defaultValue={promptConfig?.defaultValue}
        confirmLabel="确定"
        onClose={() => setPromptConfig(null)}
        onConfirm={async value => {
          if (!promptConfig) return;
          const nb = promptConfig.notebook;
          try {
            if (promptConfig.mode === 'rename_notebook') {
              await notesApi.updateNotebook(nb._id, { name: value, title: value });
              markNotebooksDataDirty();
            } else {
              await notesApi.createNote({
                title: value,
                content: '',
                type: 'folder',
                notebookId: nb._id,
                parentId: null,
              });
              markNotesDataDirty();
              showNotice('已创建', `已在「${parseDisplayTitle(nb.title || nb.name).title}」创建文件夹`);
            }
            void loadNotebooks(true);
          } catch (err: any) {
            showNotice('操作失败', err?.message || '网络异常');
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screenRoot: {
    flex: 1,
    backgroundColor: Daylight.canvas,
    overflow: 'hidden',
  },
  opticalWash: {
    position: 'absolute',
    top: -100,
    right: -85,
    width: 280,
    height: 280,
    borderRadius: 140,
    ...(Platform.OS === 'web'
      ? ({
          backgroundImage:
            'radial-gradient(circle, rgba(24, 144, 255, 0.14) 0%, rgba(248, 250, 252, 0) 70%)',
          filter: 'blur(24px)',
        } as any)
      : {
          backgroundColor: 'rgba(24, 144, 255, 0.045)',
        }),
  },
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 32,
  },
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    letterSpacing: -0.4,
  },
  createPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.brandTint,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    gap: 3,
  },
  createPillText: {
    fontSize: 13,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  breadcrumbCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Daylight.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Daylight.border,
    paddingHorizontal: 13,
    paddingVertical: 10,
    marginBottom: 16,
    gap: 8,
    ...EditorialShadow.card,
  },
  breadcrumbTrail: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  breadcrumbRoot: {
    fontSize: 12.5,
    color: Daylight.inkSecondary,
    fontWeight: '500',
  },
  breadcrumbSlash: {
    fontSize: 12,
    color: Daylight.borderStrong,
    marginHorizontal: 6,
  },
  breadcrumbActive: {
    fontSize: 12.5,
    color: Daylight.inkPrimary,
    fontWeight: '700',
    flexShrink: 1,
  },
  breadcrumbCountPill: {
    backgroundColor: Daylight.subtle,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    flexShrink: 0,
  },
  breadcrumbCountText: {
    fontSize: 11,
    color: Daylight.inkSecondary,
    fontFamily: MonoFont,
    fontWeight: '600',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Daylight.inkSecondary,
    letterSpacing: 0.3,
  },
  sectionCountMono: {
    fontSize: 11.5,
    color: Daylight.inkMuted,
    fontFamily: MonoFont,
  },
  notebookGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },
  gridCard: {
    width: '48.4%',
    backgroundColor: Daylight.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Daylight.border,
    paddingHorizontal: 13,
    paddingTop: 13,
    paddingBottom: 12,
    overflow: 'hidden',
    position: 'relative',
    ...EditorialShadow.card,
  },
  gridCardSelected: {
    borderColor: Daylight.brandSoft,
  },
  activeTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2.5,
    backgroundColor: Daylight.brandCta,
  },
  gridCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 4,
  },
  gridIconBox: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: Daylight.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridIconBoxVault: {
    backgroundColor: Daylight.amberTint,
  },
  defaultBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Daylight.emeraldTint,
    borderWidth: 1,
    borderColor: Daylight.emeraldBorder,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  defaultDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: Daylight.emerald,
  },
  defaultBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: Daylight.emeraldInk,
  },
  vaultBadge: {
    backgroundColor: Daylight.amberTint,
    borderWidth: 1,
    borderColor: Daylight.amberBorder,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  vaultBadgeText: {
    fontSize: 9.5,
    fontWeight: '600',
    color: Daylight.amberInk,
  },
  gridCardTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    marginBottom: 4,
    letterSpacing: -0.2,
  },
  gridCardCount: {
    fontSize: 12,
    color: Daylight.inkMuted,
    fontFamily: MonoFont,
    fontWeight: '500',
  },
  expandGridBtn: {
    marginTop: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Daylight.surface,
    borderWidth: 1,
    borderColor: Daylight.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  expandGridText: {
    fontSize: 12,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  workspaceJumpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  workspaceJumpText: {
    fontSize: 12,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  childrenCard: {
    backgroundColor: Daylight.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Daylight.border,
    overflow: 'hidden',
    ...EditorialShadow.card,
  },
  childrenLoadingBox: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  childrenEmptyBox: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 10,
  },
  childrenEmptyText: {
    fontSize: 13,
    color: Daylight.inkMuted,
  },
  quickNewNoteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Daylight.brandTint,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  quickNewNoteText: {
    fontSize: 12,
    fontWeight: '600',
    color: Daylight.brandCta,
  },
  childRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: Daylight.subtle,
    gap: 10,
  },
  childRowLast: {
    borderBottomWidth: 0,
  },
  childRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  childRowIcon: {
    marginRight: 10,
    flexShrink: 0,
  },
  childRowTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: Daylight.inkPrimary,
    flexShrink: 1,
  },
  childRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  childRowMeta: {
    fontSize: 11.5,
    color: Daylight.inkMuted,
    fontFamily: MonoFont,
  },
  centerBox: {
    paddingVertical: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Daylight.inkBody,
    marginTop: 12,
  },
  emptyDesc: {
    fontSize: 13,
    color: Daylight.inkMuted,
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    backgroundColor: Daylight.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Daylight.border,
    padding: 20,
    ...EditorialShadow.elevated,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    marginBottom: 16,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: Daylight.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 46,
    fontSize: 15,
    color: Daylight.inkPrimary,
    backgroundColor: Daylight.canvas,
    marginBottom: 20,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  modalBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  modalCancelBtn: {
    backgroundColor: Daylight.subtle,
  },
  modalCancelText: {
    fontSize: 14,
    color: Daylight.inkSecondary,
  },
  modalConfirmBtn: {
    backgroundColor: Daylight.brandCta,
  },
  modalConfirmText: {
    fontSize: 14,
    color: '#ffffff',
    fontWeight: '600',
  },
});
