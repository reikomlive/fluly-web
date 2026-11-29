// Port of packages/learning_core/lib/src/placement/placement_engine.dart (adaptive item selection and ability estimates),
// PlacementItemBankService._fromFirestore and PlacementProfileService document shapes. Pure.

export type PlacementDomain = 'vocabulary' | 'grammar' | 'reading' | 'listening';
export const PLACEMENT_DOMAINS: readonly PlacementDomain[] = ['vocabulary', 'grammar', 'reading', 'listening'];
export type PlacementItemFormat = 'multipleChoice' | 'listeningMultipleChoice';
export type PlacementReviewStatus = 'aiCandidate' | 'needsReview' | 'approvedHuman' | 'retired';
const FORMATS: readonly PlacementItemFormat[] = ['multipleChoice', 'listeningMultipleChoice'];
const STATUSES: readonly PlacementReviewStatus[] = ['aiCandidate', 'needsReview', 'approvedHuman', 'retired'];

export interface PlacementItem {
	id: string;
	language: string;
	domain: PlacementDomain;
	format: PlacementItemFormat;
	difficulty: number;
	discrimination: number;
	prompt: string;
	passage: string | null;
	audioText: string | null;
	audioUrl: string | null;
	options: string[];
	correctIndex: number;
	reviewStatus: PlacementReviewStatus;
	bankVersion: string;
	reviewerId: string | null;
	reviewedAt: Date | null;
}

const nonEmpty = (s: string | null | undefined) => (s ?? '').trim() !== '';

/** PlacementItem.isMeasurementApproved */
export function isMeasurementApproved(i: PlacementItem): boolean {
	return (
		i.reviewStatus === 'approvedHuman' &&
		nonEmpty(i.reviewerId) &&
		i.reviewedAt !== null &&
		nonEmpty(i.bankVersion) &&
		nonEmpty(i.prompt) &&
		i.options.length >= 2 &&
		i.options.every((o) => o.trim() !== '') &&
		new Set(i.options.map((o) => o.trim().toLowerCase())).size === i.options.length &&
		i.correctIndex >= 0 &&
		i.correctIndex < i.options.length &&
		i.difficulty >= -3 &&
		i.difficulty <= 3 &&
		i.discrimination >= 0.4 &&
		i.discrimination <= 2.5 &&
		(i.format !== 'listeningMultipleChoice' || nonEmpty(i.audioText) || nonEmpty(i.audioUrl))
	);
}

type Raw = Record<string, unknown>;
const asNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const asStr = (v: unknown): string | null => (v === undefined || v === null ? null : String(v));

function rawDate(v: unknown): Date | null {
	if (v && typeof v === 'object' && typeof (v as { seconds?: unknown }).seconds === 'number') {
		const t = v as { seconds: number; nanoseconds?: number };
		return new Date(t.seconds * 1000 + Math.floor((t.nanoseconds ?? 0) / 1e6));
	}
	if (typeof v === 'string') {
		const t = Date.parse(v);
		return Number.isNaN(t) ? null : new Date(t);
	}
	return null;
}

/** `_fromFirestore` (unknown enum names fall back as in Dart). */
export function parsePlacementItem(id: string, language: string, m: Raw): PlacementItem {
	const dom = asStr(m.domain);
	const fmt = asStr(m.format);
	const st = asStr(m.reviewStatus);
	const trimmedPrompt = asStr(m.prompt)?.trim() ?? '';
	return {
		id,
		language: (asStr(m.language) ?? language).toLowerCase(),
		domain: (PLACEMENT_DOMAINS as readonly string[]).includes(dom ?? '') ? (dom as PlacementDomain) : 'vocabulary',
		format: (FORMATS as readonly string[]).includes(fmt ?? '') ? (fmt as PlacementItemFormat) : 'multipleChoice',
		difficulty: asNum(m.difficulty) ?? 0,
		discrimination: asNum(m.discrimination) ?? 1,
		prompt: trimmedPrompt,
		passage: asStr(m.passage),
		audioText: asStr(m.audioText),
		audioUrl: asStr(m.audioUrl),
		options: Array.isArray(m.options) ? m.options.map((o) => String(o)) : [],
		correctIndex: asNum(m.correctIndex) === null ? -1 : Math.trunc(asNum(m.correctIndex) as number),
		reviewStatus: (STATUSES as readonly string[]).includes(st ?? '') ? (st as PlacementReviewStatus) : 'needsReview',
		bankVersion: asStr(m.bankVersion) ?? '',
		reviewerId: asStr(m.reviewerId),
		reviewedAt: rawDate(m.reviewedAt)
	};
}

export interface PlacementResponse {
	item: PlacementItem;
	selectedIndex: number;
	answeredAt: Date;
	responseTimeMs: number;
	isCorrect: boolean;
}

export interface PlacementAbilityEstimate {
	domain: PlacementDomain;
	theta: number;
	standardError: number;
	responses: number;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
export const lowerTheta = (e: PlacementAbilityEstimate) => clamp(e.theta - 1.96 * e.standardError, -3, 3);
export const upperTheta = (e: PlacementAbilityEstimate) => clamp(e.theta + 1.96 * e.standardError, -3, 3);
export const confidenceOf = (e: PlacementAbilityEstimate) => clamp(1 - e.standardError / 1.5, 0, 1);

export function thetaForCefr(level: string): number {
	switch (level.toUpperCase().split(/[\s-]/)[0]) {
		case 'PRE': return -2.2;
		case 'A1': return -1.35;
		case 'A2': return -0.65;
		case 'B1': return 0.05;
		case 'B2': return 0.75;
		case 'C1': return 1.45;
		case 'C2': return 2.15;
		default: return -1.35;
	}
}

export function cefrForTheta(theta: number): string {
	if (theta < -1.7) return 'Pre-A1';
	if (theta < -1.0) return 'A1';
	if (theta < -0.3) return 'A2';
	if (theta < 0.4) return 'B1';
	if (theta < 1.1) return 'B2';
	if (theta < 1.8) return 'C1';
	return 'C2';
}

export interface PlacementAssessment {
	language: string;
	estimates: Record<PlacementDomain, PlacementAbilityEstimate>;
	responses: PlacementResponse[];
	completedAt: Date;
	bankVersion: string;
	isProvisional: boolean;
}

export const correctAnswers = (a: PlacementAssessment) => a.responses.filter((r) => r.isCorrect).length;
export const overallTheta = (a: PlacementAssessment) => PLACEMENT_DOMAINS.reduce((s, d) => s + a.estimates[d].theta, 0) / PLACEMENT_DOMAINS.length;
export const overallConfidence = (a: PlacementAssessment) => PLACEMENT_DOMAINS.reduce((s, d) => s + confidenceOf(a.estimates[d]), 0) / PLACEMENT_DOMAINS.length;
export const overallLevel = (a: PlacementAssessment) => cefrForTheta(overallTheta(a));
/** `normalizedLevel`: 'Pre-A1' becomes 'a1'. */
export const normalizedLevel = (a: PlacementAssessment) => (overallLevel(a) === 'Pre-A1' ? 'a1' : overallLevel(a).toLowerCase());

const probability = (i: PlacementItem, theta: number) => 1 / (1 + Math.exp(-i.discrimination * (theta - i.difficulty)));
const itemInformation = (i: PlacementItem, theta: number) => {
	const p = probability(i, theta);
	return i.discrimination * i.discrimination * p * (1 - p);
};

export class PlacementEngine {
	readonly maximumItems: number;
	readonly minimumItemsPerDomain: number;
	private items: PlacementItem[];
	private initialTheta: number;
	private theta = {} as Record<PlacementDomain, number>;
	private information = {} as Record<PlacementDomain, number>;
	private counts = {} as Record<PlacementDomain, number>;
	private _responses: PlacementResponse[] = [];

	constructor(a: { items: Iterable<PlacementItem>; language: string; initialLevel?: string; minimumItemsPerDomain?: number; maximumItems?: number }) {
		this.language = a.language;
		this.minimumItemsPerDomain = a.minimumItemsPerDomain ?? 3;
		this.maximumItems = a.maximumItems ?? 20;
		this.items = [...a.items].filter((i) => i.language.toLowerCase() === a.language.toLowerCase() && isMeasurementApproved(i));
		this.initialTheta = thetaForCefr(a.initialLevel ?? 'A1');
		for (const d of PLACEMENT_DOMAINS) {
			this.theta[d] = this.initialTheta;
			this.information[d] = 0.7;
			this.counts[d] = 0;
		}
	}
	readonly language: string;

	get responses(): readonly PlacementResponse[] {
		return this._responses;
	}
	get approvedItemCount(): number {
		return this.items.length;
	}

	get hasMinimumCoverage(): boolean {
		return PLACEMENT_DOMAINS.every((d) => {
			const di = this.items.filter((i) => i.domain === d);
			if (di.length < this.minimumItemsPerDomain + 1) return false;
			const ds = di.map((i) => i.difficulty);
			return Math.min(...ds) <= -1 && Math.max(...ds) >= 1;
		});
	}

	nextItem(): PlacementItem | null {
		const available = this.items.filter((i) => !this._responses.some((r) => r.item.id === i.id));
		if (available.length === 0 || this.shouldStop) return null;
		const underSampled = PLACEMENT_DOMAINS.filter((d) => (this.counts[d] ?? 0) < this.minimumItemsPerDomain);
		const target = underSampled.length > 0
			? underSampled.reduce((a, b) => ((this.counts[a] ?? 0) <= (this.counts[b] ?? 0) ? a : b))
			: PLACEMENT_DOMAINS.reduce((a, b) => (this.estimateFor(a).standardError >= this.estimateFor(b).standardError ? a : b));
		const domainItems = available.filter((i) => i.domain === target);
		if (domainItems.length === 0) return available[0];
		const theta = this.theta[target] ?? this.initialTheta;
		return domainItems.reduce((best, cand) => {
			const bi = itemInformation(best, theta);
			const ci = itemInformation(cand, theta);
			if (Math.abs(ci - bi) < 0.0001) return cand.id < best.id ? cand : best;
			return ci > bi ? cand : best;
		});
	}

	answer(a: { item: PlacementItem; selectedIndex: number; responseTimeMs: number; now?: Date }): PlacementResponse {
		if (!this.items.some((c) => c.id === a.item.id)) throw new Error('Only approved items from this bank can be scored.');
		if (this._responses.some((r) => r.item.id === a.item.id)) throw new Error(`Placement item ${a.item.id} was already answered.`);
		const d = a.item.domain;
		const theta = this.theta[d] ?? this.initialTheta;
		const p = probability(a.item, theta);
		const outcome = a.selectedIndex === a.item.correctIndex ? 1 : 0;
		const info = clamp(itemInformation(a.item, theta), 0.08, 2.5);
		const step = clamp((a.item.discrimination * (outcome - p)) / Math.sqrt((this.information[d] ?? 0.7) + info), -0.9, 0.9);
		this.theta[d] = clamp(theta + step, -3, 3);
		this.information[d] = (this.information[d] ?? 0.7) + info;
		this.counts[d] = (this.counts[d] ?? 0) + 1;
		const response: PlacementResponse = { item: a.item, selectedIndex: a.selectedIndex, answeredAt: a.now ?? new Date(), responseTimeMs: a.responseTimeMs, isCorrect: a.selectedIndex === a.item.correctIndex };
		this._responses.push(response);
		return response;
	}

	get shouldStop(): boolean {
		if (this._responses.length >= this.maximumItems) return true;
		if (PLACEMENT_DOMAINS.some((d) => (this.counts[d] ?? 0) < this.minimumItemsPerDomain)) return false;
		return PLACEMENT_DOMAINS.every((d) => this.estimateFor(d).standardError <= 0.72);
	}

	estimateFor(d: PlacementDomain): PlacementAbilityEstimate {
		return { domain: d, theta: this.theta[d] ?? this.initialTheta, standardError: 1 / Math.sqrt(this.information[d] ?? 0.7), responses: this.counts[d] ?? 0 };
	}

	result(now?: Date): PlacementAssessment {
		const versions = [...new Set(this._responses.map((r) => r.item.bankVersion))].filter((v) => v.trim() !== '');
		const estimates = Object.fromEntries(PLACEMENT_DOMAINS.map((d) => [d, this.estimateFor(d)])) as Record<PlacementDomain, PlacementAbilityEstimate>;
		return {
			language: this.language,
			estimates,
			responses: [...this._responses],
			completedAt: now ?? new Date(),
			bankVersion: versions.join(','),
			isProvisional: !this.shouldStop || PLACEMENT_DOMAINS.some((d) => confidenceOf(this.estimateFor(d)) < 0.35)
		};
	}
}

// ---- documents (PlacementProfileService) ----------------------------------------------------------------------

export const estimateMap = (e: PlacementAbilityEstimate): Raw => ({
	theta: e.theta,
	standardError: e.standardError,
	information: 1 / (e.standardError * e.standardError),
	confidence: confidenceOf(e),
	responses: e.responses,
	level: cefrForTheta(e.theta),
	lowerLevel: cefrForTheta(lowerTheta(e)),
	upperLevel: cefrForTheta(upperTheta(e)),
	lowerTheta: lowerTheta(e),
	upperTheta: upperTheta(e)
});

/** `saveInitialAssessment`: the profile document (merge) and one attempt document, in one batch. Timestamps as {$timestamp}. */
export function initialAssessmentDocs(a: PlacementAssessment): { profile: Raw; attempt: Raw } {
	const domains: Raw = {};
	for (const d of PLACEMENT_DOMAINS) domains[d] = estimateMap(a.estimates[d]);
	const at = { $timestamp: a.completedAt.toISOString() };
	return {
		profile: {
			language: a.language.toLowerCase(),
			overallLevel: overallLevel(a),
			overallTheta: overallTheta(a),
			overallConfidence: overallConfidence(a),
			isProvisional: a.isProvisional,
			domains,
			bankVersion: a.bankVersion,
			initialAssessmentAt: at,
			lastCalibratedAt: at,
			calibrationSource: 'reviewed_item_bank'
		},
		attempt: {
			completedAt: at,
			overallLevel: overallLevel(a),
			overallTheta: overallTheta(a),
			overallConfidence: overallConfidence(a),
			isProvisional: a.isProvisional,
			bankVersion: a.bankVersion,
			domains,
			responses: a.responses.map((r) => ({ itemId: r.item.id, domain: r.item.domain, difficulty: r.item.difficulty, correct: r.isCorrect, responseTimeMs: r.responseTimeMs }))
		}
	};
}

/** `saveLearnerSelectedPrior` */
export function learnerPriorDoc(language: string, level: string): Raw {
	const theta = thetaForCefr(level);
	const domains: Raw = {};
	for (const d of PLACEMENT_DOMAINS) domains[d] = estimateMap({ domain: d, theta, standardError: 1 / Math.sqrt(0.7), responses: 0 });
	return {
		language: language.toLowerCase(),
		overallLevel: cefrForTheta(theta),
		overallTheta: theta,
		overallConfidence: 0.0,
		isProvisional: true,
		domains,
		lastCalibratedAt: { $serverTimestamp: true },
		calibrationSource: 'learner_selected_start'
	};
}
