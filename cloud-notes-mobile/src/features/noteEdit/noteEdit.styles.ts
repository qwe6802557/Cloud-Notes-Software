import { Platform, StyleSheet, TextStyle } from 'react-native';
import { Daylight } from '../../constants/theme';

export const noteEditStyles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Daylight.surface,
  },
  keyboardContainer: {
    flex: 1,
  },
  conflictBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Daylight.crimsonTint,
    borderBottomWidth: 1,
    borderBottomColor: Daylight.crimsonBorder,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  conflictBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: Daylight.crimson,
  },
  editorHeader: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    backgroundColor: Daylight.surface,
    borderBottomWidth: 1,
    borderBottomColor: Daylight.subtle,
  },
  cancelBtn: {
    paddingVertical: 6,
    paddingRight: 8,
    minWidth: 44,
  },
  cancelBtnText: {
    fontSize: 15,
    fontWeight: '500',
    color: Daylight.inkSecondary,
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  subtleIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtleIconBtnAmber: {
    backgroundColor: Daylight.amberTint,
  },
  doneHeaderBtn: {
    backgroundColor: Daylight.brandCta,
    paddingHorizontal: 14,
    height: 32,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneHeaderBtnDisabled: {
    opacity: 0.6,
  },
  doneHeaderBtnText: {
    color: Daylight.surface,
    fontSize: 13,
    fontWeight: '600',
  },
  editorScroll: {
    flex: 1,
  },
  editorContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 40,
    flexGrow: 1,
  },
  titleInput: {
    fontSize: 23,
    fontWeight: '700',
    letterSpacing: -0.35,
    color: Daylight.inkPrimary,
    marginBottom: 14,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Daylight.subtle,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : {}),
  },
  contentInput: {
    flex: 1,
    fontSize: 16,
    lineHeight: 28,
    color: Daylight.inkBody,
    minHeight: 460,
    textAlignVertical: 'top',
    ...(Platform.OS === 'web'
      ? ({
          outlineStyle: 'none',
          fieldSizing: 'content',
        } as unknown as TextStyle)
      : {}),
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
