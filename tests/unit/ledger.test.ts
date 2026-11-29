// The real backend validator (apps/fluly/analytics-functions/ledger.mjs, imported read-only from the monorepo) run over
// the batches the web journal produces. `validRow` silently drops unknown events, so a row the web sends but the backend
// rejects would simply vanish: this test is the guard.
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANALYTICS_VERSION } from '../../src/lib/analytics/lite';
import { Journal, QUEUE_KEY, type Batch } from '../../src/lib/analytics/journal';
import { MemoryPrefs } from '../../src/lib/storage/prefs';

const codebase = process.env.FLULY_CODEBASE_DIR ?? '/Users/mac/projects/fluly_codebase';
const ledgerPath = `${codebase}/apps/fluly/analytics-functions/ledger.mjs`;

describe.skipIf(!existsSync(ledgerPath))('web journal vs the real backend validator (ledger.mjs)', () => {
	const load = async () => (await import(/* @vite-ignore */ ledgerPath)) as { validatedBatch: (id: string, input: unknown, received: number) => { rows: unknown[] } | null };

	function batches(record: (j: Journal) => void, uid = ''): Batch[] {
		const prefs = new MemoryPrefs();
		let n = 0;
		const j = new Journal({
			prefs, uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, now: () => Date.now(), version: ANALYTICS_VERSION,
			send: async () => 'retry'
		});
		j.start({ existingInstall: false, uid });
		record(j);
		j.seal();
		return (prefs.getStringList(QUEUE_KEY) ?? []).map((s) => JSON.parse(s) as Batch);
	}
	const asPayload = ({ id: _id, ...rest }: Batch) => ({ ...rest, rows: JSON.stringify(rest.rows) });

	it('every event the web sends survives validatedBatch (none are dropped)', async () => {
		const { validatedBatch } = await load();
		const all = batches((j) => {
			j.record('foreground');
			j.record('lessonStarted');
			j.record('language', { detail: 'en' });
			j.record('language', { detail: 'tw-akua' });
			j.record('videoStarted');
			j.record('onboardingStarted');
			j.record('stepViewed', { detail: 'targetLanguage' });
			j.record('stepCompleted', { detail: 'targetLanguage', value: 3 });
			j.record('stepViewed', { detail: 'miniLesson' });
			j.record('level', { detail: 'a2' });
			j.record('stepCompleted', { detail: 'miniLesson', value: 0 });
			j.record('onboardingCompleted');
		});
		const rowCount = all.reduce((n, b) => n + b.rows.length, 0);
		expect(rowCount).toBe(13); // 12 above + firstLaunch
		for (const b of all) {
			const out = validatedBatch(b.id, asPayload(b), Date.now());
			expect(out, JSON.stringify(b)).not.toBeNull();
			expect(out!.rows).toHaveLength(b.rows.length); // nothing was filtered out
		}
	});

	it('registration events and signed-in batches validate too', async () => {
		const { validatedBatch } = await load();
		const [b] = batches((j) => {
			j.record('registrationStarted');
			j.record('registrationCompleted');
		}, 'user-1');
		expect(validatedBatch(b.id, asPayload(b), Date.now())!.rows).toHaveLength(b.rows.length);
		expect(b.preAuth).toBe(false);
	});

	it('negative controls: the mistakes this test exists to catch are rejected by the real validator', async () => {
		const { validatedBatch } = await load();
		const [b] = batches((j) => j.record('foreground'));
		const now = Date.now();
		expect(validatedBatch(b.id, { ...asPayload(b), version: 'web-1' }, now)).toBeNull(); // version must start with a digit
		const rows = (r: unknown[]) => ({ ...asPayload(b), rows: JSON.stringify(r) });
		const at = now - 1000;
		expect(validatedBatch(b.id, rows([{ event: 'webVital', at, detail: 'LCP', value: 1200 }]), now)).toBeNull();
		expect(validatedBatch(b.id, rows([{ event: 'level', at, detail: 'A2' }]), now)).toBeNull(); // lowercase only
		expect(validatedBatch(b.id, rows([{ event: 'stepCompleted', at, detail: 'miniLesson' }]), now)).toBeNull(); // needs seconds
		expect(validatedBatch(b.id, rows([{ event: 'foreground', at }, { event: 'webVital', at, detail: 'CLS', value: 3 }]), now)!.rows).toHaveLength(1);
	});
});
