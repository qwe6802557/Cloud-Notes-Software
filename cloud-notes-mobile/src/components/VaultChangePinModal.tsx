import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as authApi from '../api/authApi';
import { Daylight, EditorialShadow } from '../constants/theme';
import * as cryptoVault from '../utils/cryptoVault';

export interface VaultChangePinModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

/**
 * 移动端安全箱主密码修改弹窗（基于 DEK/KEK 重包装，存量加密笔记无需重加密即可用新密码解密）
 */
export default function VaultChangePinModal(props: VaultChangePinModalProps) {
  if (!props.visible) return null;
  return <VaultChangePinModalContent onClose={props.onClose} onSuccess={props.onSuccess} />;
}

function VaultChangePinModalContent({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [loginPassword, setLoginPassword] = useState('');
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [hint, setHint] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async () => {
    if (!loginPassword) {
      setErrorMsg('请输入当前账号登录密码');
      return;
    }
    if (!oldPin.trim()) {
      setErrorMsg('请输入原安全箱密码');
      return;
    }
    if (newPin.trim().length < 4) {
      setErrorMsg('新安全箱密码至少 4 位');
      return;
    }
    if (newPin !== confirmPin) {
      setErrorMsg('两次输入的新安全密码不一致');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg('');
      const statusRes = await authApi.getVaultStatus();
      const currentSalt = statusRes?.data?.salt;
      if (!currentSalt) {
        throw new Error('未能读取当前安全箱盐值，请重试');
      }
      const rotated = await cryptoVault.rotateVaultEnvelope(
        oldPin.trim(),
        currentSalt,
        statusRes.data.wrappedKey || null,
        newPin.trim()
      );
      const updateRes = await authApi.updateVault({
        loginPassword,
        oldPin: oldPin.trim(),
        newPin: newPin.trim(),
        hint: hint.trim(),
        salt: rotated.salt,
        wrappedKey: rotated.wrappedKey,
      });
      if (updateRes.code !== 200) {
        throw new Error(updateRes.message || '修改安全箱密码失败');
      }
      cryptoVault.clearSessionKey();
      onSuccess();
    } catch (err: any) {
      setErrorMsg(err?.message || '修改安全箱密码失败，请确认密码是否正确');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.iconCircle}>
              <Ionicons name="key-outline" size={20} color={Daylight.amber} />
            </View>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>修改安全箱密码</Text>
              <Text style={styles.subtitle}>重包装主密钥，历史密文保持无损可读</Text>
            </View>
          </View>

          <TextInput
            style={styles.input}
            value={loginPassword}
            onChangeText={setLoginPassword}
            placeholder="当前账号登录密码"
            placeholderTextColor={Daylight.inkMuted}
            secureTextEntry
            autoCapitalize="none"
          />
          <TextInput
            style={styles.input}
            value={oldPin}
            onChangeText={setOldPin}
            placeholder="原安全箱密码"
            placeholderTextColor={Daylight.inkMuted}
            secureTextEntry
            autoCapitalize="none"
          />
          <TextInput
            style={styles.input}
            value={newPin}
            onChangeText={setNewPin}
            placeholder="新安全箱密码（至少 4 位）"
            placeholderTextColor={Daylight.inkMuted}
            secureTextEntry
            autoCapitalize="none"
          />
          <TextInput
            style={styles.input}
            value={confirmPin}
            onChangeText={setConfirmPin}
            placeholder="确认新安全箱密码"
            placeholderTextColor={Daylight.inkMuted}
            secureTextEntry
            autoCapitalize="none"
          />
          <TextInput
            style={styles.input}
            value={hint}
            onChangeText={setHint}
            placeholder="密码提示（可选）"
            placeholderTextColor={Daylight.inkMuted}
          />

          {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={submitting}>
              <Text style={styles.cancelText}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.confirmBtn, submitting && styles.confirmBtnDisabled]}
              onPress={() => void handleSubmit()}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={Daylight.surface} />
              ) : (
                <Text style={styles.confirmText}>确认修改</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: Daylight.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Daylight.border,
    padding: 20,
    gap: 10,
    ...EditorialShadow.card,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 4,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: Daylight.amberTint,
    borderWidth: 1,
    borderColor: Daylight.amberBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: {
    flex: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: Daylight.inkPrimary,
  },
  subtitle: {
    fontSize: 12,
    color: Daylight.inkSecondary,
    marginTop: 2,
  },
  input: {
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Daylight.border,
    backgroundColor: Daylight.canvas,
    paddingHorizontal: 12,
    fontSize: 14,
    color: Daylight.inkPrimary,
  },
  errorText: {
    fontSize: 12,
    color: Daylight.crimson,
    marginTop: 2,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  cancelBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Daylight.border,
    backgroundColor: Daylight.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: Daylight.inkSecondary,
  },
  confirmBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    backgroundColor: Daylight.brandCta,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnDisabled: {
    opacity: 0.65,
  },
  confirmText: {
    fontSize: 14,
    fontWeight: '600',
    color: Daylight.surface,
  },
});
