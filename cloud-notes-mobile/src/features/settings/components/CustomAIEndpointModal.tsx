import React from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Daylight } from '../../../constants/theme';
import { settingsStyles as styles } from '../settings.styles';

interface CustomAIEndpointModalProps {
  visible: boolean;
  aiBaseUrl: string;
  aiApiKey: string;
  aiModel: string;
  isTestingAI: boolean;
  isSavingAI: boolean;
  onChangeBaseUrl: (val: string) => void;
  onChangeApiKey: (val: string) => void;
  onChangeModel: (val: string) => void;
  onTestAI: () => void;
  onResetAI: () => void;
  onSave: () => void;
  onClose: () => void;
}

export default function CustomAIEndpointModal({
  visible,
  aiBaseUrl,
  aiApiKey,
  aiModel,
  isTestingAI,
  isSavingAI,
  onChangeBaseUrl,
  onChangeApiKey,
  onChangeModel,
  onTestAI,
  onResetAI,
  onSave,
  onClose,
}: CustomAIEndpointModalProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeaderRow}>
            <Text style={styles.modalTitle}>自定义 AI 兼容端点</Text>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={20} color={Daylight.inkSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.customModalScroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.modalDesc}>
              留空则默认使用主页所选系统网关模型；如需覆盖为私有 OpenAI 兼容端点，请填写以下字段：
            </Text>

            <Text style={styles.inputLabel}>接口地址 (Base URL)</Text>
            <TextInput
              style={styles.modalInput}
              value={aiBaseUrl}
              onChangeText={onChangeBaseUrl}
              placeholder="留空即使用系统默认网关"
              placeholderTextColor={Daylight.inkMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />

            <Text style={styles.inputLabel}>API 密钥 (API Key)</Text>
            <TextInput
              style={styles.modalInput}
              value={aiApiKey}
              onChangeText={onChangeApiKey}
              placeholder="留空即使用系统默认密钥"
              placeholderTextColor={Daylight.inkMuted}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
            />

            <Text style={styles.inputLabel}>覆盖模型 ID (Model)</Text>
            <TextInput
              style={styles.modalInput}
              value={aiModel}
              onChangeText={onChangeModel}
              placeholder="留空即使用主页选中的系统模型"
              placeholderTextColor={Daylight.inkMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />

            <View style={styles.modalSubActions}>
              <TouchableOpacity
                style={styles.subActionNeutralBtn}
                onPress={onTestAI}
                disabled={isTestingAI}
              >
                {isTestingAI ? (
                  <ActivityIndicator size="small" color={Daylight.brandCta} />
                ) : (
                  <Text style={styles.subActionNeutralText}>测试连通性</Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.subActionDangerBtn}
                onPress={onResetAI}
                disabled={isSavingAI}
              >
                <Text style={styles.subActionDangerText}>恢复系统默认</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>

          <View style={styles.modalActions}>
            <TouchableOpacity style={[styles.modalBtn, styles.modalCancelBtn]} onPress={onClose}>
              <Text style={styles.modalCancelText}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modalBtn, styles.modalConfirmBtn]}
              onPress={onSave}
              disabled={isSavingAI}
            >
              {isSavingAI ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={styles.modalConfirmText}>保存配置</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
