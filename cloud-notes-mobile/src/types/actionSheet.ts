import { Ionicons } from '@expo/vector-icons';

export type HapticKind = 'light' | 'selection';

export interface ActionSheetItem {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  color?: string;
  onPress: () => void;
}

export interface ActionContextSheetProps {
  visible: boolean;
  title?: string;
  subtitle?: string;
  items: ActionSheetItem[];
  onClose: () => void;
}
