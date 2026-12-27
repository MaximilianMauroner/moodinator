export { createMoodTable } from "./moods/schema";
export type { MoodDateRange, MoodRangePreset } from "./moods/range";
export {
  deleteMood,
  getAllMoods,
  getMoodCount,
  getMoodHistorySummary,
  getMoodsWithinRange,
  getMoodsByMonth,
  getMoodsPaginated,
  hasMoodBeenLoggedToday,
  insertMood,
  insertMoodEntry,
  updateMoodEntry,
  updateEmotionCategoryInMoods,
  getContextTagsFromMoods,
  getHistoryContextChoicesFromMoods,
  getEmotionsFromMoods,
  getEmotionNamesFromMoods,
  updateMoodNote,
  updateMoodTimestamp,
  type PaginationOptions,
  type MoodHistoryFilters,
  type PaginatedResult,
} from "./moods/repository";
export {
  exportMoods,
  importMoods,
  importOldBackup,
  previewImportMoods,
  type ImportPreviewResult,
  type ImportResult,
} from "./moods/importExport";
export { clearMoodData, clearMoods, seedMoods } from "./moods/seed";
export { backfillMoodScaleJson, migrateEmotionsToCategories } from "./moods/migrations";
export {
  createEmotionsTable,
  createMoodEmotionsTable,
  getAllEmotions,
  addEmotion,
  updateEmotion,
  deleteEmotion,
  upsertEmotionCategory,
  ensureDefaultEmotions,
  migrateEmotionsToTable,
  hasEmotionTableMigrated,
  getEmotionsForMood,
} from "./moods/emotions";
