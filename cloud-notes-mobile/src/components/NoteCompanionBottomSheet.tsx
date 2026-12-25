import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Daylight } from '../constants/theme';
import { isItemWeaved } from '../utils/weavingUtils';
import {
  BacklinkEntry,
  BacklinksState,
  TocItem,
} from '../features/noteDetail/noteMarkdownHelper';
import { companionStyles as styles } from './companion/companion.styles';
import { useCompanionRadar } from './companion/useCompanionRadar';
import CompanionAITab from './companion/CompanionAITab';
import CompanionBacklinksTab from './companion/CompanionBacklinksTab';
import CompanionTocTab from './companion/CompanionTocTab';
import CompanionRadarTab from './companion/CompanionRadarTab';
import FullscreenGalaxyModal from './companion/FullscreenGalaxyModal';

export type CompanionTab = 'ai' | 'backlinks' | 'toc' | 'radar';
export type { TocItem, BacklinkEntry };

export interface NoteCompanionBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  noteId: string;
  noteTitle: string;
  noteContent: string;
  tocList: TocItem[];
  backlinksData: BacklinksState;
  initialTab?: CompanionTab;
  onSelectTocItem: (item: TocItem) => void;
  onOpenNote: (targetNoteId: string, title?: string) => void;
  onWeaveBacklink: (item: BacklinkEntry) => Promise<void> | void;
  onWeaveAllBacklinks: (items: BacklinkEntry[]) => Promise<void> | void;
  onOpenAIAction: (actionKey: string) => void;
  onOpenRAG?: () => void;
  isWeaving?: boolean;
}

/**
 * 阅读页四合一知识伴侣抽屉（RAG 问答 / 反向双链 / 大纲 / 局部图谱）
 */
export default function NoteCompanionBottomSheet({
  visible,
  onClose,
  noteId,
  noteTitle,
  noteContent,
  tocList,
  backlinksData,
  initialTab = 'backlinks',
  onSelectTocItem,
  onOpenNote,
  onWeaveBacklink,
  onWeaveAllBacklinks,
  onOpenAIAction,
  onOpenRAG,
  isWeaving = false,
}: NoteCompanionBottomSheetProps) {
  const { height: windowHeight } = useWindowDimensions();
  const [activeTab, setActiveTab] = useState<CompanionTab>(initialTab);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      setActiveTab(initialTab);
    }, 0);
    return () => clearTimeout(timer);
  }, [visible, initialTab]);

  const {
    radarFocusId,
    radarFocusTitle,
    isDepth2,
    setIsDepth2,
    radarLoading,
    radarNodes,
    radarLinks,
    neighborNodes,
    selectedNode,
    setSelectedNode,
    selectedNodeRelation,
    isFullScreenGalaxy,
    setIsFullScreenGalaxy,
    handleFocusAsCenter,
    handleResetFocus,
  } = useCompanionRadar({
    visible,
    isRadarActive: activeTab === 'radar',
    noteId,
    noteTitle,
  });

  const unweavedBacklinks = useMemo(
    () => (backlinksData.backlinks || []).filter(item => !isItemWeaved(noteContent, item.title)),
    [backlinksData.backlinks, noteContent]
  );

  const totalBacklinksCount = backlinksData.totalCount || 0;

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType="slide"
        onRequestClose={onClose}
      >
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback onPress={onClose}>
            <View style={styles.backdropDismissArea} />
          </TouchableWithoutFeedback>

          <View
            style={[
              styles.sheetContainer,
              {
                maxHeight: windowHeight * 0.76,
                minHeight: windowHeight * 0.48,
              },
            ]}
          >
            <View style={styles.handleBarRow}>
              <View style={styles.handleSpacer} />
              <View style={styles.dragHandle} />
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={onClose}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityLabel="收起伴读抽屉"
              >
                <Ionicons name="close" size={18} color={Daylight.inkSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.tabsBar} accessibilityRole="tablist">
              <TouchableOpacity
                style={[styles.tabBtn, activeTab === 'ai' && styles.tabBtnActive]}
                onPress={() => setActiveTab('ai')}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeTab === 'ai' }}
              >
                <Text numberOfLines={1} style={[styles.tabText, activeTab === 'ai' && styles.tabTextActive]}>
                  RAG 问答
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.tabBtn, activeTab === 'backlinks' && styles.tabBtnActive]}
                onPress={() => setActiveTab('backlinks')}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeTab === 'backlinks' }}
              >
                <Text
                  numberOfLines={1}
                  style={[styles.tabText, activeTab === 'backlinks' && styles.tabTextActive]}
                >
                  {totalBacklinksCount > 0 ? `反向双链 ${totalBacklinksCount}` : '反向双链'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.tabBtn, activeTab === 'toc' && styles.tabBtnActive]}
                onPress={() => setActiveTab('toc')}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeTab === 'toc' }}
              >
                <Text numberOfLines={1} style={[styles.tabText, activeTab === 'toc' && styles.tabTextActive]}>
                  {tocList.length > 0 ? `大纲 ${tocList.length}` : '大纲'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.tabBtn, activeTab === 'radar' && styles.tabBtnActive]}
                onPress={() => setActiveTab('radar')}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeTab === 'radar' }}
              >
                <Text numberOfLines={1} style={[styles.tabText, activeTab === 'radar' && styles.tabTextActive]}>
                  局部图谱
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.bodyContainer}>
              {activeTab === 'ai' ? (
                <CompanionAITab
                  onClose={onClose}
                  onOpenAIAction={onOpenAIAction}
                  onOpenRAG={onOpenRAG}
                />
              ) : null}

              {activeTab === 'backlinks' ? (
                <CompanionBacklinksTab
                  noteTitle={noteTitle}
                  noteContent={noteContent}
                  backlinksData={backlinksData}
                  unweavedBacklinks={unweavedBacklinks}
                  isWeaving={isWeaving}
                  onClose={onClose}
                  onOpenNote={onOpenNote}
                  onWeaveBacklink={onWeaveBacklink}
                  onWeaveAllBacklinks={onWeaveAllBacklinks}
                  onSwitchToRadar={() => setActiveTab('radar')}
                />
              ) : null}

              {activeTab === 'toc' ? (
                <CompanionTocTab
                  tocList={tocList}
                  onClose={onClose}
                  onSelectTocItem={onSelectTocItem}
                />
              ) : null}

              {activeTab === 'radar' ? (
                <CompanionRadarTab
                  noteId={noteId}
                  radarFocusId={radarFocusId}
                  radarFocusTitle={radarFocusTitle}
                  isDepth2={isDepth2}
                  onChangeDepth2={setIsDepth2}
                  radarLoading={radarLoading}
                  radarNodes={radarNodes}
                  radarLinks={radarLinks}
                  neighborNodes={neighborNodes}
                  selectedNode={selectedNode}
                  selectedNodeRelation={selectedNodeRelation}
                  onSelectNode={setSelectedNode}
                  onResetFocus={handleResetFocus}
                  onFocusAsCenter={handleFocusAsCenter}
                  onOpenFullscreen={() => setIsFullScreenGalaxy(true)}
                  onNavigateNote={(targetId, title) => {
                    onClose();
                    onOpenNote(targetId, title);
                  }}
                />
              ) : null}
            </View>
          </View>
        </View>
      </Modal>

      <FullscreenGalaxyModal
        visible={isFullScreenGalaxy}
        radarFocusId={radarFocusId}
        radarFocusTitle={radarFocusTitle}
        isDepth2={isDepth2}
        onChangeDepth2={setIsDepth2}
        radarNodes={radarNodes}
        radarLinks={radarLinks}
        selectedNode={selectedNode}
        selectedNodeRelation={selectedNodeRelation}
        onSelectNode={setSelectedNode}
        onResetFocus={handleResetFocus}
        onFocusAsCenter={handleFocusAsCenter}
        onClose={() => setIsFullScreenGalaxy(false)}
        onNavigateNote={(targetId, title) => {
          setIsFullScreenGalaxy(false);
          onClose();
          onOpenNote(targetId, title);
        }}
      />
    </>
  );
}
