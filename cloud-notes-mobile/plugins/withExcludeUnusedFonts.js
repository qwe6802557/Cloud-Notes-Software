const { withAppBuildGradle } = require('@expo/config-plugins');

/**
 * Expo Config Plugin: Android APK 极限体积裁剪
 * 1. 仅保留 zh / en 语言资源（剥离 70+ 套未使用的 AndroidX 语言目录）
 * 2. 剥离 META-INF / Kotlin 调试探针等非运行时元数据
 * 3. 排除 @expo/vector-icons 中未使用的 11 套矢量字体，仅保留 Ionicons.ttf（节约 ~4MB）
 */
module.exports = function withExcludeUnusedFonts(config) {
  return withAppBuildGradle(config, modConfig => {
    if (modConfig.modResults.language === 'groovy') {
      const fontExclusionSnippet = `
// [APK 体积优化] 自动裁剪冗余语言资源、META-INF 元数据与未使用的矢量字体（仅保留 Ionicons.ttf）
android {
    defaultConfig {
        resourceConfigurations += ["zh", "en"]
    }
    packagingOptions {
        resources {
            excludes += [
                'META-INF/DEPENDENCIES',
                'META-INF/LICENSE',
                'META-INF/LICENSE.txt',
                'META-INF/LICENSE.md',
                'META-INF/NOTICE',
                'META-INF/NOTICE.txt',
                'META-INF/NOTICE.md',
                'META-INF/*.kotlin_module',
                'DebugProbesKt.bin',
                'kotlin-tooling-metadata.json'
            ]
        }
    }
    applicationVariants.all { variant ->
        if (variant.buildType.name == 'release') {
            variant.mergeAssetsProvider.configure {
                doLast {
                    delete(fileTree(dir: outputDir, includes: [
                        'fonts/AntDesign.ttf',
                        'fonts/Entypo.ttf',
                        'fonts/EvilIcons.ttf',
                        'fonts/Feather.ttf',
                        'fonts/FontAwesome*.ttf',
                        'fonts/Fontisto.ttf',
                        'fonts/Foundation.ttf',
                        'fonts/MaterialCommunityIcons.ttf',
                        'fonts/MaterialIcons.ttf',
                        'fonts/Octicons.ttf',
                        'fonts/SimpleLineIcons.ttf',
                        'fonts/Zocial.ttf'
                    ]))
                }
            }
        }
    }
}
`;
      if (!modConfig.modResults.contents.includes('[APK 体积优化]')) {
        modConfig.modResults.contents += fontExclusionSnippet;
      }
    }
    return modConfig;
  });
};
