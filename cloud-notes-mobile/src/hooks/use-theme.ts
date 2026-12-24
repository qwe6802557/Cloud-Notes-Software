import { Colors } from '@/constants/theme';

// 移动端当前 19 屏主视觉统一采用 Daylight 浅色宪法，避免系统深色模式造成局部深黑弹窗撞色
export function useTheme() {
  return Colors.light;
}
