import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Daylight } from '../../constants/theme';
import { TocItem } from '../../features/noteDetail/noteMarkdownHelper';
import { companionStyles as styles } from './companion.styles';

export interface CompanionTocTabProps {
  tocList: TocItem[];
  onClose: () => void;
  onSelectTocItem: (item: TocItem) => void;
}

export default function CompanionTocTab({
  tocList,
  onClose,
  onSelectTocItem,
}: CompanionTocTabProps) {
  return (
    <ScrollView
      style={styles.scrollArea}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator
    >
      {tocList.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="list-outline" size={32} color={Daylight.borderStrong} />
          <Text style={styles.emptyTitle}>暂无大纲目录</Text>
          <Text style={styles.emptyDesc}>
            在正文中输入 # 标题 即可自动生成层级目录树
          </Text>
        </View>
      ) : (
        tocList.map((item, idx) => {
          const indent = Math.min((item.level - 1) * 14, 42);
          return (
            <TouchableOpacity
              key={`${idx}-${item.text}`}
              style={[styles.tocItemRow, { paddingLeft: 12 + indent }]}
              onPress={() => {
                onClose();
                onSelectTocItem(item);
              }}
              activeOpacity={0.75}
            >
              <View style={[styles.tocDot, item.level <= 2 && styles.tocDotPrimary]} />
              <Text
                style={[
                  styles.tocItemText,
                  item.level === 1 && styles.tocItemTextH1,
                  item.level === 2 && styles.tocItemTextH2,
                ]}
                numberOfLines={1}
              >
                {item.text}
              </Text>
              <Text style={styles.tocLevelBadge}>H{item.level}</Text>
            </TouchableOpacity>
          );
        })
      )}
    </ScrollView>
  );
}
