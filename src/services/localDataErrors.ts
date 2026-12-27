/**
 * Thrown when local mood entries were deleted from the database, but removing
 * one or more private in-app backup files failed.
 */
export class InternalBackupDeleteError extends Error {
  readonly cause: unknown;

  constructor(cause: unknown) {
    super("Mood entries were deleted, but some in-app backups could not be removed.");
    this.name = "InternalBackupDeleteError";
    this.cause = cause;
  }
}
