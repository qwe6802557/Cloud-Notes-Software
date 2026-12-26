import React, { useEffect, useRef, useState } from 'react';
import { Button, Radio, Select, Tooltip, message } from 'antd';
import {
    CloseOutlined,
    CustomerServiceOutlined,
    DownloadOutlined,
    ReloadOutlined
} from '@ant-design/icons';
import { generateNotePodcast, resolveCloudNotesAssetUrl } from '@/api/aiTools';
import './index.less';

const VOICE_OPTIONS = [
    { label: '晓晓女声', value: 'zh-CN-XiaoxiaoNeural' },
    { label: '云希男声', value: 'zh-CN-YunxiNeural' },
    { label: '云健新闻', value: 'zh-CN-YunjianNeural' }
];

const SPEED_OPTIONS = [1.0, 1.25, 1.5, 2.0];

/**
 * 笔记语音播客浮动播放条（零成本 Edge-TTS，支持极速清洗朗读与 AI 播客脚本两种模式）
 */
const NotePodcastPlayerBar = ({
    visible,
    onClose,
    noteId,
    noteTitle = '',
    noteContent = '',
    isEncrypted = false
}) => {
    const [voice, setVoice] = useState('zh-CN-XiaoxiaoNeural');
    const [mode, setMode] = useState('direct');
    const [playbackRate, setPlaybackRate] = useState(1.0);
    const [generating, setGenerating] = useState(false);
    const [audioMeta, setAudioMeta] = useState(null);
    const audioRef = useRef(null);

    useEffect(() => {
        if (audioRef.current) {
            audioRef.current.playbackRate = playbackRate;
        }
    }, [playbackRate, audioMeta]);

    useEffect(() => {
        setAudioMeta(null);
    }, [noteId]);

    if (!visible) return null;

    const handleGenerate = async () => {
        if (!noteContent || noteContent.trim().length < 2) {
            message.warning('当前笔记正文为空，无法合成语音播客');
            return;
        }
        setGenerating(true);
        try {
            const res = await generateNotePodcast({
                noteId,
                title: noteTitle || '个人笔记',
                content: noteContent,
                voice,
                speed: 1.0,
                mode,
                allowDecryptedExport: Boolean(isEncrypted)
            });
            const data = res?.data || res;
            setAudioMeta({
                ...data,
                resolvedUrl: resolveCloudNotesAssetUrl(data.localAudioUrl || data.audioUrl)
            });
            message.success('语音播客已合成，点击即可收听');
        } catch (err) {
            message.error(err?.message || '语音播客合成失败');
        } finally {
            setGenerating(false);
        }
    };

    const handleCycleSpeed = () => {
        const nextIdx = (SPEED_OPTIONS.indexOf(playbackRate) + 1) % SPEED_OPTIONS.length;
        setPlaybackRate(SPEED_OPTIONS[nextIdx]);
    };

    return (
        <div className="note-podcast-bar" role="region" aria-label="笔记语音播客播放器">
            <div className="podcast-bar-left">
                <span className="podcast-icon-pill">
                    <CustomerServiceOutlined />
                </span>
                <div className="podcast-meta">
                    <div className="podcast-title">AI 语音播客 · {noteTitle || '当前笔记'}</div>
                    <div className="podcast-controls-row">
                        <Select
                            size="small"
                            value={voice}
                            onChange={setVoice}
                            options={VOICE_OPTIONS}
                            disabled={generating}
                            style={{ width: 110 }}
                        />
                        <Radio.Group
                            size="small"
                            value={mode}
                            onChange={e => setMode(e.target.value)}
                            disabled={generating}
                            optionType="button"
                            options={[
                                { label: '极速朗读', value: 'direct' },
                                { label: 'AI 播客稿', value: 'podcast_script' }
                            ]}
                        />
                        <Button
                            size="small"
                            type="primary"
                            icon={audioMeta ? <ReloadOutlined /> : <CustomerServiceOutlined />}
                            loading={generating}
                            onClick={handleGenerate}
                        >
                            {audioMeta ? '重新合成' : '生成播客'}
                        </Button>
                    </div>
                </div>
            </div>

            <div className="podcast-bar-right">
                {audioMeta?.resolvedUrl ? (
                    <>
                        <audio
                            ref={audioRef}
                            src={audioMeta.resolvedUrl}
                            controls
                            autoPlay
                            className="podcast-native-audio"
                        />
                        <Tooltip title="切换播放倍速">
                            <Button size="small" onClick={handleCycleSpeed} className="podcast-speed-btn">
                                {playbackRate}x
                            </Button>
                        </Tooltip>
                        <Tooltip title="下载 MP3 音频">
                            <Button
                                size="small"
                                icon={<DownloadOutlined />}
                                href={audioMeta.resolvedUrl}
                                download={`${(noteTitle || 'podcast').replace(/[\\/:*?"<>|]/g, '_')}.mp3`}
                            />
                        </Tooltip>
                    </>
                ) : (
                    <span className="podcast-idle-hint">
                        零成本 Edge-TTS，自动清洗代码块与 Markdown 符号
                    </span>
                )}
            </div>
            <Tooltip title="收起播客条">
                <Button
                    type="text"
                    size="small"
                    icon={<CloseOutlined />}
                    onClick={onClose}
                    className="podcast-close-btn"
                    aria-label="收起播客条"
                />
            </Tooltip>
        </div>
    );
};

export default NotePodcastPlayerBar;
