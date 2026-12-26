# Privacy Policy

**Last Updated: December 26, 2026**

## Introduction

Moodinator ("we", "our", or "the app") is a local-first mood tracking application. This Privacy Policy explains what information the app handles, where it is stored, when it can leave your device, and what you can delete.

## Information Stored on Your Device

Moodinator stores information you choose to enter or configure, including:

- **Mood data:** ratings on the 0–10 scale, timestamps, recorded UTC offsets, notes, emotions, context tags, energy values, and related history
- **Settings:** entry preferences, display preferences, onboarding state, and other app configuration
- **Reminders:** local notification titles, messages, schedules, permission state, and scheduling identifiers
- **App lock data:** whether app lock and biometrics are enabled, PIN length, failed-attempt state, and a salted hash of your PIN
- **Backup metadata:** the selected backup folder and the time of the latest backup

This information is processed and stored locally. Moodinator has no user account system, cloud synchronization, advertising, or usage tracking, and there is no developer-operated server for your mood data. We do not receive your mood data or app settings. The only information we receive is a problem report that you write and send (see Problem Reports).

New entries retain the UTC offset at their recorded time so calendar days remain stable when you travel. Exports and backups include this offset. Older entries without a recorded offset use the current device timezone.

## Storage and Security

Mood data is stored in the app's local SQLite database inside the operating system's app sandbox. Moodinator encrypts its working mood database with SQLCipher on Android and iOS, using a random key kept in operating-system secure storage. The updated app automatically migrates an existing database on its first open. During an incomplete migration, the original and a temporary copy can remain in the private app sandbox; the app removes them only after it verifies the encrypted database and recovery state. An encrypted temporary verification copy can also remain until safe startup cleanup succeeds. If safe opening fails, mood screens remain closed and saved files are retained. App lock is a separate screen-access control, not database encryption. Settings outside the mood database and exported files are not covered by database encryption. Losing the stored encryption key can make the database unreadable; Moodinator has no developer-side recovery key.

If you set an app-lock PIN, Moodinator stores a salted hash, not the plaintext PIN, in the operating system's secure storage. Biometric enrollment and biometric matching are handled by the operating system; Moodinator does not receive or store your fingerprint, face, iris, or biometric template.

No security measure can guarantee absolute protection. Use a device passcode, keep the operating system updated, and protect access to unlocked devices and exported files.

## Local Notifications

Moodinator schedules reminder notifications locally on your device after you enable them and grant permission. Reminder titles and messages may be visible on the lock screen or in notification history, depending on your device settings. Moodinator does not use remote push notifications.

## Exports and Backups

Mood-history exports and backups are plaintext JSON files. Therapy exports are plaintext CSV files. Moodinator does not encrypt these files. On Android, a JSON export is written to a folder you select. On iOS, JSON exports are written temporarily to the app cache and offered to the operating-system share sheet. Therapy CSV exports are also written temporarily to the app cache and offered to the share sheet. If sharing is unavailable, the app can offer to copy the full JSON or CSV content to the device clipboard, where other apps may be able to read it.

Moodinator attempts to delete its temporary cache export after the export flow, but an interrupted or failed share can leave a temporary file until the operating system clears the app cache. You may choose another app or destination through the operating system, including a cloud-backed storage provider. After data is copied, shared, or saved outside Moodinator's private storage, the destination provider's and operating system's practices apply.

Moodinator registers a periodic backup task with the operating system. The operating system decides whether and when it runs; execution is not guaranteed. After backup storage is available, the task may create a backup automatically and aims to save a copy at most once per week. It may run sooner if the last backup time cannot be saved or read. On Android, no backup can be created until you select a folder. On iOS, no automatic backup is created until you turn on **Settings > Data & Backups > Automatic Backups**. Versions before this setting existed created them without asking. iOS backups are saved in the app's Documents area, in a folder that Moodinator asks iOS to exclude from iCloud and computer backups. On launch it retries protection for existing copies and warns if that fails. Older device backups may still contain copies. When upgrading from a version without this setting, automatic backups pause until you choose whether to enable them. You can share a saved iOS backup, unencrypted, through the operating-system share sheet. If a selected backup folder is inaccessible, the backup fails and asks you to select the folder again; Moodinator does not switch to another destination. Moodinator's retention cleanup tries to keep the eight newest app-managed `moodinator-backup-*.json` files it can identify in its managed backup locations and delete older identified backups. Each same-day copy counts toward this eight-file limit. This cleanup does not delete arbitrary exports, renamed copies, clipboard contents, or copies held by another app or provider.

## External Support Actions

For ratings 9 and 10, Moodinator offers crisis-support actions. If you choose one, the app asks the operating system to open the phone or messaging app for U.S. 988, or opens Find A Helpline at <https://findahelpline.com/>. These actions are user-initiated. Moodinator does not monitor entries, contact emergency services, or send your mood entry to those services. Your carrier, browser, operating system, or selected service may process information under its own terms and privacy policy.

## Problem Reports

If you open **Settings > About > Report a problem or idea** and tap **Send**, Moodinator sends one report to the developer's reports inbox at tools.mauroner.net. The app sends nothing until you tap Send. A report holds only:

- the kind you choose (problem or idea)
- the text you type
- an email address for a reply, if you enter one
- the app version and build number
- the operating-system name and version

A report never holds mood entries, notes, emotions, context tags, energy values, settings, or device identifiers. It uses no account, token, or cookie. Like any website, the inbox server can receive normal connection data, such as your IP address. Do not include private mood entries or other sensitive information in your text. To ask about or delete a report you sent, contact support.moodinator@lab4code.com.

## Data Sharing and Sale

We do not operate servers that receive your mood data or settings, and we do not sell your data. Moodinator does not use advertising or usage tracking. Data can leave the app when you deliberately export, share, copy, import, open an external support action, or send a problem report; when an OS-scheduled periodic backup runs after backup storage is available; or when the operating system handles device backup or transfer outside our control.

## Your Control and Deletion

You can:

- Delete an individual mood entry.
- Use **Settings > Data & Backups > Delete Mood Data** to delete mood history, including mood rows, mood–emotion link records, and database emotion records used by that history.
- Export or back up mood history before deleting it.

"Delete Mood Data" does **not** delete the user-visible Emotion List presets, context-tag presets, other app settings, reminders, app-lock settings or secure-storage PIN hash, or export and backup files saved outside the app. Uninstalling normally removes app-sandbox data, but external files remain, secure storage and platform backups may behave differently by operating system, and platform backup or device-transfer features may retain or restore data. Review and delete external files through the destination where you saved them.

Because Moodinator has no account and we do not hold a server-side copy of your mood data, there is no developer-side account or mood-data deletion request for us to perform. To delete a problem report you sent, email **support.moodinator@lab4code.com** with roughly when you sent it and what it said. Delete data in the app, uninstall it, and remove any external copies from their destinations.

## Children's Privacy

Moodinator is not directed at children under 13. We receive only the problem reports that people choose to send, and we do not knowingly collect personal information from children.

## Changes to This Policy

We may update this Privacy Policy from time to time. We will identify changes by updating the "Last Updated" date. Review this policy periodically.

## Contact and Source

Questions about this Privacy Policy can be sent to **support.moodinator@lab4code.com**.

Source repository: <https://github.com/MaximilianMauroner/moodinator>
