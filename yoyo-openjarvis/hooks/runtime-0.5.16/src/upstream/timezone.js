// SPDX-License-Identifier: Apache-2.0
// Adapted from OpenJarvis frontend/src/lib/timezone.ts, revision 17e9a265e9d64273fcb1f17873fc70e032347472.
// Changes: extracted two helpers and removed TypeScript annotations.
export function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}
export function isValidTimeZone(zone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
