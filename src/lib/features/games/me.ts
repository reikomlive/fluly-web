import { playerDoc, type GamePlayer } from '$lib/domain/games';
import { session } from '$lib/state/session.svelte';

/** The GamePlayer document of the signed-in person for their current language. */
export function myPlayerDoc(): Record<string, unknown> | null {
	const u = session.user;
	const p = session.profile;
	if (!u || !p) return null;
	return playerDoc({ userId: u.uid, displayName: p.displayName || 'Player', photoUrl: u.photoUrl ?? null, languageLevel: p.languageLevels?.[p.currentLanguage] ?? 'A1', xp: Number(p.doc?.xp ?? 0) || 0 });
}
export const asPlayer = (d: Record<string, unknown>): GamePlayer => d as unknown as GamePlayer;
