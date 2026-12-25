import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Alert, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Updates from 'expo-updates';
import appConfig from '../../app.json';
import { checkAppUpdate, AppUpdateData } from '../api/updateApi';
import { getErrorMessage } from '../utils/uiFeedback';

interface ExpoManifestShape {
  metadata?: { buildNumber?: number | string };
  extra?: {
    expoClient?: {
      version?: string;
      android?: { versionCode?: number };
      ios?: { buildNumber?: number | string };
    };
  };
}

interface UpdateContextType {
  currentVersion: string;
  currentBuildNumber: number;
  isChecking: boolean;
  hasUpdate: boolean;
  updateData: AppUpdateData | null;
  isModalVisible: boolean;
  isDownloading: boolean;
  downloadProgress: number;
  downloadedBytes: number;
  totalBytes: number;
  isCompleted: boolean;
  checkForUpdates: (isManual?: boolean) => Promise<void>;
  startUpdate: () => Promise<void>;
  dismissModal: () => void;
  openInstallPermissionSettings: () => Promise<void>;
}

const UpdateContext = createContext<UpdateContextType | null>(null);

export const UpdateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const manifestObj = (Updates.manifest as ExpoManifestShape | null) || {};
  const manifestMeta = manifestObj.metadata || {};
  const manifestClient = manifestObj.extra?.expoClient || {};

  const currentVersion =
    manifestClient.version || Constants.expoConfig?.version || appConfig.expo.version;
  const currentBuildNumber =
    Number(
      manifestMeta.buildNumber ||
        (Platform.OS === 'android'
          ? manifestClient.android?.versionCode ??
            Constants.expoConfig?.android?.versionCode ??
            appConfig.expo.android.versionCode
          : manifestClient.ios?.buildNumber ?? Constants.expoConfig?.ios?.buildNumber)
    ) || 1;

  const isCheckingRef = useRef(false);
  const reloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [hasUpdate, setHasUpdate] = useState(false);
  const [updateData, setUpdateData] = useState<AppUpdateData | null>(null);
  const [isModalVisible, setIsModalVisible] = useState(false);

  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [isCompleted, setIsCompleted] = useState(false);

  useEffect(() => () => {
    if (reloadTimerRef.current) {
      clearTimeout(reloadTimerRef.current);
      reloadTimerRef.current = null;
    }
  }, []);

  /**
   * 检查应用更新（普通热更静默后台拉取，强更/原生升级/手动检测弹窗展示）
   */
  const checkForUpdates = useCallback(
    async (isManual = false) => {
      if (isCheckingRef.current) return;
      try {
        if (Platform.OS === 'web') return;
        isCheckingRef.current = true;
        setIsChecking(true);
        const platformKey = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';

        const res = await checkAppUpdate({
          platform: platformKey,
          currentVersion,
          buildNumber: currentBuildNumber,
        });

        if (res.code === 200 && res.data && res.data.hasUpdate) {
          setHasUpdate(true);
          setUpdateData(res.data);

          if (res.data.type === 'ota' && Updates.isEnabled && !isManual && !res.data.forceUpdate) {
            setIsModalVisible(false);
            Updates.checkForUpdateAsync()
              .then(u => {
                if (u.isAvailable) {
                  Updates.fetchUpdateAsync().catch(err =>
                    console.warn('[Update] 静默下载异常:', getErrorMessage(err))
                  );
                }
              })
              .catch(err => console.warn('[Update] 静默检测异常:', getErrorMessage(err)));
            return;
          }

          setIsModalVisible(true);
        } else {
          setHasUpdate(false);
          setUpdateData(null);
          if (isManual) {
            Alert.alert(
              '当前已是最新版',
              `当前应用版本 v${currentVersion} (Build ${currentBuildNumber}) 已是最新版，无需更新。`
            );
          }
        }
      } catch (err: unknown) {
        console.warn('检查应用更新失败:', getErrorMessage(err));
        if (isManual) {
          Alert.alert('检查更新失败', '网络连接超时或服务器暂不可用，请稍后重试。');
        }
      } finally {
        isCheckingRef.current = false;
        setIsChecking(false);
      }
    },
    [currentVersion, currentBuildNumber]
  );

  /**
   * 跳转系统设置开启未知应用安装权限
   */
  const openInstallPermissionSettings = useCallback(async () => {
    if (Platform.OS !== 'android') return;
    try {
      await IntentLauncher.startActivityAsync(
        'android.settings.MANAGE_UNKNOWN_APP_SOURCES',
        { data: 'package:com.jiongren.cloudnotes' }
      );
    } catch {
      try {
        await IntentLauncher.startActivityAsync(
          'android.settings.APPLICATION_DETAILS_SETTINGS',
          { data: 'package:com.jiongren.cloudnotes' }
        );
      } catch {
        Linking.openSettings();
      }
    }
  }, []);

  /**
   * 执行 OTA 热更或原生 APK 安装包升级
   */
  const startUpdate = useCallback(async () => {
    if (!updateData) return;
    setIsDownloading(true);
    setDownloadProgress(0);
    setIsCompleted(false);

    try {
      const handleApkDownloadAndInstall = async (apkUrl: string, version: string) => {
        if (Platform.OS === 'android') {
          const buildCode = updateData.buildNumber || 1;
          const hashTag = (updateData.hash || '').substring(0, 8);
          const apkTarget = `${FileSystem.cacheDirectory}cloud-notes-v${version}-b${buildCode}-${hashTag}.apk`;
          let apkFileUri = apkTarget;

          // 严格校验本地缓存尺寸与服务端声明字节数完全一致，避免复用半包
          const cachedInfo = await FileSystem.getInfoAsync(apkTarget);
          const isCacheValid =
            cachedInfo.exists &&
            cachedInfo.size &&
            updateData.size &&
            cachedInfo.size === updateData.size;

          if (isCacheValid) {
            setDownloadProgress(100);
            setIsCompleted(true);
          } else {
            if (cachedInfo.exists) {
              await FileSystem.deleteAsync(apkTarget, { idempotent: true });
            }

            const downloadUrl = apkUrl.includes('?')
              ? `${apkUrl}&_t=${Date.now()}`
              : `${apkUrl}?_t=${Date.now()}`;

            const downloadResumable = FileSystem.createDownloadResumable(
              downloadUrl,
              apkTarget,
              {},
              progressEvent => {
                const { totalBytesWritten, totalBytesExpectedToWrite } = progressEvent;
                setDownloadedBytes(totalBytesWritten);
                setTotalBytes(totalBytesExpectedToWrite);
                if (totalBytesExpectedToWrite > 0) {
                  const percent = Math.min(
                    100,
                    Math.round((totalBytesWritten / totalBytesExpectedToWrite) * 100)
                  );
                  setDownloadProgress(percent);
                }
              }
            );

            const result = await downloadResumable.downloadAsync();
            setDownloadProgress(100);
            setIsCompleted(true);
            if (result?.uri) {
              apkFileUri = result.uri;
            }
          }

          if (apkFileUri) {
            try {
              const contentUri = await FileSystem.getContentUriAsync(apkFileUri);
              await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
                data: contentUri,
                flags: 268435457,
                type: 'application/vnd.android.package-archive',
              });
              setIsModalVisible(false);
            } catch (intentErr: unknown) {
              console.warn('拉起安装器失败，尝试引导开启权限:', getErrorMessage(intentErr));
              Alert.alert(
                '安装权限受阻',
                '系统需要安装未知应用权限才能完成自动升级。请开启权限，或直接在浏览器中下载安装。',
                [
                  { text: '取消', style: 'cancel' },
                  {
                    text: '去开启权限',
                    onPress: () => {
                      void openInstallPermissionSettings();
                    },
                  },
                  {
                    text: '浏览器下载',
                    onPress: () => {
                      setIsModalVisible(false);
                      void Linking.openURL(apkUrl);
                    },
                  },
                ]
              );
            }
          }
        } else {
          await Linking.openURL(apkUrl);
          setIsModalVisible(false);
        }
      };

      if (updateData.type === 'ota' && Updates.isEnabled) {
        setIsDownloading(true);
        setDownloadProgress(20);
        setIsCompleted(false);

        try {
          const update = await Updates.checkForUpdateAsync();
          if (update.isAvailable) {
            setDownloadProgress(50);
            await Updates.fetchUpdateAsync();
            setDownloadProgress(100);
            setIsCompleted(true);

            reloadTimerRef.current = setTimeout(() => {
              reloadTimerRef.current = null;
              void Updates.reloadAsync();
            }, 600);
            return;
          }
        } catch (otaErr: unknown) {
          console.warn('[Update] Expo Updates 触发异常，转入原生安装包流程:', getErrorMessage(otaErr));
        }
      }

      const targetApkUrl =
        updateData.apkUrl || (updateData.type === 'native' ? updateData.downloadUrl : '');
      if (targetApkUrl) {
        await handleApkDownloadAndInstall(targetApkUrl, updateData.version);
        setIsDownloading(false);
      } else if (updateData.downloadUrl) {
        const targetFile = `${FileSystem.cacheDirectory}hot-update-${updateData.version}.zip`;
        const downloadResumable = FileSystem.createDownloadResumable(
          updateData.downloadUrl,
          targetFile,
          {},
          downloadProgressEvent => {
            const { totalBytesWritten, totalBytesExpectedToWrite } = downloadProgressEvent;
            setDownloadedBytes(totalBytesWritten);
            setTotalBytes(totalBytesExpectedToWrite);
            if (totalBytesExpectedToWrite > 0) {
              const percent = Math.min(
                100,
                Math.round((totalBytesWritten / totalBytesExpectedToWrite) * 100)
              );
              setDownloadProgress(percent);
            }
          }
        );

        await downloadResumable.downloadAsync();
        setDownloadProgress(100);
        setIsCompleted(true);
        setIsDownloading(false);
        setIsModalVisible(false);

        Alert.alert(
          '热更包已下载',
          `版本资源 (v${updateData.version}) 已缓存至本地。如未自动生效，请安装最新版 APK 升级。`
        );
      } else {
        Alert.alert('更新失败', '未获取到有效的升级下载地址');
        setIsDownloading(false);
      }
    } catch (err: unknown) {
      console.error('更新执行异常:', err);
      Alert.alert('更新失败', getErrorMessage(err, '下载更新资源发生异常，请检查网络后重试'));
      setIsDownloading(false);
    }
  }, [updateData, openInstallPermissionSettings]);

  const dismissModal = useCallback(() => {
    if (updateData?.forceUpdate) {
      Alert.alert('必须更新', '当前版本包含关键功能升级，请完成更新后再使用应用。');
      return;
    }
    setIsModalVisible(false);
  }, [updateData?.forceUpdate]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void checkForUpdates(false);
    }, 1500);
    return () => clearTimeout(timer);
  }, [checkForUpdates]);

  const contextValue = useMemo<UpdateContextType>(
    () => ({
      currentVersion,
      currentBuildNumber,
      isChecking,
      hasUpdate,
      updateData,
      isModalVisible,
      isDownloading,
      downloadProgress,
      downloadedBytes,
      totalBytes,
      isCompleted,
      checkForUpdates,
      startUpdate,
      dismissModal,
      openInstallPermissionSettings,
    }),
    [
      currentVersion,
      currentBuildNumber,
      isChecking,
      hasUpdate,
      updateData,
      isModalVisible,
      isDownloading,
      downloadProgress,
      downloadedBytes,
      totalBytes,
      isCompleted,
      checkForUpdates,
      startUpdate,
      dismissModal,
      openInstallPermissionSettings,
    ]
  );

  return <UpdateContext.Provider value={contextValue}>{children}</UpdateContext.Provider>;
};

export const useAppUpdate = () => {
  const context = useContext(UpdateContext);
  if (!context) {
    throw new Error('useAppUpdate 必须在 UpdateProvider 内使用');
  }
  return context;
};
