import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { generateNotePodcast, NotePodcastResult } from '../../../api/aiApi';
import { Daylight } from '../../../constants/theme';
import { getErrorMessage, showNotice } from '../../../utils/uiFeedback';
import { podcastSheetStyles as styles } from './NotePodcastSheet.styles';

interface NotePodcastSheetProps {
  visible: boolean;
  onClose: () => void;
  serverUrl: string;
  noteId?: string;
  noteTitle: string;
  noteContent: string;
  isEncrypted?: boolean;
}

const VOICES = [
  { label: '晓晓女声', value: 'zh-CN-XiaoxiaoNeural' },
  { label: '云希男声', value: 'zh-CN-YunxiNeural' },
];

const SPEEDS = [1.0, 1.25, 1.5];

/**
 * 移动端通勤语音播客底部弹窗（零原生依赖，兼容 Expo OTA 热更新）
 */
export default function NotePodcastSheet({
  visible,
  onClose,
  serverUrl,
  noteId,
  noteTitle,
  noteContent,
  isEncrypted = false,
}: NotePodcastSheetProps) {
  const [voice, setVoice] = useState('zh-CN-XiaoxiaoNeural');
  const [speed, setSpeed] = useState(1.0);
  const [mode, setMode] = useState<'direct' | 'podcast_script'>('direct');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<NotePodcastResult | null>(null);

  const resolveAudioUrl = (res: NotePodcastResult): string => {
    const rel = res.localAudioUrl || res.audioUrl;
    if (/^https?:\/\//i.test(rel)) return rel;
    const origin = (serverUrl || 'https://notes.yanggenbwebsite.site').replace(/\/+$/, '');
    return `${origin}${rel.startsWith('/') ? rel : `/${rel}`}`;
  };

  const handleGenerate = async () => {
    if (!noteContent.trim()) {
      showNotice('无法生成播客', '当前笔记正文为空，请先输入正文内容');
      return;
    }
    setLoading(true);
    try {
      const resp = await generateNotePodcast({
        noteId,
        title: noteTitle,
        content: noteContent,
        voice,
        speed,
        mode,
        allowDecryptedExport: Boolean(isEncrypted),
      });
      if (resp?.data) {
        setResult(resp.data);
        showNotice('语音播客已合成', '可点击下方按钮立即收听 MP3 或复制音频链接');
      }
    } catch (err) {
      showNotice('语音播客合成失败', getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handlePlay = async () => {
    if (!result) return;
    const url = resolveAudioUrl(result);
    await WebBrowser.openBrowserAsync(url);
  };

  const handleCopyUrl = async () => {
    if (!result) return;
    await Clipboard.setStringAsync(resolveAudioUrl(result));
    showNotice('已复制', '音频播放地址已复制到剪贴板');
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={e => e.stopPropagation()}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Ionicons name="headset-outline" size={20} color={Daylight.brandCta} />
              <Text style={styles.title} numberOfLines={1}>
                通勤语音播客 · {noteTitle || '当前笔记'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} accessibilityLabel="关闭播客弹窗">
              <Ionicons name="close" size={22} color={Daylight.inkSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            <View>
              <Text style={styles.sectionLabel}>发音人</Text>
              <View style={styles.pillRow}>
                {VOICES.map(item => (
                  <TouchableOpacity
                    key={item.value}
                    style={[styles.pill, voice === item.value && styles.pillActive]}
                    onPress={() => setVoice(item.value)}
                  >
                    <Text style={[styles.pillText, voice === item.value && styles.pillTextActive]}>
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View>
              <Text style={styles.sectionLabel}>模式与语速</Text>
              <View style={styles.pillRow}>
                <TouchableOpacity
                  style={[styles.pill, mode === 'direct' && styles.pillActive]}
                  onPress={() => setMode('direct')}
                >
                  <Text style={[styles.pillText, mode === 'direct' && styles.pillTextActive]}>
                    极速朗读
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.pill, mode === 'podcast_script' && styles.pillActive]}
                  onPress={() => setMode('podcast_script')}
                >
                  <Text style={[styles.pillText, mode === 'podcast_script' && styles.pillTextActive]}>
                    AI 播客讲稿
                  </Text>
                </TouchableOpacity>
                {SPEEDS.map(sp => (
                  <TouchableOpacity
                    key={sp}
                    style={[styles.pill, speed === sp && styles.pillActive]}
                    onPress={() => setSpeed(sp)}
                  >
                    <Text style={[styles.pillText, speed === sp && styles.pillTextActive]}>
                      {sp}x
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {result && (
              <View style={styles.resultCard}>
                <Text style={styles.resultMeta}>
                  预计时长约 {result.estimatedDurationSec} 秒 · {result.scriptCharCount} 字
                </Text>
                <Text style={styles.resultPreview} numberOfLines={4}>
                  {result.scriptPreview}
                </Text>
              </View>
            )}
          </ScrollView>

          <View style={styles.actionRow}>
            {result ? (
              <>
                <TouchableOpacity style={styles.primaryBtn} onPress={() => void handlePlay()}>
                  <Ionicons name="play" size={17} color="#FFFFFF" />
                  <Text style={styles.primaryBtnText} numberOfLines={1}>
                    收听 MP3
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.secondaryBtn} onPress={() => void handleCopyUrl()}>
                  <Ionicons name="link-outline" size={16} color={Daylight.inkPrimary} />
                  <Text style={styles.secondaryBtnText} numberOfLines={1}>
                    复制链接
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.iconOnlyBtn}
                  disabled={loading}
                  onPress={() => void handleGenerate()}
                  accessibilityLabel="重新合成"
                >
                  <Ionicons name="refresh-outline" size={16} color={Daylight.inkPrimary} />
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity
                style={styles.primaryBtn}
                disabled={loading}
                onPress={() => void handleGenerate()}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Ionicons name="headset-outline" size={18} color="#FFFFFF" />
                )}
                <Text style={styles.primaryBtnText} numberOfLines={1}>
                  {loading ? '正在合成语音播客...' : '生成语音播客 (Edge-TTS)'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
