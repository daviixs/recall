import {
  type AppEventType,
  insertAppEvent,
  insertInstallOnce,
  listRecentAppEvents,
  statsSummary,
} from "../db/repos/app-events.js";

export function recordEvent(input: {
  type: AppEventType;
  installId?: string;
  userId?: string;
}): void {
  if (input.type === "app_install") {
    if (!input.installId) return;
    insertInstallOnce(input.installId);
    return;
  }
  insertAppEvent({
    type: input.type,
    installId: input.installId ?? null,
    userId: input.userId ?? null,
  });
}

export function recordInstallOnce(installId: string): boolean {
  return insertInstallOnce(installId);
}

export { listRecentAppEvents, statsSummary };
