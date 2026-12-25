import React from 'react';
import { Platform, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

export interface DaylightBackdropProps {
  style?: StyleProp<ViewStyle>;
}

/**
 * 统一的日光编排光晕背景层，复用于首页、笔记本、随心记、设置、认证与 RAG 抽屉
 */
export default function DaylightBackdrop({ style }: DaylightBackdropProps) {
  return <View style={[styles.opticalWash, { pointerEvents: 'none' }, style]} />;
}

const styles = StyleSheet.create({
  opticalWash: {
    position: 'absolute',
    top: -110,
    right: -90,
    width: 300,
    height: 300,
    borderRadius: 150,
    ...(Platform.OS === 'web'
      ? ({
          backgroundImage:
            'radial-gradient(circle, rgba(24, 144, 255, 0.14) 0%, rgba(248, 250, 252, 0) 70%)',
          filter: 'blur(24px)',
        } as ViewStyle)
      : {
          backgroundColor: 'rgba(24, 144, 255, 0.045)',
        }),
  },
});
