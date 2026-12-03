import React, { useCallback, useState, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as notesApi from '../../api/notesApi';
import { Notebook } from '../../api/types';
import { Daylight, EditorialShadow, MonoFont } from '../../constants/theme';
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
import {
  getNotebooksDataVersion,
  markNotebooksDataDirty,
  markNotebookSelected,
  markNotesDataDirty,
} from '../../utils/notebookNavigationHelper';

export default function NotebooksScreen() {
  const router = useRouter();

  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // SWR 保活控制器：初次挂载展示全屏菊花，后续切 Tab 聚焦就地复用内存态
  const hasLoadedOnceRef = useRef(false);
  const lastFetchTimeRef = useRef(0);
  const loadedNotebooksVersionRef = useRef(-1);

  // 新建笔记本弹窗
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newNotebookTitle, setNewNotebookTitle] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  // 安全箱解锁弹窗
  const [showVaultModal, setShowVaultModal] = useState(false);
  const [pendingEncryptNotebook, setPendingEncryptNotebook] = useState<Notebook | null>(null);

  // 长按动作面板与文本输入弹窗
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

  const loadNotebooks = useCallback(async (isRefresh = false) => {
    const isFirstLoad = !hasLoadedOnceRef.current;
    const now = Date.now();
    const currentVersion = getNotebooksDataVersion();
    const hasMutations = currentVersion !== loadedNotebooksVersionRef.current;

    // SWR 限流：已有缓存数据、无变更标记、非手动下拉刷新且 30 秒内聚焦不重复请求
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
        setNotebooks(res.data);
        lastFetchTimeRef.current = Date.now();
        loadedNotebooksVersionRef.current = getNotebooksDataVersion();
      }
    } catch (e: any) {
      console.warn('Fetch notebooks failed:', e.message);
    } finally {
      hasLoadedOnceRef.current = true;
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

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
      showNotice('操作失败', err.message || '网络异常');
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
    const nbTitle = notebook.title || notebook.name || '笔记本';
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
            defaultValue: nbTitle,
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
      subtitle: isDefaultNb ? '默认笔记本' : '笔记本',
      items,
    });
  };

  useFocusEffect(
    useCallback(() => {
      loadNotebooks();
    }, [loadNotebooks])
  );

  const handleSelectNotebook = async (notebook: Notebook) => {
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
        loadNotebooks(true);
        Alert.alert('成功', '笔记本创建成功');
      } else {
        throw new Error(res.message);
      }
    } catch (e: any) {
      Alert.alert('创建失败', e.message || '网络异常');
    } finally {
      setIsCreating(false);
    }
  };

  const renderNotebookItem = ({ item, index }: { item: Notebook; index: number }) => {
    const isDefault = index === 0;
    return (
      <TouchableOpacity
        style={[styles.notebookCard, isDefault && styles.notebookCardDefault]}
        onPress={() => handleSelectNotebook(item)}
        onLongPress={() => handleNotebookLongPress(item)}
        delayLongPress={400}
        activeOpacity={0.7}
      >
        <View
          style={[
            styles.iconContainer,
            item.isEncrypted && styles.iconContainerVault,
          ]}
        >
          <Ionicons
            name={item.isEncrypted ? 'lock-closed-outline' : 'folder-outline'}
            size={20}
            color={item.isEncrypted ? Daylight.amber : Daylight.brandCta}
          />
        </View>

        <View style={styles.itemInfo}>
          <View style={styles.itemTitleRow}>
            <Text style={styles.itemTitle} numberOfLines={1}>
              {item.title || item.name}
            </Text>
            {isDefault ? (
              <View style={styles.defaultBadge}>
                <Text style={styles.defaultBadgeText}>默认</Text>
              </View>
            ) : null}
            {item.isEncrypted ? (
              <View style={styles.vaultBadge}>
                <Text style={styles.vaultBadgeText}>端到端加密</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.itemSub}>点击进入工作台 · 长按管理归档</Text>
        </View>

        <View style={styles.rightAction}>
          <Ionicons name="chevron-forward" size={16} color={Daylight.inkMuted} />
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      {/* 顶部操作条 */}
      <View style={styles.topActionRow}>
        <Text style={styles.countText}>
          共 <Text style={styles.monoCount}>{notebooks.length}</Text> 个笔记本
        </Text>
        <TouchableOpacity
          style={styles.createBtn}
          onPress={() => setShowCreateModal(true)}
          activeOpacity={0.8}
        >
          <Ionicons name="add" size={18} color="#ffffff" />
          <Text style={styles.createBtnText}>新建笔记本</Text>
        </TouchableOpacity>
      </View>

      {/* 列表 */}
      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#1890ff" />
        </View>
      ) : (
        <FlatList
          data={notebooks}
          keyExtractor={item => item._id}
          renderItem={renderNotebookItem}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadNotebooks(true)}
              colors={['#1890ff']}
              tintColor="#1890ff"
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Ionicons name="folder-open-outline" size={56} color="#cbd5e1" />
              <Text style={styles.emptyTitle}>暂无笔记本</Text>
              <Text style={styles.emptyDesc}>点击右上角“新建笔记本”开始组织归档</Text>
            </View>
          }
        />
      )}

      {/* 新建笔记本弹窗 */}
      {showCreateModal && (
        <Modal visible={showCreateModal} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>新建笔记本</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="请输入笔记本标题 (如：面试复习、读书笔记)"
                placeholderTextColor="#94a3b8"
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
                  onPress={handleCreateNotebook}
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
      )}
      {/* 安全箱解锁弹窗 */}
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

      {/* 长按笔记本上下文菜单 */}
      <ActionContextSheet
        visible={Boolean(contextSheet)}
        title={contextSheet?.title}
        subtitle={contextSheet?.subtitle}
        items={contextSheet?.items || []}
        onClose={() => setContextSheet(null)}
      />

      {/* 重命名笔记本 / 新建文件夹输入弹窗 */}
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
              showNotice('已创建', `已在「${nb.title || nb.name}」创建文件夹`);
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
  container: {
    flex: 1,
    backgroundColor: Daylight.canvas,
  },
  topActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Daylight.border,
    backgroundColor: Daylight.canvas,
  },
  countText: {
    fontSize: 13,
    color: Daylight.inkSecondary,
    fontWeight: '500',
  },
  monoCount: {
    fontFamily: MonoFont,
    fontWeight: '700',
    color: Daylight.inkPrimary,
  },
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.brandCta,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
    gap: 4,
  },
  createBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  listContent: {
    padding: 16,
    paddingBottom: 40,
  },
  notebookCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.surface,
    paddingHorizontal: 16,
    paddingVertical: 15,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Daylight.border,
    marginBottom: 11,
    ...EditorialShadow.card,
  },
  notebookCardDefault: {
    borderColor: Daylight.brandSoft,
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: Daylight.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 13,
  },
  iconContainerVault: {
    backgroundColor: Daylight.amberTint,
  },
  itemInfo: {
    flex: 1,
  },
  itemTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 3,
  },
  itemTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    flexShrink: 1,
  },
  defaultBadge: {
    backgroundColor: Daylight.emeraldTint,
    borderWidth: 1,
    borderColor: Daylight.emeraldBorder,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  defaultBadgeText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: Daylight.emeraldInk,
  },
  vaultBadge: {
    backgroundColor: Daylight.amberTint,
    borderWidth: 1,
    borderColor: Daylight.amberBorder,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  vaultBadgeText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: Daylight.amberInk,
  },
  itemSub: {
    fontSize: 12,
    color: Daylight.inkMuted,
  },
  rightAction: {
    paddingLeft: 8,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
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
