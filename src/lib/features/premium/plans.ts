// The plans and benefits of the app's paywall (Flutter premium_constants.dart kDirectPrices / kProBenefits and
// AppConstants.getGumroadLink). The web, like Android and the Flutter web build, sells through Gumroad; the key from the
// receipt is then redeemed on /premium.

export type PlanId = '1_month' | '6_months' | '1_year';

export interface Plan {
	id: PlanId;
	duration: string;
	price: number;
	per: string;
	months: number;
}

export const PLANS: Plan[] = [
	{ id: '1_month', duration: '1 month', price: 9.99, per: 'Try Pro with full access', months: 1 },
	{ id: '6_months', duration: '6 months', price: 19.99, per: 'Most popular', months: 6 },
	{ id: '1_year', duration: '1 year', price: 44.99, per: 'Best value', months: 12 }
];

const GUMROAD: Record<PlanId, string> = {
	'1_month': 'https://reikom.gumroad.com/l/linguaflow-monthly',
	'6_months': 'https://reikom.gumroad.com/l/linguaflow-6months',
	'1_year': 'https://reikom.gumroad.com/l/linguaflow-yearly'
};

export function isPlanId(v: unknown): v is PlanId {
	return v === '1_month' || v === '6_months' || v === '1_year';
}

/** Checkout link for a plan; anything unknown gets the monthly one, like the app. */
export function gumroadLink(id: string): string {
	return isPlanId(id) ? GUMROAD[id] : GUMROAD['1_month'];
}

/** "$3.33/mo" for plans longer than a month, null for the monthly plan. */
export function perMonth(plan: Plan): string | null {
	return plan.months > 1 ? `$${(plan.price / plan.months).toFixed(2)}/mo` : null;
}

export const BENEFITS: { note: string; description: string }[] = [
	{ note: 'Premium voices', description: 'Listen with natural AI voices, with no daily limit.' },
	{ note: 'Unlimited AI rewrites', description: 'Rewrite lessons with AI as often as you like. Free accounts have a daily limit.' },
	{ note: 'More AI lesson analysis', description: 'Up to 50 AI analyses a day, instead of 5.' },
	{ note: 'Unlimited word expansions', description: 'Add more words to your lessons with no daily limit.' },
	{ note: 'Unlimited quiz hearts', description: 'Keep going in quizzes, however many mistakes you make.' },
	{ note: 'Free streak repairs', description: 'Restore a broken streak without spending coins.' },
	{ note: 'Support Fluly', description: 'Your subscription helps us add new languages, improve learning tools, pay tutors and maintain servers.' }
];

const SUPPORT_MESSAGE = 'Hello, I would like to purchase a premium code via bank transfer/other method.';
export const SUPPORT_EMAIL = `mailto:reikomuk@gmail.com?subject=${encodeURIComponent('Fluly Premium Request')}&body=${encodeURIComponent(SUPPORT_MESSAGE)}`;
export const SUPPORT_WHATSAPP = `https://wa.me/212621630573?text=${encodeURIComponent(SUPPORT_MESSAGE)}`;
