// CnicQrScanner — full-screen live scanner for the QR code on the BACK of a CNIC.
//
// No photo is taken. The camera reads the QR code in real time and passes its
// text to `onScan(qrData)`, which checks it with the server (CNIC number match
// + not already registered). While that runs the scanner shows "Verifying…";
// if it fails, the reason is shown on the scanner and the user can scan again.
//
// onScan must resolve to:
//   { ok: true }                               → success, the parent closes us
//   { ok: false, title, message, action? }     → shown here; `action` is an
//                                               optional { label, onPress }
//                                               extra button (e.g. "Edit CNIC")

import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, StatusBar,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { COLORS } from '../../theme';
import { STATUS_BAR_HEIGHT } from '../../utils/safeArea';
import { BOTTOM_INSET } from '../../utils/bottomInset';

// expo-camera is loaded defensively so a missing install never crashes the app.
let CameraView = null;
let useCameraPermissions = null;
try {
  // eslint-disable-next-line global-require
  const cam = require('expo-camera');
  CameraView = cam.CameraView;
  useCameraPermissions = cam.useCameraPermissions;
} catch (e) {
  CameraView = null;
}
const usePermission = useCameraPermissions || (() => [null, () => {}]);

const BOX = 250;   // size of the square scan window

export default function CnicQrScanner({ onScan, onCancel }) {
  const [permission, requestPermission] = usePermission();
  const [torch, setTorch] = useState(false);
  // 'scanning' | 'verifying' | 'error' | 'done'
  const [state, setState] = useState('scanning');
  const [error, setError] = useState(null);
  const busy = useRef(false);   // blocks repeat callbacks for the same QR

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) requestPermission();
  }, [permission, requestPermission]);

  const handleBarcode = async ({ data }) => {
    if (busy.current) return;
    const text = String(data || '');
    // A CNIC QR carries at least the 13-digit CNIC number; ignore anything else
    // silently and keep scanning.
    if (text.replace(/\D/g, '').length < 13) return;
    busy.current = true;
    setState('verifying');
    try {
      const res = await onScan(text);
      if (res?.ok) {
        setState('done');
        return;
      }
      setError(res || { title: 'Verification Failed', message: 'Please scan again.' });
      setState('error');
    } catch (e) {
      setError({ title: 'Verification Failed', message: e?.message || 'Please scan again.' });
      setState('error');
    }
  };

  const scanAgain = () => {
    setError(null);
    setState('scanning');
    busy.current = false;
  };

  // --- Camera unavailable / permission states ---
  if (!CameraView) {
    return (
      <View style={styles.fallback}>
        <Ionicons name="camera-outline" size={54} color="#94A3B8" />
        <Text style={styles.fallbackTitle}>Camera unavailable</Text>
        <Text style={styles.fallbackText}>Please reinstall the app or update Expo Go.</Text>
        <TouchableOpacity style={styles.btn} onPress={onCancel}>
          <Text style={styles.btnText}>Go Back</Text>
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
          SehatLine uses the camera only to scan the QR code on your CNIC. No photo is taken or saved.
        </Text>
        <TouchableOpacity style={styles.btn} onPress={requestPermission}>
          <Text style={styles.btnText}>Allow Camera</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onCancel} style={{ marginTop: 14 }}>
          <Text style={styles.cancelLink}>Cancel</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const scanning = state === 'scanning';
  const frameColor = state === 'error' ? '#EF4444' : state === 'done' ? '#10B981' : COLORS.primary;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        enableTorch={torch}
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={scanning ? handleBarcode : undefined}
      />

      {/* Dimmed surround with a clear square window */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <View style={styles.dimFill} />
        <View style={styles.middleRow}>
          <View style={styles.dimFill} />
          <View style={styles.box}>
            <View style={[styles.corner, styles.tl, { borderColor: frameColor }]} />
            <View style={[styles.corner, styles.tr, { borderColor: frameColor }]} />
            <View style={[styles.corner, styles.bl, { borderColor: frameColor }]} />
            <View style={[styles.corner, styles.br, { borderColor: frameColor }]} />
          </View>
          <View style={styles.dimFill} />
        </View>
        <View style={[styles.dimFill, styles.below]}>
          <Text style={styles.hint}>
            {state === 'verifying' ? 'QR code read — verifying…'
              : state === 'done' ? 'CNIC verified ✓'
              : 'Point the camera at the QR code on the back of your CNIC'}
          </Text>
          {scanning && <Text style={styles.hintSub}>It is scanned automatically · good light · no glare</Text>}
          {state === 'verifying' && <ActivityIndicator color="#FFF" style={{ marginTop: 14 }} />}
        </View>
      </View>

      {/* Header */}
      <View style={styles.header} pointerEvents="box-none">
        <TouchableOpacity style={styles.iconBtn} onPress={onCancel} disabled={state === 'verifying'}>
          <Ionicons name="close" size={26} color="#FFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Scan CNIC (Back Side)</Text>
        <TouchableOpacity style={styles.iconBtn} onPress={() => setTorch((t) => !t)}>
          <Ionicons name={torch ? 'flash' : 'flash-off'} size={22} color={torch ? '#FACC15' : '#FFF'} />
        </TouchableOpacity>
      </View>

      {/* Error card — shown on the scanner (a second modal can't stack on iOS) */}
      {state === 'error' && error && (
        <View style={styles.errorCard}>
          <View style={styles.errorHead}>
            <Ionicons name="alert-circle" size={22} color="#EF4444" />
            <Text style={styles.errorTitle}>{error.title || 'Verification Failed'}</Text>
          </View>
          <Text style={styles.errorMsg}>{error.message}</Text>
          <View style={styles.errorBtns}>
            {error.action && (
              <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={error.action.onPress}>
                <Text style={[styles.btnText, { color: COLORS.primary }]}>{error.action.label}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.btn} onPress={scanAgain}>
              <Text style={styles.btnText}>Scan Again</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

const DIM = 'rgba(0,0,0,0.62)';
const CORNER = 30;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },

  dimFill: { flex: 1, backgroundColor: DIM },
  middleRow: { flexDirection: 'row', height: BOX },
  box: { width: BOX, height: BOX },
  below: { alignItems: 'center', paddingTop: 26, paddingHorizontal: 28 },
  corner: { position: 'absolute', width: CORNER, height: CORNER },
  tl: { top: 0, left: 0, borderTopWidth: 5, borderLeftWidth: 5, borderTopLeftRadius: 14 },
  tr: { top: 0, right: 0, borderTopWidth: 5, borderRightWidth: 5, borderTopRightRadius: 14 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 5, borderLeftWidth: 5, borderBottomLeftRadius: 14 },
  br: { bottom: 0, right: 0, borderBottomWidth: 5, borderRightWidth: 5, borderBottomRightRadius: 14 },
  hint: { color: '#FFF', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  hintSub: { color: 'rgba(255,255,255,0.78)', fontSize: 12.5, marginTop: 6, textAlign: 'center' },

  header: {
    position: 'absolute', top: 0, left: 0, right: 0,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingTop: STATUS_BAR_HEIGHT + 8,
  },
  iconBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { color: '#FFF', fontSize: 17, fontWeight: '800' },

  errorCard: {
    position: 'absolute', left: 16, right: 16, bottom: BOTTOM_INSET + 24,
    backgroundColor: '#FFF', borderRadius: 18, padding: 18,
  },
  errorHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  errorTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  errorMsg: { fontSize: 13.5, color: '#475569', marginTop: 8, lineHeight: 19 },
  errorBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 16 },

  btn: { backgroundColor: COLORS.primary, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 12, marginTop: 4 },
  btnGhost: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: COLORS.primary },
  btnText: { color: '#FFF', fontWeight: '800' },

  fallback: { flex: 1, backgroundColor: '#0B1220', alignItems: 'center', justifyContent: 'center', padding: 30 },
  fallbackTitle: { color: '#FFF', fontSize: 18, fontWeight: '800', marginTop: 16 },
  fallbackText: { color: '#94A3B8', fontSize: 13.5, textAlign: 'center', marginTop: 8, lineHeight: 20, marginBottom: 18 },
  cancelLink: { color: '#94A3B8', fontWeight: '600' },
});
