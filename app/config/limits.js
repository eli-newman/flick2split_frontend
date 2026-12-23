// Must match FREE_SCAN_LIMIT and monthly reset logic in the backend's functions/main.py.
export const FREE_SCAN_LIMIT = 2;

export function getCurrentMonthUtc() {
  const now = new Date();
  return now.getUTCFullYear() + '-' + String(now.getUTCMonth() + 1).padStart(2, '0');
}

export function getFreeScansUsedThisMonth(userProfile) {
  if (!userProfile) return 0;
  return userProfile.scanResetDate === getCurrentMonthUtc()
    ? (userProfile.freeScansUsed || 0)
    : 0;
}
