// AdminSideMenu - the admin portal's side drawer. Same look and behaviour as
// the Laboratory and Pharmacy side menus: gradient header with the signed-in
// admin, the section list (active route highlighted) and a Logout button.

import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Dimensions, ScrollView, Image } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation, useNavigationState } from '@react-navigation/native';
import { useTheme } from '../../../context/ThemeContext';
import { useSession } from '../../../context/SessionContext';
import DrawerModal from '../../../components/ui/DrawerModal';
import { topPad } from '../../../utils/safeArea';
import { BOTTOM_INSET } from '../../../utils/bottomInset';

const DRAWER_WIDTH = Dimensions.get('window').width * 0.82;

const MENU = [
  { icon: 'person-outline', title: 'My Profile', route: 'AdminProfile' },
  { icon: 'home-outline', title: 'Dashboard', route: 'AdminDashboard' },
  { icon: 'people-outline', title: 'Manage Patients', route: 'AdminPatients' },
  { icon: 'medkit-outline', title: 'Manage Doctors', route: 'AdminDoctors' },
  { icon: 'flask-outline', title: 'Pharmacy & Lab Staff', route: 'AdminPharmacists' },
  { icon: 'bar-chart-outline', title: 'Analytics', route: 'AdminAnalytics' },
  { icon: 'pulse-outline', title: 'System Monitor', route: 'AdminSystem' },
  { icon: 'chatbox-ellipses-outline', title: 'Staff Reports', route: 'AdminReports' },
  { icon: 'star-outline', title: 'System Ratings', route: 'AdminRatings' },
  { icon: 'megaphone-outline', title: 'Announcements', route: 'AdminAnnouncements' },
  { icon: 'notifications-outline', title: 'Notifications', route: 'AdminNotifications' },
  { icon: 'settings-outline', title: 'Settings', route: 'AdminSettings' },
];

export default function AdminSideMenu({ visible, onClose }) {
  const navigation = useNavigation();
  const { colors: COLORS, isDark } = useTheme();
  const { logout } = useSession();
  const currentRoute = useNavigationState((s) => s?.routes?.[s.index]?.name);
  const [admin, setAdmin] = useState({ name: 'Administrator', email: '', profilePic: '' });

  useEffect(() => {
    if (!visible) return;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem('userData');
        if (raw) {
          const u = JSON.parse(raw);
          setAdmin({ name: u.name || 'Administrator', email: u.email || '', profilePic: u.profilePic || '' });
        }
      } catch (e) { /* keep defaults */ }
    })();
  }, [visible]);

  const go = (route) => {
    onClose();
    if (route !== currentRoute) navigation.navigate(route);
  };

  const handleLogout = async () => {
    onClose();
    await logout('manual');
    // The session may not be tracked for staff logins, so reset explicitly.
    navigation.getParent()?.reset({ index: 0, routes: [{ name: 'Login' }] });
  };

  return (
    <DrawerModal
      visible={visible}
      onClose={onClose}
      width={DRAWER_WIDTH}
      panelStyle={[styles.drawer, { backgroundColor: COLORS.background }]}
    >
      <LinearGradient colors={['#0BAA9D', '#44D6C9']} style={styles.header}>
        <View style={styles.avatar}>
          {admin.profilePic
            ? <Image source={{ uri: admin.profilePic }} style={styles.avatarImg} />
            : <Text style={styles.avatarText}>{(admin.name || 'A').charAt(0).toUpperCase()}</Text>}
        </View>
        <Text style={styles.name}>{admin.name}</Text>
        <Text style={styles.role}>Administrator</Text>
        {!!admin.email && <Text style={styles.email}>{admin.email}</Text>}
      </LinearGradient>

      <View style={styles.body}>
        <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
          <View style={styles.menu}>
            {MENU.map((item) => {
              const active = currentRoute === item.route;
              return (
                <TouchableOpacity
                  key={item.route}
                  style={[styles.item, active && { backgroundColor: COLORS.primary + '18' }]}
                  onPress={() => go(item.route)}
                  activeOpacity={0.75}
                >
                  <View style={styles.iconCircle}>
                    <Ionicons name={item.icon} size={20} color={COLORS.primary} />
                  </View>
                  <Text style={[styles.itemText, { color: active ? COLORS.primary : COLORS.text, fontWeight: active ? '800' : '600' }]}>
                    {item.title}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: COLORS.border || '#E5E7EB' }]}>
          <TouchableOpacity style={styles.logout} activeOpacity={0.8} onPress={handleLogout}>
            <Ionicons name="log-out-outline" size={20} color="#EF4444" />
            <Text style={styles.logoutText}>Logout</Text>
          </TouchableOpacity>
          <View style={styles.footerText}>
            <Text style={styles.appName}>
              <Text style={{ color: COLORS.primary }}>Sehat</Text>
              <Text style={{ color: isDark ? '#FFFFFF' : '#1E293B' }}>Line</Text>
            </Text>
            <Text style={[styles.hospital, { color: COLORS.textSecondary }]}>Chronic Healthcare Portal</Text>
          </View>
        </View>
      </View>
    </DrawerModal>
  );
}

const styles = StyleSheet.create({
  drawer: {
    borderTopRightRadius: 20, borderBottomRightRadius: 20, overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 4, height: 0 }, elevation: 10,
  },
  header: { alignItems: 'center', paddingTop: topPad(40), paddingBottom: 18, paddingHorizontal: 20 },
  avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#73E8DA', justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  avatarText: { color: '#FFF', fontSize: 28, fontWeight: '800' },
  avatarImg: { width: 64, height: 64, borderRadius: 32 },
  name: { marginTop: 12, fontSize: 20, fontWeight: '700', color: '#FFFFFF' },
  role: { marginTop: 4, fontSize: 15, color: '#F8FFFF' },
  email: { marginTop: 3, fontSize: 13, color: '#F5FFFF' },
  body: { flex: 1, justifyContent: 'space-between' },
  menu: { paddingHorizontal: 8, paddingTop: 14 },
  item: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, paddingHorizontal: 10, borderRadius: 12, marginBottom: 4 },
  iconCircle: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  itemText: { flex: 1, marginLeft: 12, fontSize: 15 },
  footer: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 18 + BOTTOM_INSET },
  logout: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 14,
    borderRadius: 12, borderWidth: 1.5, borderColor: '#EF444455', backgroundColor: '#EF444410',
  },
  logoutText: { fontSize: 15, fontWeight: '700', color: '#EF4444' },
  footerText: { marginTop: 16, alignItems: 'center' },
  appName: { fontSize: 16, fontWeight: '800', letterSpacing: 0.3 },
  hospital: { marginTop: 2, fontSize: 11.5 },
});
