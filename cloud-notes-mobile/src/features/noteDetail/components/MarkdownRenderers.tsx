import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  ImageStyle,
  Linking,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Daylight, MonoFont } from '../../../constants/theme';

interface MarkdownAstNode {
  key: string;
  type?: string;
  content?: string;
  sourceInfo?: string;
  attributes?: { src?: string; alt?: string; href?: string };
  children?: MarkdownAstNode[];
}

type MarkdownStyleMap = Record<string, StyleProp<ViewStyle | TextStyle | ImageStyle>>;

function MarkdownImage({
  sourceUri,
  alt,
  style,
  onPress,
}: {
  sourceUri: string;
  alt?: string;
  style?: StyleProp<ImageStyle>;
  onPress?: () => void;
}) {
  const [aspectRatio, setAspectRatio] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (!sourceUri) return undefined;
    let active = true;
    Image.getSize(
      sourceUri,
      (width, height) => {
        if (active && width > 0 && height > 0) {
          setAspectRatio(width / height);
        }
      },
      () => {}
    );
    return () => {
      active = false;
    };
  }, [sourceUri]);

  return (
    <TouchableOpacity
      style={imageComponentStyles.container}
      onPress={onPress}
      activeOpacity={0.88}
    >
      <Image
        source={{ uri: sourceUri }}
        accessibilityLabel={alt}
        accessible={Boolean(alt)}
        resizeMode="contain"
        style={[
          imageComponentStyles.image,
          aspectRatio ? { aspectRatio } : { height: 220 },
          style,
        ]}
      />
    </TouchableOpacity>
  );
}

function CodeBlockItem({
  language,
  code,
  style,
}: {
  language?: string;
  code: string;
  style?: StyleProp<ViewStyle>;
}) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);

  const handleCopyCode = async () => {
    if (!code) return;
    await Clipboard.setStringAsync(code);
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 2000);
  };

  return (
    <View style={[codeBlockStyles.container, style]}>
      <View style={codeBlockStyles.header}>
        <Text style={codeBlockStyles.langText}>
          {language ? language.toUpperCase() : 'CODE'}
        </Text>
        <TouchableOpacity
          style={codeBlockStyles.copyBtn}
          onPress={() => void handleCopyCode()}
          activeOpacity={0.7}
        >
          <Ionicons
            name={copied ? 'checkmark' : 'copy-outline'}
            size={13}
            color={copied ? Daylight.emerald : Daylight.inkMuted}
          />
          <Text style={[codeBlockStyles.copyText, copied && { color: Daylight.emerald }]}>
            {copied ? '已复制' : '复制代码'}
          </Text>
        </TouchableOpacity>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={codeBlockStyles.codeScroll}>
        <Text style={codeBlockStyles.codeText} selectable>
          {code}
        </Text>
      </ScrollView>
    </View>
  );
}

export function createMarkdownRules({
  serverUrl,
  onOpenImage,
  onWikiLinkPress,
}: {
  serverUrl?: string | null;
  onOpenImage: (uri: string) => void;
  onWikiLinkPress: (targetTitle: string) => void;
}) {
  const renderSelectableText = (
    styleKey: string,
    node: MarkdownAstNode,
    children: React.ReactNode,
    styles: MarkdownStyleMap
  ) => (
    <Text key={node.key} style={styles[styleKey] as StyleProp<TextStyle>} selectable>
      {children}
    </Text>
  );

  return {
    image: (
      node: MarkdownAstNode,
      _children: React.ReactNode,
      _parent: unknown,
      styles: MarkdownStyleMap,
      allowedImageHandlers: string[] = [
        'data:image/png;base64',
        'data:image/gif;base64',
        'data:image/jpeg;base64',
        'https://',
        'http://',
      ],
      defaultImageHandler: string | null = null
    ) => {
      const src = node.attributes?.src;
      const alt = node.attributes?.alt;
      if (!src) return null;

      const show = (allowedImageHandlers || []).some(prefix =>
        src.toLowerCase().startsWith(prefix.toLowerCase())
      );
      let resolvedUri = show ? src : defaultImageHandler ? `${defaultImageHandler}${src}` : src;
      if (resolvedUri.startsWith('/') && serverUrl) {
        resolvedUri = `${serverUrl.replace(/\/+$/, '')}${resolvedUri}`;
      }

      return (
        <MarkdownImage
          key={node.key}
          sourceUri={resolvedUri}
          alt={alt}
          style={(styles._VIEW_SAFE_image || styles.image) as StyleProp<ImageStyle>}
          onPress={() => onOpenImage(resolvedUri)}
        />
      );
    },
    paragraph: (
      node: MarkdownAstNode,
      children: React.ReactNode,
      _parent: unknown,
      styles: MarkdownStyleMap
    ) => {
      const hasBlockChild = node.children?.some(
        c => c.type === 'image' || c.type === 'fence' || c.type === 'code_block'
      );
      if (hasBlockChild) {
        return (
          <View key={node.key} style={styles._VIEW_SAFE_paragraph as StyleProp<ViewStyle>}>
            {children}
          </View>
        );
      }
      return (
        <Text key={node.key} style={styles.paragraph as StyleProp<TextStyle>} selectable>
          {children}
        </Text>
      );
    },
    text: (
      node: MarkdownAstNode,
      _children: React.ReactNode,
      _parent: unknown,
      styles: MarkdownStyleMap,
      inheritedStyles: StyleProp<TextStyle> = {}
    ) => (
      <Text key={node.key} style={[inheritedStyles, styles.text as StyleProp<TextStyle>]} selectable>
        {node.content}
      </Text>
    ),
    textgroup: (node: MarkdownAstNode, children: React.ReactNode, _parent: unknown, styles: MarkdownStyleMap) =>
      renderSelectableText('textgroup', node, children, styles),
    heading1: (node: MarkdownAstNode, children: React.ReactNode, _parent: unknown, styles: MarkdownStyleMap) =>
      renderSelectableText('heading1', node, children, styles),
    heading2: (node: MarkdownAstNode, children: React.ReactNode, _parent: unknown, styles: MarkdownStyleMap) =>
      renderSelectableText('heading2', node, children, styles),
    heading3: (node: MarkdownAstNode, children: React.ReactNode, _parent: unknown, styles: MarkdownStyleMap) =>
      renderSelectableText('heading3', node, children, styles),
    heading4: (node: MarkdownAstNode, children: React.ReactNode, _parent: unknown, styles: MarkdownStyleMap) =>
      renderSelectableText('heading4', node, children, styles),
    heading5: (node: MarkdownAstNode, children: React.ReactNode, _parent: unknown, styles: MarkdownStyleMap) =>
      renderSelectableText('heading5', node, children, styles),
    heading6: (node: MarkdownAstNode, children: React.ReactNode, _parent: unknown, styles: MarkdownStyleMap) =>
      renderSelectableText('heading6', node, children, styles),
    strong: (node: MarkdownAstNode, children: React.ReactNode, _parent: unknown, styles: MarkdownStyleMap) =>
      renderSelectableText('strong', node, children, styles),
    em: (node: MarkdownAstNode, children: React.ReactNode, _parent: unknown, styles: MarkdownStyleMap) =>
      renderSelectableText('em', node, children, styles),
    s: (node: MarkdownAstNode, children: React.ReactNode, _parent: unknown, styles: MarkdownStyleMap) =>
      renderSelectableText('s', node, children, styles),
    code_inline: (
      node: MarkdownAstNode,
      _children: React.ReactNode,
      _parent: unknown,
      styles: MarkdownStyleMap,
      inheritedStyles: StyleProp<TextStyle> = {}
    ) => (
      <Text
        key={node.key}
        style={[inheritedStyles, styles.code_inline as StyleProp<TextStyle>]}
        selectable
      >
        {node.content}
      </Text>
    ),
    fence: (node: MarkdownAstNode) => {
      let content = typeof node.content === 'string' ? node.content : '';
      if (content.endsWith('\n')) content = content.slice(0, -1);
      return <CodeBlockItem key={node.key} language={node.sourceInfo} code={content} />;
    },
    code_block: (node: MarkdownAstNode) => {
      let content = typeof node.content === 'string' ? node.content : '';
      if (content.endsWith('\n')) content = content.slice(0, -1);
      return <CodeBlockItem key={node.key} language="" code={content} />;
    },
    link: (
      node: MarkdownAstNode,
      children: React.ReactNode,
      _parent: unknown,
      styles: MarkdownStyleMap
    ) => {
      const href = node.attributes?.href || '';
      if (href.startsWith('wikilink://')) {
        const targetTitle = decodeURIComponent(href.replace('wikilink://', ''));
        return (
          <TouchableOpacity
            key={node.key}
            style={linkPillStyles.wikiPill}
            onPress={() => onWikiLinkPress(targetTitle)}
            activeOpacity={0.7}
          >
            <Ionicons name="link" size={11} color={Daylight.brandCta} style={linkPillStyles.icon} />
            <Text style={linkPillStyles.wikiText}>{children}</Text>
          </TouchableOpacity>
        );
      }
      if (href.startsWith('ghostlink://')) {
        const targetTitle = decodeURIComponent(href.replace('ghostlink://', ''));
        return (
          <TouchableOpacity
            key={node.key}
            style={linkPillStyles.ghostPill}
            onPress={() => onWikiLinkPress(targetTitle)}
            activeOpacity={0.7}
          >
            <Ionicons
              name="sparkles-outline"
              size={10}
              color={Daylight.inkSecondary}
              style={linkPillStyles.icon}
            />
            <Text style={linkPillStyles.ghostText}>{children}</Text>
          </TouchableOpacity>
        );
      }
      return (
        <Text
          key={node.key}
          style={styles.link as StyleProp<TextStyle>}
          onPress={() => {
            if (href) Linking.openURL(href).catch(() => {});
          }}
        >
          {children}
        </Text>
      );
    },
  };
}

export function createMarkdownStyles(windowWidth: number) {
  return {
    body: {
      fontSize: 16,
      lineHeight: 28,
      color: Daylight.inkBody,
    },
    paragraph: {
      marginTop: 0,
      marginBottom: 12,
      fontSize: 16,
      lineHeight: 28,
      color: Daylight.inkBody,
    },
    heading1: {
      fontSize: 24,
      fontWeight: 'bold' as const,
      color: Daylight.inkPrimary,
      marginTop: 24,
      marginBottom: 12,
    },
    heading2: {
      fontSize: 20,
      fontWeight: 'bold' as const,
      color: Daylight.inkPrimary,
      marginTop: 20,
      marginBottom: 10,
    },
    heading3: {
      fontSize: 18,
      fontWeight: '600' as const,
      color: Daylight.inkBody,
      marginTop: 16,
      marginBottom: 8,
    },
    code_inline: {
      backgroundColor: Daylight.subtle,
      color: Daylight.inkPrimary,
      borderRadius: 4,
      paddingHorizontal: 6,
      paddingVertical: 2,
      fontSize: 14,
      fontFamily: MonoFont,
    },
    code_block: {
      backgroundColor: Daylight.inkPrimary,
      color: Daylight.canvas,
      borderRadius: 8,
      padding: 12,
      fontSize: 13,
      lineHeight: 20,
      fontFamily: MonoFont,
      marginVertical: 12,
    },
    fence: {
      backgroundColor: Daylight.inkPrimary,
      color: Daylight.canvas,
      borderRadius: 8,
      padding: 12,
      fontSize: 13,
      lineHeight: 20,
      fontFamily: MonoFont,
      marginVertical: 12,
    },
    hr: {
      backgroundColor: Daylight.border,
      height: 1,
      marginVertical: 18,
    },
    blockquote: {
      backgroundColor: Daylight.canvas,
      borderLeftColor: Daylight.brandAccent,
      borderLeftWidth: 4,
      paddingLeft: 12,
      paddingVertical: 4,
      marginVertical: 10,
      color: '#475569',
    },
    link: {
      color: Daylight.brandAccent,
      textDecorationLine: 'underline' as const,
    },
    image: {
      borderRadius: 8,
      marginVertical: 12,
      width: Math.max(200, windowWidth - 48),
      height: 220,
    },
  };
}

const linkPillStyles = StyleSheet.create({
  wikiPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.brandTint,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    marginHorizontal: 2,
    borderWidth: 1,
    borderColor: Daylight.brandSoft,
  },
  ghostPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Daylight.canvas,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    marginHorizontal: 2,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(148, 163, 184, 0.65)',
  },
  icon: {
    marginRight: 2,
  },
  wikiText: {
    color: Daylight.brandCta,
    fontWeight: '500',
    fontSize: 13,
  },
  ghostText: {
    color: Daylight.inkSecondary,
    fontWeight: '500',
    fontSize: 13,
  },
});

const codeBlockStyles = StyleSheet.create({
  container: {
    backgroundColor: '#0f172a',
    borderRadius: 10,
    marginVertical: 10,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#1e293b',
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  langText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94a3b8',
    letterSpacing: 0.5,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  copyText: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '500',
  },
  codeScroll: {
    padding: 12,
  },
  codeText: {
    color: '#f8fafc',
    fontSize: 13,
    lineHeight: 20,
    fontFamily: MonoFont,
  },
});

const imageComponentStyles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 8,
  },
  image: {
    width: '100%',
    maxWidth: '100%',
    borderRadius: 8,
  },
});
