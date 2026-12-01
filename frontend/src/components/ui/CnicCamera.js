// CnicCamera — full-screen in-app camera for capturing one side of a CNIC.
//
// The user lines the card up inside a card-shaped frame and taps the shutter.
// After capture we work out where that frame sits in the PHOTO and pass it on
// as `suggestedCrop`, so the crop editor opens with its box already around
// the card — the user only confirms (or nudges it).
//
// Frame → photo mapping: on both iOS and Android the preview fills the view
// ("cover"), i.e. the camera image is scaled up until it covers the whole view
// and the overflow is cut off equally on both sides. Inverting that scale and
// offset maps the on-screen frame onto the photo. A small margin is added so a
// slightly loose framing never cuts the card's edge.
//
// BACK side: the camera also scans the CNIC's QR code live. The QR holds the
// CNIC number, so once it is read the photo is taken automatically and the
// QR text is passed on as `qrData` for an exact number check on the server.
//
// Gallery uploads are not supported — the card must be captured live so the
// OCR check on the backend is meaningful.

import React, { useRef, useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, StatusBar,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { COLORS } from '../../theme';
import { STATUS_BAR_HEIGHT } from '../../utils/safeArea';
import { BOTTOM_INSET } from '../../utils/bottomInset';

// expo-camera is loaded defensively so a missing/old install never crashes the app.
let CameraView = null;
let useCameraPermissions = null;
try {
  // eslint-disable-next-line global-require
  const cam = require('expo-camera');
  CameraView = cam.CameraView || cam.Camera;
  useCameraPermissions = cam.useCameraPermissions;
} catch (e) {
  CameraView = null;
}
// Always call a hook (fixed per app build), even when expo-camera is missing.
const usePermission = useCameraPermissions || (() => [null, () => {}]);

// Loaded defensively too — used to normalise the captured photo.
let ImageManipulator = null;
try {
  // eslint-disable-next-line global-require
  ImageManipulator = require('expo-image-manipulator');
} catch (e) {
  ImageManipulator = null;
}

export const CNIC_RATIO = 1.585;     // ID-1 card: 85.6 × 54 mm
const FRAME_WIDTH_RATIO = 0.88;      // frame width as a share of the screen width
const FRAME_CENTER_Y = 0.44;         // frame centre as a share of the view height
const CROP_MARGIN = 0.06;            // extra room around the frame in the crop
const MAX_LONG_EDGE = 2400;          // keep detail, limit upload size

// Where the guide frame sits inside a view of the given size.
function frameRect(viewW, viewH) {
  const w = viewW * FRAME_WIDTH_RATIO;
  const h = w / CNIC_RATIO;
  return { x: (viewW - w) / 2, y: viewH * FRAME_CENTER_Y - h / 2, w, h };
}

// Map the on-screen frame onto the captured photo (pixels).
function frameToPhoto(frame, viewW, viewH, photoW, photoH) {
  if (!viewW || !viewH || !photoW || !photoH) return null;
  // The app is portrait-only; a landscape photo would mean the orientation was
  // not baked in, and the mapping would be wrong — let the editor centre instead.
  if ((photoW > photoH) !== (viewW > viewH)) return null;

  const scale = Math.max(viewW / photoW, viewH / photoH);   // cover scale
  const offX = (photoW * scale - viewW) / 2;                 // cut off left/right
  const offY = (photoH * scale - viewH) / 2;                 // cut off top/bottom

  const mx = frame.w * CROP_MARGIN;
  const my = frame.h * CROP_MARGIN;
  let x = (frame.x - mx + offX) / scale;
  let y = (frame.y - my + offY) / scale;
  let w = (frame.w + 2 * mx) / scale;
  let h = (frame.h + 2 * my) / scale;

  x = Math.max(0, x);
  y = Math.max(0, y);
  w = Math.min(w, photoW - x);
  h = Math.min(h, photoH - y);
  if (w < 50 || h < 30) return null;
  return { x, y, w, h };
}

export default function CnicCamera({ side = 'front', onCapture, onCancel }) {
  const cameraRef = useRef(null);
  const [permission, requestPermission] = usePermission();
  const [ready, setReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [torch, setTorch] = useState(false);
  const [view, setView] = useState({ w: 0, h: 0 });
  const [qrRead, setQrRead] = useState(false);
  const qrRef = useRef(null);            // latest QR payload (back side)
  const isBack = side === 'back';

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) {
      requestPermission();
    }
  }, [permission, requestPermission]);

  const frame = view.w ? frameRect(view.w, view.h) : null;

  // Back side: a QR with at least 13 digits is the CNIC's own QR → keep it and
  // take the photo automatically.
  const onBarcode = ({ data }) => {
    if (qrRef.current || capturing) return;
    const digits = String(data || '').replace(/\D/g, '');
    if (digits.length < 13) return;            // not a CNIC QR
    qrRef.current = String(data);
    setQrRead(true);
    setTimeout(() => capture(), 350);          // brief "QR read" feedback first
  };

  const capture = async () => {
    if (!cameraRef.current || capturing || !frame) return;
    setCapturing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 1,
        // Let both platforms process the frame so the file is written upright.
        skipProcessing: false,
        exif: false,
        shutterSound: false,
      });

      // Re-encode once: bakes any remaining orientation into the pixels and
      // returns width/height that match the actual image, so the crop maps
      // correctly on iOS and Android alike.
      let shot = { uri: photo.uri, width: photo.width, height: photo.height };
      if (ImageManipulator && photo?.uri) {
        try {
          const longEdge = Math.max(photo.width || 0, photo.height || 0);
          const actions = longEdge > MAX_LONG_EDGE
            ? [(photo.width || 0) >= (photo.height || 0)
              ? { resize: { width: MAX_LONG_EDGE } }
              : { resize: { height: MAX_LONG_EDGE } }]
            : [];
          const res = await ImageManipulator.manipulateAsync(
            photo.uri, actions,
            { compress: 0.95, format: ImageManipulator.SaveFormat.JPEG }
          );
          shot = { uri: res.uri, width: res.width, height: res.height };
        } catch (_) {
          // keep the raw capture
        }
      }

      shot.suggestedCrop = frameToPhoto(frame, view.w, view.h, shot.width, shot.height);
      shot.qrData = qrRef.current || null;
      setCapturing(false);
      setTorch(false);
      onCapture(shot);   // { uri, width, height, suggestedCrop } → crop editor
    } catch (e) {
      setCapturing(false);
      onCapture(null, e);
    }
  };

  // --- Camera unavailable / permission states ---
  if (!CameraView) {
    return (
      <View style={styles.fallback}>
        <Ionicons name="camera-outline" size={54} color="#94A3B8" />
        <Text style={styles.fallbackTitle}>Camera unavailable</Text>
        <Text style={styles.fallbackText}>Please reinstall the app or update Expo Go.</Text>
        <TouchableOpacity style={styles.fallbackBtn} onPress={onCancel}>
          <Text style={styles.fallbackBtnText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!permission) {
    return <View style={styles.fallback}><ActivityIndicator color={COLORS.primary} /></View>;
  }

  if (!permission.granted) {
    return (
      <View style={styles.fallback}>
        <Ionicons name="lock-closed-outline" size={54} color="#94A3B8" />
        <Text style={styles.fallbackTitle}>Camera permission needed</Text>
        <Text style={styles.fallbackText}>
          SehatLine needs the camera to verify your CNIC. Photos are used only for verification.
        </Text>
        <TouchableOpacity style={styles.fallbackBtn} onPress={requestPermission}>
          <Text style={styles.fallbackBtnText}>Allow Camera</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onCancel} style={{ marginTop: 14 }}>
          <Text style={styles.cancelLink}>Cancel</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isFront = side === 'front';
  const title = isFront ? 'Front of CNIC' : 'Back of CNIC';
  const tip = isFront
    ? 'The side with your photo, name and CNIC number'
    : (qrRead ? 'QR code read ✓' : 'The side with the QR code — it is read automatically');

  return (
    <View
      style={styles.container}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width !== view.w || height !== view.h) setView({ w: width, h: height });
      }}
    >
      <StatusBar barStyle="light-content" />
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing="back"
        autofocus="on"
        enableTorch={torch}
        barcodeScannerSettings={isBack ? { barcodeTypes: ['qr'] } : undefined}
        onBarcodeScanned={isBack && !qrRead ? onBarcode : undefined}
        onCameraReady={() => setReady(true)}
      />

      {/* Dimmed surround with a clear, card-shaped window */}
      {frame && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <View style={[styles.dim, { top: 0, left: 0, right: 0, height: frame.y }]} />
          <View style={[styles.dim, { top: frame.y + frame.h, left: 0, right: 0, bottom: 0 }]} />
          <View style={[styles.dim, { top: frame.y, left: 0, width: frame.x, height: frame.h }]} />
          <View style={[styles.dim, { top: frame.y, left: frame.x + frame.w, right: 0, height: frame.h }]} />

          <View style={[styles.frame, { left: frame.x, top: frame.y, width: frame.w, height: frame.h }]}>
            <View style={[styles.corner, styles.tl]} />
            <View style={[styles.corner, styles.tr]} />
            <View style={[styles.corner, styles.bl]} />
            <View style={[styles.corner, styles.br]} />
          </View>

          {/* Hint above the frame */}
          <View style={[styles.hintTop, { top: frame.y - 58 }]}>
            <Text style={[styles.hintTitle, qrRead && styles.hintOk]}>{tip}</Text>
          </View>

          {/* Tips below the frame */}
          <View style={[styles.hintBottom, { top: frame.y + frame.h + 18 }]}>
            <Text style={styles.hint}>Fit the whole card inside the frame</Text>
            <Text style={styles.hintSub}>Hold the phone flat above the card · good light · no glare</Text>
          </View>
        </View>
      )}

      {/* Header */}
      <View style={styles.header} pointerEvents="box-none">
        <TouchableOpacity style={styles.iconBtn} onPress={onCancel} disabled={capturing}>
          <Ionicons name="close" size={26} color="#FFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{title}</Text>
        <TouchableOpacity style={styles.iconBtn} onPress={() => setTorch((t) => !t)} disabled={capturing}>
          <Ionicons name={torch ? 'flash' : 'flash-off'} size={22} color={torch ? '#FACC15' : '#FFF'} />
        </TouchableOpacity>
      </View>

      {/* Shutter */}
      <View style={styles.footer}>
        <TouchableOpacity
          style={[styles.shutter, (!ready || capturing || !frame) && styles.shutterDisabled]}
          onPress={capture}
          disabled={!ready || capturing || !frame}
          activeOpacity={0.85}
        >
          {capturing
            ? <ActivityIndicator color={COLORS.secondary} />
            : <View style={styles.shutterInner} />}
        </TouchableOpacity>
        <Text style={styles.footerText}>
          {capturing ? 'Capturing…' : isBack ? 'Hold steady — or tap to capture' : 'Tap to capture'}
        </Text>
      </View>
    </View>
  );
}

const DIM = 'rgba(0,0,0,0.62)';
const CORNER = 28;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },

  dim: { position: 'absolute', backgroundColor: DIM },
  frame: {
    position: 'absolute',
    borderRadius: 14,
    borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)',
  },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: COLORS.primary },
  tl: { top: -3, left: -3, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 14 },
  tr: { top: -3, right: -3, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 14 },
  bl: { bottom: -3, left: -3, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 14 },
  br: { bottom: -3, right: -3, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 14 },

  header: {
    position: 'absolute', top: 0, left: 0, right: 0,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: STATUS_BAR_HEIGHT + 8,
  },
  iconBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { color: '#FFF', fontSize: 17, fontWeight: '800' },

  hintTop: { position: 'absolute', left: 24, right: 24, alignItems: 'center' },
  hintTitle: {
    color: '#FFF', fontSize: 13.5, fontWeight: '700', textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 14, paddingVertical: 8,
    borderRadius: 20, overflow: 'hidden',
  },
  hintOk: { backgroundColor: 'rgba(16,185,129,0.85)' },
  hintBottom: { position: 'absolute', left: 24, right: 24, alignItems: 'center' },
  hint: { color: '#FFF', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  hintSub: { color: 'rgba(255,255,255,0.78)', fontSize: 12.5, marginTop: 5, textAlign: 'center' },

  footer: {
    position: 'absolute', bottom: 0, left: 0, right: 0, alignItems: 'center',
    paddingBottom: BOTTOM_INSET + 24,
  },
  shutter: {
    width: 76, height: 76, borderRadius: 38,
    backgroundColor: '#FFF', borderWidth: 5, borderColor: 'rgba(255,255,255,0.35)',
    justifyContent: 'center', alignItems: 'center',
  },
  shutterDisabled: { opacity: 0.5 },
  shutterInner: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#FFF' },
  footerText: { color: 'rgba(255,255,255,0.85)', fontSize: 13, marginTop: 10, fontWeight: '600' },

  fallback: { flex: 1, backgroundColor: '#0B1220', alignItems: 'center', justifyContent: 'center', padding: 30 },
  fallbackTitle: { color: '#FFF', fontSize: 18, fontWeight: '800', marginTop: 16 },
  fallbackText: { color: '#94A3B8', fontSize: 13.5, textAlign: 'center', marginTop: 8, lineHeight: 20 },
  fallbackBtn: { backgroundColor: COLORS.primary, paddingHorizontal: 26, paddingVertical: 13, borderRadius: 14, marginTop: 22 },
  fallbackBtnText: { color: '#FFF', fontWeight: '800' },
  cancelLink: { color: '#94A3B8', fontWeight: '600' },
});
