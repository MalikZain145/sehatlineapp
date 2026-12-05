// AdminDashboardScreen - the admin portal home. Uses the same layout as the
// Laboratory and Pharmacy dashboards: menu and bell on top, centered logo,
// an overview strip, quick-access shortcuts and the management list.
// All figures come live from the backend.

import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, StatusBar, Image,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '../../../context/ThemeContext';
import { SkeletonScreen } from '../../../components/ui/Skeleton';
import useMinLoading from '../../../hooks/useMinLoading';
import adminService from '../services/adminService';
import { onAdminUpdate } from '../../../services/socket';
import { topPad } from '../../../utils/safeArea';
import { BOTTOM_SPACE } from '../../../utils/bottomInset';
import AdminSideMenu from '../components/AdminSideMenu';

// Same SL logo files as the Laboratory and Pharmacy headers.
const LOGO = require('../assets/images/logoo.png');
const LOGO_DARK = require('../assets/images/logoo-dark.png');

const ACCENT = { teal: '#0BAA9D', green: '#10B981', amber: '#F59E0B', purple: '#8B5CF6', blue: '#0EA5E9' };

export default function AdminDashboardScreen({ navigation }) {
  const { colors: COLORS, isDark } = useTheme();
  const styles = makeStyles(COLORS, isDark);
  const [stats, setStats] = useState(null);
  const [unread, setUnread] = useState(0);
  const [menuVisible, setMenuVisible] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useMinLoading(true);

  const load = useCallback(async () => {
    try {
      const res = await adminService.getDashboard();
      if (res?.stats) setStats(res.stats);
    } catch (e) { /* offline: keep last values */ }
    try {
      const n = await adminService.getMyNotifications();
      setUnread(typeof n?.unread === 'number' ? n.unread : (n?.notifications || []).filter((x) => !x.read).length);
    } catch (e) { /* offline */ }
    finally { setLoading(false); setRefreshing(false); }
  }, []);

  useEffect(() => {
    load();
    const unsubFocus = navigation.addListener('focus', load);
    const unsubLive = onAdminUpdate(() => load());
    return () => { unsubFocus && unsubFocus(); unsubLive && unsubLive(); };
  }, [load, navigation]);

  const num = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : (n ?? 0));

  const overview = [
    { key: 'appts', label: 'Appointments', sub: 'today', value: stats?.apptsToday, icon: 'calendar-outline', color: ACCENT.teal },
    { key: 'patients', label: 'Patients', sub: 'active', value: stats?.patients, icon: 'people-outline', color: ACCENT.green },
    { key: 'doctors', label: 'Doctors', sub: 'total', value: stats?.doctors, icon: 'medkit-outline', color: ACCENT.purple },
  ];

  const quick = [
    { label: 'Patients', icon: 'people', route: 'AdminPatients', color: ACCENT.teal },
    { label: 'Doctors', icon: 'medkit', route: 'AdminDoctors', color: ACCENT.purple },
    { label: 'Staff', icon: 'flask', route: 'AdminPharmacists', color: ACCENT.blue },
    { label: 'System', icon: 'pulse', route: 'AdminSystem', color: ACCENT.amber },
  ];

  const manage = [
    { label: 'Analytics', desc: 'Trends, departments and KPIs', icon: 'bar-chart', route: 'AdminAnalytics' },
    { label: 'Staff Reports', desc: 'Messages from doctors, pharmacy and lab', icon: 'chatbox-ellipses', route: 'AdminReports', badge: stats?.openReports },
    { label: 'System Ratings', desc: 'What patients think of the system', icon: 'star', route: 'AdminRatings' },
    { label: 'Announcements', desc: 'Broadcast to staff', icon: 'megaphone', route: 'AdminAnnouncements' },
    { label: 'Settings', desc: 'Theme, password and account', icon: 'settings', route: 'AdminSettings' },
  ];

  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load(); }}
            colors={[COLORS.primary]}
            tintColor={COLORS.primary}
          />
        )}
      >
        {/* Header: menu + bell, centered logo (same as Lab / Pharmacy) */}
        <View style={styles.appHeader}>
          <View style={styles.topBar}>
            <TouchableOpacity
              onPress={() => setMenuVisible(true)}
              style={styles.menuBtn}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="menu" size={30} color={COLORS.primary} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.bellBtn} activeOpacity={0.7} onPress={() => navigation.navigate('AdminNotifications')}>
              <Ionicons name="notifications-outline" size={26} color={COLORS.primary} />
              {unread > 0 && (
                <View style={[styles.bellDot, { borderColor: COLORS.background }]}>
                  <Text style={styles.bellCount}>{unread > 99 ? '99+' : unread}</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.brand}>
            <View style={[styles.logoCircle, { backgroundColor: COLORS.card || '#FFFFFF', borderColor: COLORS.primary }]}>
              <Image source={isDark ? LOGO_DARK : LOGO} style={styles.logo} resizeMode="contain" />
            </View>
            <Text style={styles.brandTitle}>SEHATLINE</Text>
            <Text style={styles.brandSub}>CDA Hospital Administration</Text>
          </View>
        </View>

        {loading ? (
          <SkeletonScreen cards={2} topInset={false} />
        ) : (
          <>
            <Text style={styles.sectionTitle}>Today's Overview</Text>
            <View style={styles.strip}>
              {overview.map((c, i) => (
                <View key={c.key} style={[styles.stripItem, i > 0 && styles.stripDivider]}>
                  <View style={[styles.stripIcon, { backgroundColor: c.color + (isDark ? '2A' : '18') }]}>
                    <Ionicons name={c.icon} size={20} color={c.color} />
                  </View>
                  <Text style={styles.stripValue}>{num(c.value)}</Text>
                  <Text style={styles.stripLabel}>{c.label}</Text>
                  <Text style={styles.stripSub}>{c.sub}</Text>
                </View>
              ))}
            </View>

            <Text style={styles.sectionTitle}>Quick Access</Text>
            <View style={styles.quickRow}>
              {quick.map((q) => (
                <TouchableOpacity key={q.label} style={styles.quickItem} activeOpacity={0.8} onPress={() => navigation.navigate(q.route)}>
                  <View style={[styles.quickCircle, { backgroundColor: q.color + (isDark ? '2A' : '16') }]}>
                    <Ionicons name={q.icon} size={24} color={q.color} />
                  </View>
                  <Text style={styles.quickLabel}>{q.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.sectionTitle}>Manage</Text>
            {manage.map((m) => (
              <TouchableOpacity key={m.route} style={styles.menuRow} activeOpacity={0.75} onPress={() => navigation.navigate(m.route)}>
                <View style={styles.menuIcon}><Ionicons name={`${m.icon}-outline`} size={21} color={COLORS.primary} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.menuLabel}>{m.label}</Text>
                  <Text style={styles.menuDesc}>{m.desc}</Text>
                </View>
                {m.badge > 0 && <View style={styles.menuBadge}><Text style={styles.menuBadgeText}>{m.badge}</Text></View>}
                <Ionicons name="chevron-forward" size={20} color={COLORS.textLight} />
              </TouchableOpacity>
            ))}
          </>
        )}
      </ScrollView>

      <AdminSideMenu visible={menuVisible} onClose={() => setMenuVisible(false)} />
    </View>
  );
}

const makeStyles = (COLORS, isDark) => StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background, paddingBottom: BOTTOM_SPACE },
  content: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 40 },

  appHeader: { marginTop: topPad(40), marginBottom: 20 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  menuBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'flex-start' },
  bellBtn: { padding: 6 },
  bellDot: {
    position: 'absolute', top: -4, right: -6, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4,
    backgroundColor: '#EF4444', borderWidth: 2, alignItems: 'center', justifyContent: 'center',
  },
  bellCount: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  brand: { alignItems: 'center', marginTop: 6 },
  logoCircle: { width: 72, height: 72, borderRadius: 36, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  logo: { width: 58, height: 58 },
  brandTitle: { fontSize: 22, fontWeight: '800', letterSpacing: 1, color: COLORS.text, marginTop: 8 },
  brandSub: { marginTop: 2, fontSize: 12, fontWeight: '500', color: COLORS.textSecondary },

  sectionTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text, marginTop: 18, marginBottom: 12 },

  strip: {
    flexDirection: 'row', backgroundColor: COLORS.card, borderRadius: 18, paddingVertical: 16,
    borderWidth: 1, borderColor: COLORS.border || '#E5E7EB',
  },
  stripItem: { flex: 1, alignItems: 'center', paddingHorizontal: 6 },
  stripDivider: { borderLeftWidth: 1, borderLeftColor: COLORS.border || '#E5E7EB' },
  stripIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  stripValue: { fontSize: 24, fontWeight: '900', color: COLORS.text },
  stripLabel: { fontSize: 12.5, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  stripSub: { fontSize: 11, color: COLORS.textLight, marginTop: 1 },

  quickRow: { flexDirection: 'row', justifyContent: 'space-between' },
  quickItem: { alignItems: 'center', flex: 1 },
  quickCircle: { width: 58, height: 58, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  quickLabel: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary, marginTop: 8 },

  menuRow: {
    flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: COLORS.card, marginBottom: 10,
    borderRadius: 16, padding: 14, borderWidth: 1, borderColor: COLORS.border || '#E5E7EB',
  },
  menuIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: COLORS.primary + '15', alignItems: 'center', justifyContent: 'center' },
  menuLabel: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  menuDesc: { fontSize: 12, color: COLORS.textLight, marginTop: 2 },
  menuBadge: {
    minWidth: 20, height: 20, borderRadius: 10, backgroundColor: COLORS.danger || '#EF4444',
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5,
  },
  menuBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
});
