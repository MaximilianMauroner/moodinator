// These files change process.env.TZ. Node applies that to the whole process, and worker threads
// cannot change it, so vitest.config.ts runs these files in processes of their own.
export const timezoneTestFiles = [
  "__tests__/app/dataSettings.test.tsx",
  "__tests__/app/therapyExportLabels.test.tsx",
  "__tests__/components/dateTimePickerModal.test.tsx",
  "__tests__/db/importExport.test.ts",
  "__tests__/features/history/forecast.test.ts",
  "__tests__/features/insights/analysisWindow.test.ts",
  "__tests__/features/insights/streaks.test.ts",
  "__tests__/features/insights/weekdayComparison.test.ts",
  "__tests__/lib/entryTimezonePresentation.test.ts",
  "__tests__/lib/noEntryReminderPlan.test.ts",
  "__tests__/services/conditionalNotificationIntegration.test.ts",
  "__tests__/services/dataPortabilityService.test.ts",
  "__tests__/services/therapyExportService.test.ts",
  "__tests__/db/entryOwnDay.test.ts",
];
