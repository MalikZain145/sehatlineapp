// AddInventoryScreen — add a new laboratory stock item.
// Same gradient header as the Inventory screen, a full-screen form split into
// sections, and a fixed "Add Inventory" button at the bottom.

import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
} from "react-native";

import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../Theme/themeContext";
import { useLaboratory } from "../../context/LaboratoryContext";
import { labAlert } from "../../components/common/LabAlert";
import GradientHeader from "../../components/common/GradientHeader";
import { BOTTOM_INSET } from "../../../../utils/bottomInset";

export default function AddInventoryScreen({ navigation }) {
  const { theme } = useTheme();
  const colors = theme.colors;
  const { addInventoryItem } = useLaboratory();

  const [itemName, setItemName] = useState("");
  const [category, setCategory] = useState("");
  const [cartons, setCartons] = useState("");
  const [unitsPerCarton, setUnitsPerCarton] = useState("");
  const [unit, setUnit] = useState("");
  const [minimumStock, setMinimumStock] = useState("");
  const [expiryDate, setExpiryDate] = useState("");

  // Total stock = cartons × units per carton.
  const totalUnits = (Number(cartons) || 0) * (Number(unitsPerCarton) || 0);
  const digits = (setter) => (t) => setter(t.replace(/[^0-9]/g, ""));

  const handleAddInventory = () => {
    if (!itemName || !category || !cartons || !unitsPerCarton || !unit || !minimumStock || !expiryDate) {
      labAlert("Missing Information", "Please fill in all fields (including cartons and units per carton).");
      return;
    }
    addInventoryItem({
      name: itemName.trim(),
      category: category.trim(),
      cartons: Number(cartons),
      unitsPerCarton: Number(unitsPerCarton),
      quantity: totalUnits,
      unit: unit.trim(),
      minimumStock: Number(minimumStock),
      expiryDate: expiryDate.trim(),
    });
    labAlert("Inventory Added", `${itemName.trim()} has been added to inventory.`, [
      { text: "OK", onPress: () => navigation.goBack() },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* ================= HEADER (same as Inventory) ================= */}
      <GradientHeader title="Add Inventory" subtitle="Add a new laboratory item" />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          {/* ---------- Item details ---------- */}
          <SectionTitle icon="cube-outline" title="Item Details" colors={colors} />

          <InputField
            label="Item Name"
            placeholder="e.g. Blood Collection Tubes"
            value={itemName}
            onChangeText={setItemName}
            icon="cube-outline"
            colors={colors}
          />
          <InputField
            label="Category"
            placeholder="e.g. Sample Collection"
            value={category}
            onChangeText={setCategory}
            icon="folder-outline"
            colors={colors}
          />

          {/* ---------- Stock ---------- */}
          <SectionTitle icon="layers-outline" title="Stock" colors={colors} />

          <View style={styles.row}>
            <View style={styles.half}>
              <InputField
                label="Cartons"
                placeholder="e.g. 5"
                value={cartons}
                onChangeText={digits(setCartons)}
                icon="archive-outline"
                keyboardType="numeric"
                colors={colors}
              />
            </View>
            <View style={styles.half}>
              <InputField
                label="Units / Carton"
                placeholder="e.g. 20"
                value={unitsPerCarton}
                onChangeText={digits(setUnitsPerCarton)}
                icon="layers-outline"
                keyboardType="numeric"
                colors={colors}
              />
            </View>
          </View>

          <InputField
            label="Unit Name"
            placeholder="e.g. pieces, boxes, ml"
            value={unit}
            onChangeText={setUnit}
            icon="pricetag-outline"
            colors={colors}
          />

          {/* Computed total */}
          <View style={[styles.totalBox, { backgroundColor: colors.mint, borderColor: colors.primary + "55" }]}>
            <View>
              <Text style={[styles.totalLabel, { color: colors.textSecondary }]}>Total Stock</Text>
              <Text style={[styles.totalHint, { color: colors.textSecondary }]}>
                {cartons || 0} cartons × {unitsPerCarton || 0} units
              </Text>
            </View>
            <Text style={[styles.totalValue, { color: colors.primary }]}>
              {totalUnits || 0} <Text style={styles.totalUnit}>{unit || "units"}</Text>
            </Text>
          </View>

          {/* ---------- Expiry & alerts ---------- */}
          <SectionTitle icon="alarm-outline" title="Expiry & Alerts" colors={colors} />

          <View style={styles.row}>
            <View style={styles.half}>
              <InputField
                label="Minimum Stock"
                placeholder="e.g. 20"
                value={minimumStock}
                onChangeText={digits(setMinimumStock)}
                icon="warning-outline"
                keyboardType="numeric"
                colors={colors}
              />
            </View>
            <View style={styles.half}>
              <InputField
                label="Expiry Date"
                placeholder="e.g. Dec 2027"
                value={expiryDate}
                onChangeText={setExpiryDate}
                icon="calendar-outline"
                colors={colors}
              />
            </View>
          </View>

          <View style={[styles.infoBox, { backgroundColor: colors.mint }]}>
            <Ionicons name="information-circle-outline" size={21} color={colors.primary} />
            <Text style={[styles.infoText, { color: colors.text }]}>
              Items are marked as Low Stock when the quantity falls below the minimum stock level.
            </Text>
          </View>
        </ScrollView>

        {/* ================= FIXED ACTION BAR ================= */}
        <View
          style={[
            styles.footer,
            { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: BOTTOM_INSET + 14 },
          ]}
        >
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={handleAddInventory}
            style={[styles.addButton, { backgroundColor: colors.primary }]}
          >
            <Ionicons name="add-circle-outline" size={22} color="#FFFFFF" />
            <Text style={styles.addButtonText}>Add Inventory</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

/* ================================================= */
/* SMALL COMPONENTS */
/* ================================================= */

function SectionTitle({ icon, title, colors }) {
  return (
    <View style={styles.sectionTitle}>
      <View style={[styles.sectionIcon, { backgroundColor: colors.mint }]}>
        <Ionicons name={icon} size={16} color={colors.primary} />
      </View>
      <Text style={[styles.sectionText, { color: colors.text }]}>{title}</Text>
    </View>
  );
}

function InputField({ label, placeholder, value, onChangeText, icon, keyboardType, colors }) {
  return (
    <View style={styles.inputWrapper}>
      <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>
      <View style={[styles.inputContainer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Ionicons name={icon} size={20} color={colors.primary} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textSecondary}
          keyboardType={keyboardType || "default"}
          style={[styles.input, { color: colors.text }]}
        />
      </View>
    </View>
  );
}

/* ================================================= */
/* STYLES */
/* ================================================= */

const styles = StyleSheet.create({
  container: { flex: 1 },

  content: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 30 },

  sectionTitle: { flexDirection: "row", alignItems: "center", marginBottom: 12, marginTop: 4 },
  sectionIcon: { width: 28, height: 28, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  sectionText: { fontSize: 16, fontWeight: "800", marginLeft: 9 },

  inputWrapper: { marginBottom: 16 },
  label: { fontSize: 12.5, fontWeight: "700", marginBottom: 7 },
  inputContainer: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
  },
  input: { flex: 1, fontSize: 14.5, marginLeft: 9 },

  row: { flexDirection: "row", justifyContent: "space-between" },
  half: { width: "48%" },

  totalBox: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 22,
  },
  totalLabel: { fontSize: 13, fontWeight: "800" },
  totalHint: { fontSize: 11.5, marginTop: 3 },
  totalValue: { fontSize: 24, fontWeight: "900" },
  totalUnit: { fontSize: 13, fontWeight: "700" },

  infoBox: { borderRadius: 14, padding: 13, flexDirection: "row", alignItems: "flex-start", marginTop: 4 },
  infoText: { flex: 1, fontSize: 12.5, lineHeight: 18, marginLeft: 8 },

  footer: { paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1 },
  addButton: {
    height: 54,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  addButtonText: { color: "#FFFFFF", fontSize: 16, fontWeight: "800", marginLeft: 8 },
});
