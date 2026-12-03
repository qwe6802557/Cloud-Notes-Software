import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Daylight } from '../constants/theme';

interface MobileBrandLogoProps {
  /** 徽标方框尺寸（像素） */
  size?: number;
  /** 是否展示品牌文字组合 */
  withText?: boolean;
  /** 是否追加英文副标 */
  showEnglish?: boolean;
}

/**
 * Architectural 囧 Monogram 移动端几何品牌徽标（与 PC 端 BrandLogo 视觉同源）
 */
export const MobileBrandLogo: React.FC<MobileBrandLogoProps> = ({
  size = 30,
  withText = false,
  showEnglish = true,
}) => {
  const radius = Math.round(size * 0.28);
  const frameInset = Math.max(4, Math.round(size * 0.19));
  const frameSize = size - frameInset * 2;
  const stroke = Math.max(1.5, Number((size * 0.065).toFixed(1)));
  const beamWidth = Math.max(4, Math.round(frameSize * 0.34));
  const nodeSize = Math.max(4, Math.round(frameSize * 0.32));

  return (
    <View style={styles.row}>
      <View
        style={[
          styles.badge,
          {
            width: size,
            height: size,
            borderRadius: radius,
          },
        ]}
        accessibilityLabel="囧人云笔记品牌图标"
      >
        <View
          style={[
            styles.windowFrame,
            {
              width: frameSize,
              height: frameSize,
              borderRadius: Math.max(3, Math.round(frameSize * 0.22)),
              borderWidth: stroke,
            },
          ]}
        >
          <View style={styles.beamsRow}>
            <View
              style={[
                styles.beam,
                {
                  width: beamWidth,
                  height: stroke,
                  transform: [{ rotate: '-32deg' }],
                },
              ]}
            />
            <View
              style={[
                styles.beam,
                {
                  width: beamWidth,
                  height: stroke,
                  transform: [{ rotate: '32deg' }],
                },
              ]}
            />
          </View>
          <View
            style={[
              styles.knowledgeNode,
              {
                width: nodeSize,
                height: nodeSize,
                borderRadius: Math.max(1.5, Math.round(nodeSize * 0.24)),
              },
            ]}
          />
        </View>
      </View>

      {withText ? (
        <View style={styles.textRow}>
          <Text style={styles.cnText}>囧人云笔记</Text>
          {showEnglish ? <Text style={styles.enText}> · Cloud Notes</Text> : null}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  badge: {
    backgroundColor: Daylight.brandCta,
    borderWidth: 1,
    borderColor: Daylight.brandAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  windowFrame: {
    borderColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  beamsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    marginTop: 1,
  },
  beam: {
    backgroundColor: '#ffffff',
    borderRadius: 1,
  },
  knowledgeNode: {
    backgroundColor: '#ffffff',
    marginBottom: 1,
  },
  textRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  cnText: {
    fontSize: 16,
    fontWeight: '700',
    color: Daylight.inkPrimary,
    letterSpacing: -0.3,
  },
  enText: {
    fontSize: 13,
    fontWeight: '500',
    color: Daylight.inkSecondary,
  },
});

export default MobileBrandLogo;
