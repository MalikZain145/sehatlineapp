// Admin portal navigation. A single stack like the Laboratory and Pharmacy
// portals: the dashboard is the home screen and every section is reached from
// the side menu (AdminSideMenu) or the dashboard shortcuts.

import React from 'react';
import { Platform } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useTheme } from '../../../context/ThemeContext';

import AdminDashboardScreen from '../screens/AdminDashboardScreen';
import ManagePatientsScreen from '../screens/ManagePatientsScreen';
import ManageDoctorsScreen from '../screens/ManageDoctorsScreen';
import ManagePharmacistsScreen from '../screens/ManagePharmacistsScreen';
import AdminAnalyticsScreen from '../screens/AdminAnalyticsScreen';
import AdminSystemScreen from '../screens/AdminSystemScreen';
import AdminReportsScreen from '../screens/AdminReportsScreen';
import AdminRatingsScreen from '../screens/AdminRatingsScreen';
import AdminAnnouncementsScreen from '../screens/AdminAnnouncementsScreen';
import AdminNotificationsScreen from '../screens/AdminNotificationsScreen';
import AdminSettingsScreen from '../screens/AdminSettingsScreen';
import AdminProfileScreen from '../screens/AdminProfileScreen';

const Stack = createNativeStackNavigator();

export default function AdminNavigator() {
  const { colors } = useTheme();
  return (
    <Stack.Navigator
      initialRouteName="AdminDashboard"
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
        animation: Platform.OS === 'ios' ? 'default' : 'slide_from_right',
      }}
    >
      <Stack.Screen name="AdminDashboard" component={AdminDashboardScreen} />
      <Stack.Screen name="AdminPatients" component={ManagePatientsScreen} />
      <Stack.Screen name="AdminDoctors" component={ManageDoctorsScreen} />
      <Stack.Screen name="AdminPharmacists" component={ManagePharmacistsScreen} />
      <Stack.Screen name="AdminAnalytics" component={AdminAnalyticsScreen} />
      <Stack.Screen name="AdminSystem" component={AdminSystemScreen} />
      <Stack.Screen name="AdminReports" component={AdminReportsScreen} />
      <Stack.Screen name="AdminRatings" component={AdminRatingsScreen} />
      <Stack.Screen name="AdminAnnouncements" component={AdminAnnouncementsScreen} />
      <Stack.Screen name="AdminNotifications" component={AdminNotificationsScreen} />
      <Stack.Screen name="AdminSettings" component={AdminSettingsScreen} />
      <Stack.Screen name="AdminProfile" component={AdminProfileScreen} />
    </Stack.Navigator>
  );
}
