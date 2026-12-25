import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Config } from '../../../constants/Config';
import { Daylight } from '../../../constants/theme';
import { settingsStyles as styles } from '../settings.styles';

interface ServerConfigModalProps {
  visible: boolean;
  serverUrl: string;
  customUrl: string;
  isTestingPing: boolean;
  onChangeUrl: (url: string) => void;
  onTestPing: (url: string) => void;
  onSave: () => void;
  onClose: () => void;
}

export default function ServerConfigModal({
  visible,
  serverUrl,
  customUrl,
  isTestingPing,
  onChangeUrl,
  onTestPing,
  onSave,
  onClose,
}: ServerConfigModalProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>后端服务节点配置</Text>
          <Text style={styles.modalDesc}>
            默认连接生产云端服务，支持切换局域网联调地址并即时探活：
          </Text>

          <TextInput
            style={styles.modalInput}
            value={customUrl}
            onChangeText={onChangeUrl}
            placeholder={Config.defaultServerUrl}
            placeholderTextColor={Daylight.inkMuted}
            autoCapitalize="none"
            autoCorrect={false}
          />

          <View style={styles.quickSelectRow}>
            <TouchableOpacity
              style={styles.quickChip}
              onPress={() => onChangeUrl(Config.defaultServerUrl)}
            >
              <Text style={styles.quickChipText}>生产节点</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.quickChip}
              onPress={() => onTestPing(customUrl || serverUrl)}
              disabled={isTestingPing}
            >
              {isTestingPing ? (
                <ActivityIndicator size="small" color={Daylight.brandCta} />
              ) : (
                <Text style={styles.quickChipText}>测试连通性</Text>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.modalActions}>
            <TouchableOpacity style={[styles.modalBtn, styles.modalCancelBtn]} onPress={onClose}>
              <Text style={styles.modalCancelText}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.modalBtn, styles.modalConfirmBtn]} onPress={onSave}>
              <Text style={styles.modalConfirmText}>保存生效</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
