import React from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Daylight, MonoFont } from '../constants/theme';

export const ICP_LICENSE_NUMBER = '蜀ICP备2026054363号-1';
export const ICP_OFFICIAL_URL = 'https://beian.miit.gov.cn/';

/**
 * 工信部 ICP 备案号合规外链（与 PC Web 端保持一致）
 */
export const MobileIcpLink: React.FC = () => {
  const handleOpen = () => {
    void Linking.openURL(ICP_OFFICIAL_URL);
  };

  return (
    <TouchableOpacity
      onPress={handleOpen}
      activeOpacity={0.7}
      style={styles.button}
      accessibilityRole="link"
      accessibilityLabel={`工信部备案号 ${ICP_LICENSE_NUMBER}`}
    >
      <Text style={styles.text}>{ICP_LICENSE_NUMBER}</Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontSize: 12,
    color: Daylight.inkMuted,
    fontFamily: MonoFont,
  },
});

export default MobileIcpLink;
