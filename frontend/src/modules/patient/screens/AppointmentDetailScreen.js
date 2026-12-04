// AppointmentDetailScreen - the appointment token (pass).
//
// Opened from "View Token" on My Appointments. Shows the token number, a
// scannable QR code and the full appointment details. The QR encodes the
// public verification URL, so scanning it with any phone opens a page that
// confirms the appointment from the database.
//
// Download saves the pass as a PDF file on the phone; Share sends the same
// PDF as a file (WhatsApp, Gmail, Drive ...).

import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { SvgXml } from 'react-native-svg';
import ScreenHeader from '../../../components/ui/ScreenHeader';
import ThemedPrompt from '../../../components/common/ThemedPrompt';
import useBottomInset from '../../../hooks/useBottomInset';
import { useTheme } from '../../../context/ThemeContext';
import { useSession } from '../../../context/SessionContext';
import { appointmentQrSvg, downloadAppointmentPdf, shareAppointmentPdf } from '../services/appointmentPdf';

const STATUS_COLOR = {
  Confirmed: '#10B981',
  Completed: '#3B82F6',
  Cancelled: '#EF4444',
  'No Show': '#EF4444',
};

export default function AppointmentDetailScreen({ navigation, route }) {
  const { colors: COLORS } = useTheme();
  const styles = makeStyles(COLORS);
  const { user } = useSession();
  const bottomInset = useBottomInset();
  const appt = route?.params?.appointment;
  const [busy, setBusy] = useState(''); // '' | 'download' | 'share'
  const [prompt, setPrompt] = useState({ visible: false });
  const closePrompt = () => setPrompt({ visible: false });

  if (!appt) {
    return (
      <View style={styles.container}>
        <ScreenHeader title="Appointment Token" onBack={() => navigation.goBack()} />
        <Text style={styles.empty}>Appointment not found.</Text>
      </View>
    );
  }

  const patientName = user?.name || appt.patientName || 'Patient';
  const qrSvg = appointmentQrSvg(appt);
  const statusColor = STATUS_COLOR[appt.status] || COLORS.textSecondary;
  const ref = String(appt.id || appt._id || '').slice(-8).toUpperCase() || '-';

  const details = [
    ['person-outline', 'Patient', patientName],
    ['medkit-outline', 'Doctor', appt.doctor || appt.doctorName],
    ['medical-outline', 'Department', appt.department],
    ['calendar-outline', 'Date', appt.date],
    ['time-outline', 'Time', appt.time],
    ['location-outline', 'Room', appt.room],
    ['clipboard-outline', 'Visit Type', appt.visitPurpose || 'Consultation'],
    ['document-text-outline', 'Reference', ref],
  ];

  const handleDownload = async () => {
    if (busy) return;
    setBusy('download');
    try {
      const res = await downloadAppointmentPdf(appt, { patientName });
      if (res?.saved) {
        setPrompt({
          visible: true, variant: 'success', icon: 'checkmark-circle',
          title: 'PDF Downloaded',
          message: `Your appointment pass was saved to ${res.location}.`,
          primaryLabel: 'OK', onPrimary: closePrompt,
        });
      }
    } catch (e) {
      setPrompt({
        visible: true, variant: 'warning', icon: 'alert-circle',
        title: 'Download Failed', message: e?.message || 'Could not create the PDF. Please try again.',
        primaryLabel: 'OK', onPrimary: closePrompt,
      });
    } finally {
      setBusy('');
    }
  };

  const handleShare = async () => {
    if (busy) return;
    setBusy('share');
    try {
      await shareAppointmentPdf(appt, { patientName });
    } catch (e) {
      setPrompt({
        visible: true, variant: 'warning', icon: 'alert-circle',
        title: 'Share Failed', message: e?.message || 'Could not share the PDF. Please try again.',
        primaryLabel: 'OK', onPrimary: closePrompt,
      });
    } finally {
      setBusy('');
    }
  };

  return (
    <View style={styles.container}>
      <ScreenHeader title="Appointment Token" subtitle={appt.department} onBack={() => navigation.goBack()} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingBottom: bottomInset + 110 }}>
        {/* Token + QR */}
        <LinearGradient colors={[COLORS.primary, COLORS.tealDark || COLORS.secondary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.tokenCard}>
          <View style={styles.tokenTop}>
            <Text style={styles.hospital}>CDA HOSPITAL, ISLAMABAD</Text>
            <View style={styles.statusPill}>
              <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
              <Text style={styles.statusText}>{appt.status}</Text>
            </View>
          </View>

          <Text style={styles.tokenLabel}>TOKEN</Text>
          <Text style={styles.tokenNumber}>{appt.tokenNo || '-'}</Text>
          <Text style={styles.tokenMeta}>{appt.date}  ·  {appt.time}</Text>

          <View style={styles.qrBox}>
            {qrSvg
              ? <SvgXml xml={qrSvg} width={170} height={170} />
              : <Ionicons name="qr-code-outline" size={90} color={COLORS.primary} />}
          </View>
          <Text style={styles.qrHint}>Show this QR at the hospital desk. Scanning it verifies the appointment.</Text>
        </LinearGradient>

        {/* Details */}
        <Text style={styles.sectionTitle}>Appointment Details</Text>
        <View style={styles.card}>
          {details.map(([icon, label, value], i) => (
            <View key={label} style={[styles.row, i === details.length - 1 && { borderBottomWidth: 0 }]}>
              <View style={styles.rowIcon}><Ionicons name={icon} size={17} color={COLORS.primary} /></View>
              <Text style={styles.rowLabel}>{label}</Text>
              <Text style={styles.rowValue} numberOfLines={2}>{value || '-'}</Text>
            </View>
          ))}
        </View>

        {/* Instructions */}
        <Text style={styles.sectionTitle}>Before You Come</Text>
        <View style={styles.card}>
          {[
            ['time-outline', 'Arrive 15 minutes before your time.'],
            ['id-card-outline', 'Bring your CNIC and CDA card.'],
            ['document-text-outline', 'Carry previous reports and prescriptions.'],
          ].map(([icon, text]) => (
            <View key={text} style={styles.tip}>
              <Ionicons name={icon} size={17} color={COLORS.primary} />
              <Text style={styles.tipText}>{text}</Text>
            </View>
          ))}
        </View>
      </ScrollView>

      {/* Actions */}
      <View style={[styles.bar, { paddingBottom: bottomInset + 12 }]}>
        <TouchableOpacity style={[styles.btn, styles.btnOutline]} onPress={handleShare} disabled={!!busy} activeOpacity={0.85}>
          {busy === 'share'
            ? <ActivityIndicator color={COLORS.primary} />
            : <><Ionicons name="share-social-outline" size={19} color={COLORS.primary} /><Text style={[styles.btnText, { color: COLORS.primary }]}>Share PDF</Text></>}
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btn, styles.btnFill]} onPress={handleDownload} disabled={!!busy} activeOpacity={0.85}>
          {busy === 'download'
            ? <ActivityIndicator color="#FFFFFF" />
            : <><Ionicons name="download-outline" size={19} color="#FFFFFF" /><Text style={[styles.btnText, { color: '#FFFFFF' }]}>Download PDF</Text></>}
        </TouchableOpacity>
      </View>

      <ThemedPrompt {...prompt} />
    </View>
  );
}

const makeStyles = (COLORS) => StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  empty: { textAlign: 'center', marginTop: 40, color: COLORS.textSecondary },

  tokenCard: { borderRadius: 24, padding: 20, alignItems: 'center' },
  tokenTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch' },
  hospital: { color: 'rgba(255,255,255,0.9)', fontSize: 11.5, fontWeight: '800', letterSpacing: 1 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FFFFFF', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 11.5, fontWeight: '800', color: '#1E293B' },
  tokenLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: '800', letterSpacing: 2, marginTop: 18 },
  tokenNumber: { color: '#FFFFFF', fontSize: 44, fontWeight: '900', marginTop: 2 },
  tokenMeta: { color: 'rgba(255,255,255,0.92)', fontSize: 14, fontWeight: '700', marginTop: 4 },
  qrBox: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 12, marginTop: 18 },
  qrHint: { color: 'rgba(255,255,255,0.92)', fontSize: 12, textAlign: 'center', marginTop: 12, lineHeight: 17, paddingHorizontal: 10 },

  sectionTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text, marginTop: 24, marginBottom: 12 },
  card: { backgroundColor: COLORS.card, borderRadius: 18, paddingHorizontal: 14, borderWidth: 1, borderColor: COLORS.border || '#E5E7EB' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border || '#E5E7EB' },
  rowIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: COLORS.primary + '14', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  rowLabel: { fontSize: 13, color: COLORS.textSecondary, width: 92 },
  rowValue: { flex: 1, fontSize: 14, fontWeight: '700', color: COLORS.text, textAlign: 'right' },
  tip: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  tipText: { flex: 1, fontSize: 13.5, color: COLORS.text },

  bar: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 12,
    paddingHorizontal: 20, paddingTop: 12, backgroundColor: COLORS.background,
    borderTopWidth: 1, borderTopColor: COLORS.border || '#E5E7EB',
  },
  btn: { flex: 1, height: 52, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnOutline: { borderWidth: 1.5, borderColor: COLORS.primary, backgroundColor: COLORS.card },
  btnFill: { backgroundColor: COLORS.primary },
  btnText: { fontSize: 15, fontWeight: '800' },
});
