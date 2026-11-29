import { buildEvidence, evidenceToMap, recalibrates, recalibrationUpdate, type EvidenceInput } from '$lib/domain/mastery';
import { getBackend } from '$lib/firebase/backend';

/** MasteryService.record: the evidence document, then (unless it does not count toward mastery) the quiet placement recalibration. */
export async function recordEvidence(input: EvidenceInput, o: { firstAttemptOnly?: boolean } = {}): Promise<void> {
	const ev = await buildEvidence(input);
	const backend = await getBackend();
	const written = await backend.recordMasteryEvidence(input.userId, { id: ev.id, data: evidenceToMap(ev) }, o.firstAttemptOnly ?? false);
	if (!written || !recalibrates(ev)) return;
	await backend.updatePlacementProfile(input.userId, ev.language, (existing) => recalibrationUpdate(existing, ev));
}
