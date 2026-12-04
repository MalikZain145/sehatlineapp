// AdminHeader - gradient screen header for the admin portal. Matches the
// Laboratory and Pharmacy GradientHeader: back arrow, white title, optional
// subtitle and an optional element on the right.

import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../../../context/ThemeContext';
import { topPad } from '../../../utils/safeArea';

export default function AdminHeader({ title, subtitle, right = null, showBack = true }) {
  const navigation = useNavigation();
  const { isDark } = useTheme();

  return (
    <LinearGradient
      colors={isDark ? ['#134E4A', '#1E293B', '#0F172A'] : ['#0BAA9D', '#5ED4C7', '#FFFFFF']}
      start={{ x: 0, y: 0 }}
      end={{ x: 0, y: 1 }}
      style={styles.header}
    >
      <View style={styles.row}>
        {showBack && (
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.back} activeOpacity={0.7}>
            <Ionicons name="arrow-back" size={28} color="#FFFFFF" />
          </TouchableOpacity>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          {typeof subtitle === 'string'
            ? <Text style={[styles.subtitle, { color: isDark ? '#FFFFFF' : '#1E293B' }]}>{subtitle}</Text>
            : subtitle}
        </View>
        {right}
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingTop: topPad(55), paddingBottom: 32, paddingHorizontal: 20,
    borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  back: { marginRight: 14 },
  title: { fontSize: 26, fontWeight: '800', color: '#FFFFFF' },
  subtitle: { marginTop: 4, fontSize: 14 },
});
