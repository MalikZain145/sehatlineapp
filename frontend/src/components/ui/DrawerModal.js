// DrawerModal — shared side drawer used by the Patient, Pharmacy and
// Laboratory menus.
//
// Why a native <Modal>:
//   • It always draws above the whole screen (no zIndex / Android elevation
//     fights with cards, headers or ScrollViews), so taps always reach it.
//   • The Android back button closes the drawer (onRequestClose).
//
// Race-free open/close: the drawer stays mounted while its close animation
// runs and is only removed if it was NOT reopened in the meantime. (Before,
// tapping the menu again during the close animation could leave the menu
// "open" in state but unmounted on screen — after that the menu button did
// nothing until the app was restarted.)

import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Animated, Pressable, StyleSheet, Dimensions } from 'react-native';

const OPEN_MS = 260;
const CLOSE_MS = 220;

export default function DrawerModal({ visible, onClose, width, panelStyle, children }) {
  const panelW = width || Dimensions.get('window').width * 0.82;
  const slide = useRef(new Animated.Value(-panelW)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState(visible);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  useEffect(() => {
    if (visible) {
      setShown(true);
      slide.setValue(-panelW);
      fade.setValue(0);
      Animated.parallel([
        Animated.timing(slide, { toValue: 0, duration: OPEN_MS, useNativeDriver: true }),
        Animated.timing(fade, { toValue: 1, duration: OPEN_MS, useNativeDriver: true }),
      ]).start();
    } else if (shown) {
      Animated.parallel([
        Animated.timing(slide, { toValue: -panelW, duration: CLOSE_MS, useNativeDriver: true }),
        Animated.timing(fade, { toValue: 0, duration: CLOSE_MS, useNativeDriver: true }),
      ]).start(() => {
        // Only hide if the menu was not reopened while closing.
        if (!visibleRef.current) setShown(false);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  return (
    <Modal
      visible={shown}
      transparent
      animationType="none"
      statusBarTranslucent
      hardwareAccelerated
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <Animated.View style={[styles.backdrop, { opacity: fade }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        </Animated.View>
        <Animated.View
          style={[styles.panel, { width: panelW }, panelStyle, { transform: [{ translateX: slide }] }]}
        >
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.38)' },
  panel: { position: 'absolute', left: 0, top: 0, bottom: 0 },
});
