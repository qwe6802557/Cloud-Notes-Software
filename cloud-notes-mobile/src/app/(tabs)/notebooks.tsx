import React from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Daylight, HeaderDotOverlayStyle } from '../../constants/theme';
import DaylightBackdrop from '../../components/DaylightBackdrop';
import VaultUnlockModal from '../../components/VaultUnlockModal';
import ActionContextSheet from '../../components/ActionContextSheet';
import TextPromptModal from '../../components/TextPromptModal';
import { parseDisplayTitle } from '../../utils/noteSnippet';
import { notebooksStyles as styles } from '../../features/notebooks/notebooks.styles';
import {
  DEFAULT_GRID_LIMIT,
  useNotebooksManager,
} from '../../features/notebooks/hooks/useNotebooksManager';
import NotebookChildrenCard from '../../features/notebooks/components/NotebookChildrenCard';

export default function NotebooksScreen() {
  const insets = useSafeAreaInsets();
  const {
    notebooks,
    visibleNotebooks,
    selectedNotebook,
    selectedNbDisplayName,
    sortedChildren,
    isLoading,
    isLoadingItems,
    isRefreshing,
    showAllNotebooks,
    showVaultModal,
    contextSheet,
    promptConfig,
    loadNotebooks,
    handleSelectNotebookCard,
    handleNotebookLongPress,
    handleOpenInWorkspace,
    handleOpenCreateNotebook,
    handleOpenChildItem,
    handleCreateFirstNote,
    handlePromptConfirm,
    handleCloseVaultModal,
    handleVaultUnlocked,
    toggleShowAllNotebooks,
    closeContextSheet,
    closePromptModal,
  } = useNotebooksManager();

  return (
    <View style={styles.screenRoot}>
      <View style={HeaderDotOverlayStyle} />
      <DaylightBackdrop />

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
        {/* 顶栏标题与新建按钮 */}
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle}>笔记本</Text>
          <TouchableOpacity
            style={styles.createPillBtn}
            onPress={handleOpenCreateNotebook}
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
            {/* 双列笔记本空间网格 */}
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
                    style={[styles.gridCard, isSelected && styles.gridCardSelected]}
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
                onPress={toggleShowAllNotebooks}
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

            {/* 当前选中笔记本的顶层子项白卡 */}
            <NotebookChildrenCard
              selectedNotebook={selectedNotebook}
              items={sortedChildren}
              isLoading={isLoadingItems}
              onOpenInWorkspace={nb => void handleOpenInWorkspace(nb)}
              onCreateFirstNote={handleCreateFirstNote}
              onOpenItem={handleOpenChildItem}
            />
          </>
        )}
      </ScrollView>

      <VaultUnlockModal
        visible={showVaultModal}
        onClose={handleCloseVaultModal}
        onSuccess={handleVaultUnlocked}
      />

      <ActionContextSheet
        visible={Boolean(contextSheet)}
        title={contextSheet?.title}
        subtitle={contextSheet?.subtitle}
        items={contextSheet?.items || []}
        onClose={closeContextSheet}
      />

      <TextPromptModal
        visible={Boolean(promptConfig)}
        title={promptConfig?.title || ''}
        placeholder={promptConfig?.placeholder}
        defaultValue={promptConfig?.defaultValue}
        confirmLabel={promptConfig?.confirmLabel || '确定'}
        onClose={closePromptModal}
        onConfirm={handlePromptConfirm}
      />
    </View>
  );
}
