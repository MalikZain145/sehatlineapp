// CropEditor — confirm or adjust the crop around a captured CNIC.
//
// The camera passes `photo.suggestedCrop` (the guide frame mapped onto the
// photo), so the box usually opens already fitted to the card and the user
// just taps "Use This". They can still drag the box, resize it from any
// corner, or rotate the photo. The box always keeps the CNIC aspect ratio.
//
// `notice` (optional) shows a verification result INSIDE this screen — a
// separate dialog cannot be stacked over this full-screen modal on iOS:
//   { title, message, primaryLabel, onPrimary, secondaryLabel, onSecondary }
//
// The image area is measured with onLayout (not fixed screen fractions), so
// the image, the box and the dimmed surround line up exactly on every phone.

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Image,
  PanResponder, ActivityIndicator, StatusBar,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { COLORS } from '../../theme';
import { STATUS_BAR_HEIGHT } from '../../utils/safeArea';
import { BOTTOM_INSET } from '../../utils/bottomInset';

let ImageManipulator = null;
try {
  // eslint-disable-next-line global-require
  ImageManipulator = require('expo-image-manipulator');
} catch (e) {
  ImageManipulator = null;
}

const CNIC_RATIO = 1.585;
const MIN_W = 120;          // smallest box width on screen
const HANDLE = 30;          // corner handle touch size
const OUTPUT_WIDTH = 1600;  // crop sent for OCR: sharp enough, still small to upload

// Fit an image of (iw × ih) inside an area of (aw × ah), centred.
function fitStage(area, img) {
  if (!area.w || !area.h || !img?.width || !img?.height) return null;
  const s = Math.min(area.w / img.width, area.h / img.height);
  const w = img.width * s;
  const h = img.height * s;
  return { x: (area.w - w) / 2, y: (area.h - h) / 2, w, h, scale: s };
}

// Keep a box inside the stage with the CNIC aspect ratio.
function clampBox(b, stage) {
  let w = Math.max(MIN_W, Math.min(b.w, stage.w, stage.h * CNIC_RATIO));
  let h = w / CNIC_RATIO;
  const x = Math.max(0, Math.min(b.x, stage.w - w));
  const y = Math.max(0, Math.min(b.y, stage.h - h));
  return { x, y, w, h };
}

// Initial box: the suggested crop when there is one, otherwise centred.
function initialBox(stage, suggested) {
  if (suggested) {
    // Suggested crop is in photo pixels → stage coordinates, then shaped to
    // the CNIC ratio around its centre.
    const cx = (suggested.x + suggested.w / 2) * stage.scale;
    const cy = (suggested.y + suggested.h / 2) * stage.scale;
    let w = suggested.w * stage.scale;
    let h = suggested.h * stage.scale;
    if (w / h > CNIC_RATIO) h = w / CNIC_RATIO; else w = h * CNIC_RATIO;
    return clampBox({ x: cx - w / 2, y: cy - h / 2, w, h }, stage);
  }
  const w = Math.min(stage.w * 0.9, stage.h * 0.9 * CNIC_RATIO);
  return clampBox({ x: (stage.w - w) / 2, y: (stage.h - w / CNIC_RATIO) / 2, w, h: w / CNIC_RATIO }, stage);
}

export default function CropEditor({ photo, side, onDone, onRetake, busy = false, notice = null }) {
  const [current, setCurrent] = useState(photo);      // updated when rotated
  const [area, setArea] = useState({ w: 0, h: 0 });   // measured image area
  const [box, setBox] = useState(null);
  const [cropping, setCropping] = useState(false);

  const stage = fitStage(area, current);

  // Refs so the gesture handlers (created once) always see the latest values.
  const stageRef = useRef(stage);
  const boxRef = useRef(box);
  stageRef.current = stage;
  boxRef.current = box;

  useEffect(() => { setCurrent(photo); }, [photo]);

  // (Re)place the box whenever the image or the measured area changes.
  const stageKey = stage ? `${Math.round(stage.w)}x${Math.round(stage.h)}` : '';
  useEffect(() => {
    if (!stage) return;
    setBox(initialBox(stage, current?.suggestedCrop));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageKey, current?.uri]);

  // Drag inside the box to move it.
  const moveResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => { moveResponder.start = { ...boxRef.current }; },
      onPanResponderMove: (_, g) => {
        const s = moveResponder.start;
        if (!s || !stageRef.current) return;
        setBox(clampBox({ ...s, x: s.x + g.dx, y: s.y + g.dy }, stageRef.current));
      },
    })
  ).current;

  // Drag a corner to resize; the opposite corner stays fixed.
  const makeCornerResponder = useCallback((corner) => {
    const r = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => { r.start = { ...boxRef.current }; },
      onPanResponderMove: (_, g) => {
        const s = r.start;
        const st = stageRef.current;
        if (!s || !st) return;
        const left = corner === 'tl' || corner === 'bl';
        const top = corner === 'tl' || corner === 'tr';
        // Width change follows the horizontal drag (ratio is locked).
        let w = s.w + (left ? -g.dx : g.dx);
        // Limit growth to the room available on the anchored side.
        const maxW = Math.min(
          left ? s.x + s.w : st.w - s.x,
          (top ? s.y + s.h : st.h - s.y) * CNIC_RATIO,
        );
        w = Math.max(MIN_W, Math.min(w, maxW));
        const h = w / CNIC_RATIO;
        const x = left ? s.x + s.w - w : s.x;
        const y = top ? s.y + s.h - h : s.y;
        setBox(clampBox({ x, y, w, h }, st));
      },
    });
    return r;
  }, []);
  const corners = useRef({
    tl: makeCornerResponder('tl'),
    tr: makeCornerResponder('tr'),
    bl: makeCornerResponder('bl'),
    br: makeCornerResponder('br'),
  }).current;

  // Rotate 90° clockwise (for a card captured sideways).
  const rotate = async () => {
    if (busy || cropping || !ImageManipulator || !current?.uri) return;
    setCropping(true);
    try {
      const res = await ImageManipulator.manipulateAsync(
        current.uri, [{ rotate: 90 }],
        { compress: 0.95, format: ImageManipulator.SaveFormat.JPEG }
      );
      setCurrent({ uri: res.uri, width: res.width, height: res.height });   // no suggestion after rotate
    } catch (e) { /* keep current */ }
    setCropping(false);
  };

  const applyCrop = async () => {
    if (busy || cropping || !box || !stage) return;
    if (!ImageManipulator || !current?.width) {
      onDone(current.uri);          // no manipulator → send as-is
      return;
    }
    setCropping(true);
    try {
      // Stage coordinates → photo pixels.
      const k = current.width / stage.w;
      const originX = Math.max(0, Math.round(box.x * k));
      const originY = Math.max(0, Math.round(box.y * k));
      const crop = {
        originX,
        originY,
        width: Math.min(current.width - originX, Math.round(box.w * k)),
        height: Math.min(current.height - originY, Math.round(box.h * k)),
      };
      // One consistent, OCR-friendly size on both platforms.
      const result = await ImageManipulator.manipulateAsync(
        current.uri,
        [{ crop }, { resize: { width: OUTPUT_WIDTH } }],
        // Re-encoding also bakes orientation into the pixels (upright on iOS).
        { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG }
      );
      setCropping(false);
      onDone(result.uri);
    } catch (e) {
      setCropping(false);
      onDone(current.uri);          // crop failed → send the full photo
    }
  };

  const working = busy || cropping;
  const label = side === 'front' ? 'Front' : 'Back';

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => !working && onRetake()} disabled={working}>
          <Ionicons name="arrow-back" size={24} color="#FFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Check {label} Photo</Text>
        <TouchableOpacity style={styles.iconBtn} onPress={rotate} disabled={working}>
          <Ionicons name="refresh" size={22} color="#FFF" />
        </TouchableOpacity>
      </View>

      {/* Image area — measured, so everything inside lines up exactly */}
      <View
        style={styles.area}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width !== area.w || height !== area.h) setArea({ w: width, h: height });
        }}
      >
        {stage && (
          <View style={{ position: 'absolute', left: stage.x, top: stage.y, width: stage.w, height: stage.h }}>
            <Image source={{ uri: current.uri }} style={{ width: stage.w, height: stage.h }} resizeMode="stretch" />

            {box && (
              <>
                {/* Dim everything outside the box */}
                <View style={[styles.dim, { left: 0, top: 0, right: 0, height: box.y }]} pointerEvents="none" />
                <View style={[styles.dim, { left: 0, top: box.y + box.h, right: 0, bottom: 0 }]} pointerEvents="none" />
                <View style={[styles.dim, { left: 0, top: box.y, width: box.x, height: box.h }]} pointerEvents="none" />
                <View style={[styles.dim, { left: box.x + box.w, top: box.y, right: 0, height: box.h }]} pointerEvents="none" />

                {/* The crop box (drag to move) */}
                <View
                  style={[styles.box, { left: box.x, top: box.y, width: box.w, height: box.h }]}
                  {...moveResponder.panHandlers}
                >
                  {/* Rule-of-thirds guides help line the card up */}
                  <View style={[styles.guideV, { left: box.w / 3 }]} pointerEvents="none" />
                  <View style={[styles.guideV, { left: (2 * box.w) / 3 }]} pointerEvents="none" />
                  <View style={[styles.guideH, { top: box.h / 3 }]} pointerEvents="none" />
                  <View style={[styles.guideH, { top: (2 * box.h) / 3 }]} pointerEvents="none" />
                </View>

                {/* Corner handles (resize) — outside the box so they are easy to grab */}
                {['tl', 'tr', 'bl', 'br'].map((c) => (
                  <View
                    key={c}
                    {...corners[c].panHandlers}
                    style={[
                      styles.handle,
                      {
                        left: (c === 'tl' || c === 'bl' ? box.x : box.x + box.w) - HANDLE / 2,
                        top: (c === 'tl' || c === 'tr' ? box.y : box.y + box.h) - HANDLE / 2,
                      },
                    ]}
                  >
                    <View style={[styles.handleMark, styles[`mark_${c}`]]} />
                  </View>
                ))}
              </>
            )}
          </View>
        )}
      </View>

      {/* Hint */}
      <View style={styles.hintWrap}>
        <Text style={styles.hint}>Make sure the whole card is inside the box</Text>
        <Text style={styles.hintSub}>Drag to move · pull a corner to resize · ⟳ to rotate</Text>
      </View>

      {/* Verification result (replaces the action buttons while shown) */}
      {notice ? (
        <View style={styles.notice}>
          <View style={styles.noticeHead}>
            <Ionicons name="alert-circle" size={22} color="#F87171" />
            <Text style={styles.noticeTitle}>{notice.title}</Text>
          </View>
          <Text style={styles.noticeText}>{notice.message}</Text>
          <View style={styles.noticeActions}>
            {!!notice.secondaryLabel && (
              <TouchableOpacity style={styles.retakeBtn} onPress={notice.onSecondary} activeOpacity={0.85}>
                <Text style={styles.retakeText}>{notice.secondaryLabel}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.doneBtn} onPress={notice.onPrimary} activeOpacity={0.9}>
              <Text style={styles.doneText}>{notice.primaryLabel || 'OK'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
      <View style={styles.actions}>
        <TouchableOpacity style={[styles.retakeBtn, working && styles.disabled]} onPress={onRetake} disabled={working} activeOpacity={0.85}>
          <Ionicons name="camera-reverse" size={20} color="#FFF" />
          <Text style={styles.retakeText}>Retake</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.doneBtn, working && styles.disabled]} onPress={applyCrop} disabled={working || !box} activeOpacity={0.9}>
          {working ? (
            <>
              <ActivityIndicator color="#FFF" size="small" />
              <Text style={styles.doneText}>{cropping ? 'Preparing…' : 'Verifying…'}</Text>
            </>
          ) : (
            <>
              <Ionicons name="checkmark" size={22} color="#FFF" />
              <Text style={styles.doneText}>Use This</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
      )}
    </View>
  );
}

const MARK = 18;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0B1220' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: STATUS_BAR_HEIGHT + 8,
    paddingBottom: 8,
  },
  iconBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { color: '#FFF', fontSize: 17, fontWeight: '800' },

  area: { flex: 1, marginHorizontal: 16, marginVertical: 8 },
  dim: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.62)' },

  box: {
    position: 'absolute',
    borderWidth: 2, borderColor: '#FFF', borderRadius: 4,
  },
  guideV: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.35)' },
  guideH: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.35)' },

  handle: {
    position: 'absolute', width: HANDLE, height: HANDLE,
    justifyContent: 'center', alignItems: 'center',
  },
  handleMark: { position: 'absolute', width: MARK, height: MARK, borderColor: COLORS.primary },
  mark_tl: { left: HANDLE / 2 - 3, top: HANDLE / 2 - 3, borderTopWidth: 4, borderLeftWidth: 4 },
  mark_tr: { right: HANDLE / 2 - 3, top: HANDLE / 2 - 3, borderTopWidth: 4, borderRightWidth: 4 },
  mark_bl: { left: HANDLE / 2 - 3, bottom: HANDLE / 2 - 3, borderBottomWidth: 4, borderLeftWidth: 4 },
  mark_br: { right: HANDLE / 2 - 3, bottom: HANDLE / 2 - 3, borderBottomWidth: 4, borderRightWidth: 4 },

  hintWrap: { alignItems: 'center', paddingHorizontal: 24, paddingTop: 6, paddingBottom: 14 },
  hint: { color: 'rgba(255,255,255,0.9)', fontSize: 13.5, fontWeight: '700', textAlign: 'center' },
  hintSub: { color: 'rgba(255,255,255,0.5)', fontSize: 12, textAlign: 'center', marginTop: 5 },

  actions: {
    flexDirection: 'row', gap: 12, paddingHorizontal: 20,
    paddingBottom: BOTTOM_INSET + 20,
  },
  retakeBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 16, borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.28)',
  },
  retakeText: { color: '#FFF', fontWeight: '700', fontSize: 15 },
  doneBtn: {
    flex: 1.4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 16, borderRadius: 16, backgroundColor: COLORS.primary,
  },
  doneText: { color: '#FFF', fontWeight: '800', fontSize: 15 },
  disabled: { opacity: 0.6 },

  notice: {
    marginHorizontal: 16,
    marginBottom: BOTTOM_INSET + 16,
    padding: 16,
    borderRadius: 18,
    backgroundColor: '#1E293B',
    borderWidth: 1, borderColor: 'rgba(248,113,113,0.45)',
  },
  noticeHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  noticeTitle: { color: '#FFF', fontSize: 16, fontWeight: '800', flex: 1 },
  noticeText: { color: 'rgba(255,255,255,0.82)', fontSize: 13, lineHeight: 19, marginTop: 8 },
  noticeActions: { flexDirection: 'row', gap: 12, marginTop: 14 },
});
