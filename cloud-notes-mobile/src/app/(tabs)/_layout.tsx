import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ColorValue, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Daylight } from '../../constants/theme';

interface TabIconProps {
  name: keyof typeof Ionicons.glyphMap;
  color: ColorValue;
  focused: boolean;
}

/** Stitch 极简线性底部导航图标 + 顶部 2.5px 钴蓝指示线 */
const TabIcon: React.FC<TabIconProps> = ({ name, color, focused }) => (
  <View style={tabStyles.iconCell}>
    {focused ? <View style={tabStyles.topIndicator} /> : null}
    <Ionicons name={name} size={20} color={color} />
  </View>
);

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const isIos = Platform.OS === 'ios';

  const bottomInset = insets.bottom > 0 ? insets.bottom : isIos ? 20 : 6;
  const tabHeight = 58 + bottomInset;

  return (
    <Tabs
      screenOptions={{
        animation: 'fade',
        lazy: true,
        freezeOnBlur: true,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: Daylight.brandCta,
        tabBarInactiveTintColor: Daylight.inkMuted,
        tabBarActiveBackgroundColor: 'transparent',
        tabBarInactiveBackgroundColor: 'transparent',
        tabBarStyle: {
          backgroundColor: Platform.OS === 'web' ? 'rgba(255, 255, 255, 0.96)' : Daylight.surface,
          borderTopColor: Daylight.border,
          borderTopWidth: 1,
          height: tabHeight,
          paddingTop: 0,
          paddingBottom: bottomInset,
          ...(Platform.OS === 'web'
            ? ({
                backdropFilter: 'blur(12px)',
                WebkitBackdropFilter: 'blur(12px)',
              } as any)
            : {}),
        },
        tabBarItemStyle: {
          flex: 1,
          height: '100%',
          justifyContent: 'center',
          alignItems: 'stretch',
          backgroundColor: 'transparent',
          paddingTop: 0,
        },
        tabBarButton: ({ ref, ...restProps }: any) => (
          <Pressable
            {...restProps}
            android_ripple={null}
            style={({ pressed }) => [
              restProps.style,
              {
                backgroundColor: 'transparent',
                opacity: pressed ? 0.72 : 1,
                cursor: 'pointer',
              },
            ]}
          />
        ),
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
          lineHeight: 14,
          marginTop: 1,
          marginBottom: 4,
        },
        headerShown: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: '全部笔记',
          tabBarLabel: '笔记',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="document-text-outline" color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="notebooks"
        options={{
          title: '笔记本',
          tabBarLabel: '笔记本',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="folder-outline" color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="stash"
        options={{
          title: '随心记',
          tabBarLabel: '随心记',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="paper-plane-outline" color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: '我的设置',
          tabBarLabel: '我的',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="person-circle-outline" color={color} focused={focused} />
          ),
        }}
      />
    </Tabs>
  );
}

const tabStyles = StyleSheet.create({
  iconCell: {
    width: '100%',
    height: 30,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 2,
    position: 'relative',
  },
  topIndicator: {
    position: 'absolute',
    top: 0,
    width: 28,
    height: 2.5,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
    backgroundColor: Daylight.brandCta,
  },
});
