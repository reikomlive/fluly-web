// Blocking and reporting (UserSafetyMenu, AuthBlockUser, AuthUnblockUser, UserService.reportUser): the local effect of each action on the
// signed-in person's own document, and the report reason rule. Pure, so it is tested without a backend.

export const REPORT_REASON_MAX = 500;

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** `users/{me}.blockedUsers`. */
export const blockedIds = (doc: Record<string, unknown> | null | undefined): string[] => ids(doc?.blockedUsers);
export const isBlocked = (doc: Record<string, unknown> | null | undefined, id: string): boolean => blockedIds(doc).includes(id);
export const isFollowing = (doc: Record<string, unknown> | null | undefined, id: string): boolean => ids(doc?.following).includes(id);

/** AuthBlockUser: add to the block list, and drop the person from following and friends. */
export function blockFields(doc: Record<string, unknown>, id: string): { blockedUsers: string[]; following: string[]; friends: string[] } {
	const blocked = blockedIds(doc);
	return { blockedUsers: blocked.includes(id) ? blocked : [...blocked, id], following: ids(doc.following).filter((x) => x !== id), friends: ids(doc.friends).filter((x) => x !== id) };
}

/** AuthUnblockUser: only the block list changes. */
export const unblockFields = (doc: Record<string, unknown>, id: string): { blockedUsers: string[] } => ({ blockedUsers: blockedIds(doc).filter((x) => x !== id) });

/** The report dialog: trimmed, at most 500 characters (the TextField's maxLength); null when empty (the Report button stays disabled). */
export function reportReason(input: string): string | null {
	const reason = input.trim().slice(0, REPORT_REASON_MAX);
	return reason === '' ? null : reason;
}

