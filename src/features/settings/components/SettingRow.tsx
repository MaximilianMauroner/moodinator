import React from "react";
import { View, Text, Pressable } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useColorScheme } from "nativewind";
import { haptics } from "@/lib/haptics";
import { getThemedColor } from "@/constants/colors";

export function SettingRow({
  label,
  subLabel,
  action,
  onPress,
  isLast,
  icon,
  destructive,
}: {
  label: string;
  subLabel?: string;
  action?: React.ReactNode;
  onPress?: () => void;
  isLast?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  destructive?: boolean;
}) {
  const { colorScheme } = useColorScheme();
  const isDark = colorScheme === "dark";

  const handlePress = () => {
    if (onPress) {
      haptics.tap();
      onPress();
    }
  };

  return (
    <Pressable
      onPress={onPress ? handlePress : undefined}
      accessible={Boolean(onPress)}
      focusable={Boolean(onPress)}
      className={`flex-row items-center justify-between p-4 ${
        !isLast ? "border-b border-paper-200 dark:border-paper-800" : ""
      }`}
      style={onPress && { opacity: 1 }}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={onPress ? (subLabel ? `${label}, ${subLabel}` : label) : undefined}
      accessibilityHint={onPress ? "Tap to open" : undefined}
    >
      <View className="flex-row items-center flex-1 mr-4">
        {icon && (
          <View
            className={`w-9 h-9 rounded-xl items-center justify-center mr-3 ${
              destructive
                ? "bg-coral-100 dark:bg-coral-600/20"
                : "bg-sage-100 dark:bg-sage-600/20"
            }`}
          >
            <Ionicons
              name={icon}
              size={18}
              color={
                destructive
                  ? getThemedColor("iconDanger", isDark)
                  : getThemedColor("iconAccent", isDark)
              }
            />
          </View>
        )}
        <View className="flex-1">
          <Text
            className={`text-base font-medium ${
              destructive
                ? "text-coral-700 dark:text-coral-300"
                : "text-paper-800 dark:text-paper-200"
            }`}
          >
            {label}
          </Text>
          {subLabel && (
            <Text className="text-sm mt-0.5 leading-5 text-paper-700 dark:text-paper-400">
              {subLabel}
            </Text>
          )}
        </View>
      </View>
      {action && <View>{action}</View>}
      {!action && onPress && (
        <Ionicons
          name="chevron-forward"
          size={20}
          color={getThemedColor("sandSoft", isDark)}
        />
      )}
    </Pressable>
  );
}
