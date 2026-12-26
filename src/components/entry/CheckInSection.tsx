import React from "react";
import { Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useThemeColors } from "@/constants/colors";
import { typography } from "@/constants/typography";

type Props = {
  title: string;
  value?: string;
  action: string;
  onPress?: () => void;
  hint?: string;
  actionTestID?: string;
  clear?: boolean;
};

export function CheckInSection({ title, value, action, onPress, hint, actionTestID, clear }: Props) {
  const { get } = useThemeColors();
  return (
    <View className="flex-row items-center justify-between gap-2" style={{ minHeight: 46 }}>
      <View className="flex-1 flex-row flex-wrap items-baseline gap-x-2">
        <Text accessibilityRole="header" style={[typography.bodyMd, { color: get("text"), fontWeight: "700" }]}>
          {title}
        </Text>
        {!!value && (
          <Text accessibilityLiveRegion="polite" style={[typography.bodySm, { color: get("textMuted") }]}>
            {value}
          </Text>
        )}
      </View>
      {onPress ? (
        <Pressable testID={actionTestID} accessibilityRole="button" accessibilityLabel={action}
          accessibilityHint={hint} className="flex-row items-center gap-1 active:opacity-60"
          style={{ minHeight: 44 }} onPress={onPress}>
          <Text style={[typography.bodySm, { color: get("primary"), fontWeight: "600" }]}>
            {clear ? "Clear" : action}
          </Text>
          <Ionicons name={clear ? "close-circle-outline" : "chevron-forward"} size={15} color={get("primary")} />
        </Pressable>
      ) : (
        <Text style={[typography.bodySm, { color: get("textSubtle") }]}>{action}</Text>
      )}
    </View>
  );
}
