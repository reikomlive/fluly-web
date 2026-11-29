<script lang="ts">
	// /admin: all ten tabs of admin_screen.dart: Learning, Analytics, Retention, Codes, Users, CMS, Import/Publish, Leaderboard, Bugs and Reports. Shown to the admin email only (the rules decide what the data allows);
	// everyone else is sent to the start page and nothing admin related is rendered or linked.
	import { goto } from '$app/navigation';
	import { isAdmin, banCollection, parseAdminUser, parseLeaderboardUser, parseXpInput, type AdminLeaderboardUser, parseBug, parsePromo, parseReport, promoCodeDocs, REPORT_TYPES, type AdminUser, type Bug, type PromoCode, type Report } from '$lib/domain/admin';
	import { getBackend } from '$lib/firebase/backend';
	import { adminSetPremium } from '$lib/features/premium/premium-client';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import AnalyticsTab from './AnalyticsTab.svelte';
	import LearningTab from './LearningTab.svelte';
	import ContentTab from './ContentTab.svelte';
	import ImportTab from './ImportTab.svelte';

	type Tab = 'learning' | 'analytics' | 'retention' | 'codes' | 'users' | 'cms' | 'import' | 'leaderboard' | 'bugs' | 'reports';
	// Flutter's tab order (admin_screen.dart). The web opens on Reports, as it did before the other tabs were ported.
	const TABS: Array<[Tab, string]> = [['learning', 'Learning'], ['analytics', 'Analytics'], ['retention', 'Retention'], ['codes', 'Codes'], ['users', 'Users'], ['cms', 'CMS'], ['import', 'Import/Publish'], ['leaderboard', 'Leaderboard'], ['bugs', 'Bugs'], ['reports', 'Reports']];
	let tab = $state<Tab>('reports');
	let board = $state.raw<AdminLeaderboardUser[] | null>(null);
	let boardFailed = $state(false);
	let boardEmails = $state<Record<string, string>>({});
	let xpFor = $state.raw<AdminLeaderboardUser | null>(null);
	let xpText = $state('');
	let codes = $state.raw<PromoCode[]>([]);
	let codeFilter = $state('');
	let gen = $state({ custom: '', count: 1, amount: 0, currency: 'USD', days: 30, lifetime: false });
	let generated = $state<string[]>([]);
	let reportType = $state<string>('user');
	let reports = $state.raw<Report[]>([]);
	let bugOpen = $state(true);
	let bugs = $state.raw<Bug[]>([]);
	let query = $state('');
	let users = $state.raw<AdminUser[]>([]);
	let claimed = $state<Record<string, string[]>>({});
	let note = $state('');
	let searched = $state(false);

	const allowed = $derived(session.status === 'signed-in' && isAdmin(session.user?.email));
	$effect(() => {
		if (session.status === 'guest' || (session.status === 'signed-in' && !isAdmin(session.user?.email))) void goto('/', { replaceState: true });
	});
	$effect(() => {
		if (!allowed || tab !== 'reports') return;
		const type = reportType;
		void getBackend().then((b) => b.adminListReports(type)).then((d) => (reports = d.map((x) => parseReport(x.id, x.data)))).catch(() => (note = 'Could not load.'));
	});
	$effect(() => {
		if (!allowed || tab !== 'bugs') return;
		const open = bugOpen;
		void getBackend().then((b) => b.adminListBugs(open)).then((d) => (bugs = d.map((x) => parseBug(x.id, x.data)))).catch(() => (note = 'Could not load.'));
	});

	async function resolve(r: Report, ban: boolean) {
		const col = banCollection(r.type);
		try {
			await (await getBackend()).adminResolveReport(r.id, ban && col ? { collection: col, id: r.targetId } : undefined);
			reports = reports.filter((x) => x.id !== r.id);
			note = ban ? 'Banned.' : 'Dismissed.';
		} catch {
			note = 'Could not update.';
		}
	}
	async function setBug(b: Bug, status: 'in_progress' | 'resolved') {
		try {
			await (await getBackend()).adminSetBugStatus(b.id, status);
			bugs = bugs.filter((x) => x.id !== b.id);
		} catch {
			note = 'Could not update.';
		}
	}
	$effect(() => {
		if (!allowed || tab !== 'codes') return;
		void getBackend().then((b) => b.adminListPromoCodes()).then((d) => (codes = d.map((x) => parsePromo(x.id, x.data)))).catch(() => (note = 'Could not load.'));
	});
	async function generate(e: SubmitEvent) {
		e.preventDefault();
		const docs = promoCodeDocs({ custom: gen.custom, count: Math.min(100, Math.max(1, Math.trunc(gen.count))), amount: gen.amount, currency: gen.currency.trim().toUpperCase() || 'USD', expiresAt: new Date(Date.now() + gen.days * 86_400_000), lifetime: gen.lifetime });
		try {
			await (await getBackend()).adminCreatePromoCodes(docs);
			generated = docs.map((d) => d.id);
			codes = (await (await getBackend()).adminListPromoCodes()).map((x) => parsePromo(x.id, x.data));
		} catch {
			note = 'Could not create the codes.';
		}
	}
	async function removeCode(id: string) {
		try {
			await (await getBackend()).adminDeletePromoCode(id);
			codes = codes.filter((c) => c.id !== id);
		} catch {
			note = 'Could not delete the code.';
		}
	}
	async function togglePremium(u: AdminUser) {
		const r = await adminSetPremium(u.id, !u.isPremium);
		if (!r.ok) return void (note = r.message ?? 'Could not update Premium.');
		users = users.map((x) => (x.id === u.id ? { ...x, isPremium: !u.isPremium } : x));
		note = u.isPremium ? 'Premium removed.' : 'Premium granted.';
	}
	async function search(e: SubmitEvent) {
		e.preventDefault();
		const q = query.trim();
		if (!q) return;
		users = (await (await getBackend()).adminSearchUsers(q).catch(() => [])).map((d) => parseAdminUser(d.id, d.data));
		searched = true;
	}
	async function loadBoard() {
		boardFailed = false;
		board = null;
		try {
			board = (await (await getBackend()).adminTopUsers(50)).map((x) => parseLeaderboardUser(x.id, x.data));
		} catch {
			boardFailed = true;
		}
	}
	$effect(() => {
		if (!allowed || tab !== 'leaderboard' || board !== null || boardFailed) return;
		void loadBoard();
	});
	/** Opening a row shows its contact: the legacy public email, else the one in the private profile. */
	async function openRow(u: AdminLeaderboardUser, open: boolean) {
		if (!open || u.email || u.id in boardEmails) return;
		boardEmails = { ...boardEmails, [u.id]: (await (await getBackend()).adminPrivateEmail(u.id)) ?? '' };
	}
	async function saveXp(e: SubmitEvent) {
		e.preventDefault();
		const u = xpFor;
		if (!u) return;
		const xp = parseXpInput(String(xpText ?? ""));
		xpFor = null;
		try {
			await (await getBackend()).adminSetXp(u.id, xp);
			note = `Updated ${u.displayName} to ${xp} XP`;
			await loadBoard();
		} catch {
			note = 'Could not update.';
		}
	}
	const rankClass = (i: number) => (i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : '');
	async function showCodes(id: string) {
		claimed = { ...claimed, [id]: await (await getBackend()).adminClaimedCodes(id).catch(() => []) };
	}
</script>

{#if allowed}
	<section class="admin" aria-labelledby="ad-h">
		<h1 id="ad-h">Admin</h1>
		<div class="row" role="tablist" aria-label="Admin sections">
			{#each TABS as [id, label] (id)}
				<button type="button" role="tab" aria-selected={tab === id} class:on={tab === id} onclick={() => ((tab = id), (note = ''))} data-testid={`ad-tab-${id}`}>{label}</button>
			{/each}
		</div>
		{#if note}<p role="status" data-testid="ad-note">{note}</p>{/if}
		{#if tab === 'learning'}
			<LearningTab />
		{:else if tab === 'analytics'}
			<AnalyticsTab />
		{:else if tab === 'retention'}
			<AnalyticsTab initial="retention" />
		{:else if tab === 'cms'}
			<ContentTab />
		{:else if tab === 'import'}
			<ImportTab />
		{:else if tab === 'reports'}
			<label>Type<select bind:value={reportType} data-testid="ad-type">{#each REPORT_TYPES as r (r)}<option value={r}>{r}</option>{/each}</select></label>
			{#if reports.length === 0}<p data-testid="ad-no-reports">No pending reports.</p>{/if}
			<ul class="list">
				{#each reports as r (r.id)}
					<li class="card" data-testid="ad-report">
						<p><b>{r.type}</b> · target {r.targetId} · by {r.reporterId}</p>
						<p>{r.reason}</p>
						<div class="row">
							<Button variant="quiet" onclick={() => resolve(r, false)} data-testid="ad-dismiss">Dismiss</Button>
							{#if banCollection(r.type)}<Button variant="primary" onclick={() => resolve(r, true)} data-testid="ad-ban">Ban</Button>{/if}
						</div>
					</li>
				{/each}
			</ul>
		{:else if tab === 'bugs'}
			<div class="row"><Button variant={bugOpen ? 'primary' : undefined} onclick={() => (bugOpen = true)} data-testid="ad-open">Open</Button><Button variant={bugOpen ? undefined : 'primary'} onclick={() => (bugOpen = false)}>Resolved / Closed</Button></div>
			{#if bugs.length === 0}<p data-testid="ad-no-bugs">{bugOpen ? 'No open bugs!' : 'No resolved history.'}</p>{/if}
			<ul class="list">
				{#each bugs as b (b.id)}
					<li class="card" data-testid="ad-bug">
						<p><b>{b.title}</b> · {b.severity} · {b.status}</p>
						<p>{b.description}</p>
						<p class="muted">{b.userEmail} ({b.userId}) · {b.deviceInfo} · {b.appVersion}</p>
						{#if bugOpen}<div class="row"><Button variant="quiet" onclick={() => setBug(b, 'in_progress')}>In progress</Button><Button variant="primary" onclick={() => setBug(b, 'resolved')} data-testid="ad-resolve">Resolve</Button></div>{/if}
					</li>
				{/each}
			</ul>
		{:else if tab === 'codes'}
			<form onsubmit={generate} class="card" data-testid="ad-gen">
				<label>Custom code (one code only)<input bind:value={gen.custom} maxlength="40" data-testid="ad-gen-custom" /></label>
				<label>How many<input type="number" min="1" max="100" bind:value={gen.count} data-testid="ad-gen-count" /></label>
				<label>Amount paid<input type="number" min="0" step="0.01" bind:value={gen.amount} /></label>
				<label>Currency<input bind:value={gen.currency} maxlength="5" /></label>
				<label>Valid for (days)<input type="number" min="1" max="3650" bind:value={gen.days} /></label>
				<label class="inline"><input type="checkbox" bind:checked={gen.lifetime} /> Lifetime</label>
				<Button type="submit" variant="primary" data-testid="ad-gen-submit">Generate</Button>
			</form>
			{#if generated.length}<p data-testid="ad-generated">{generated.length} codes generated: {generated.join(' ')}</p>{/if}
			<input bind:value={codeFilter} placeholder="Filter codes" aria-label="Filter codes" data-testid="ad-code-filter" />
			<ul class="list">
				{#each codes.filter((c) => c.id.includes(codeFilter.toUpperCase())) as c (c.id)}
					<li class="card" data-testid="ad-code">
						<p><b>{c.id}</b> · {c.isClaimed ? `claimed by ${c.claimedBy ?? '?'}` : 'unclaimed'} · {c.source} · {c.amount} {c.currency}{c.expires ? ` · expires ${c.expires.slice(0, 10)}` : ' · lifetime'}</p>
						<div class="row"><Button variant="quiet" onclick={() => removeCode(c.id)} data-testid="ad-code-delete">Delete</Button></div>
					</li>
				{/each}
			</ul>
		{:else if tab === 'leaderboard'}
			{#if boardFailed}
				<p role="alert" data-testid="ad-lb-error">Could not load. <Button variant="quiet" onclick={loadBoard}>Retry</Button></p>
			{:else if board === null}
				<p role="status">Loading...</p>
			{:else if board.length === 0}
				<p data-testid="ad-lb-empty">No users found.</p>
			{:else}
				<ol class="list lb" data-testid="ad-lb">
					{#each board as u, i (u.id)}
						<li class="card" data-testid="ad-lb-row">
							<details ontoggle={(e) => openRow(u, (e.currentTarget as HTMLDetailsElement).open)}>
								<summary><span class={`rank ${rankClass(i)}`}>#{i + 1}</span> <b>{u.displayName}</b>{#if u.isPremium} <span title="Premium" aria-label="Premium">&#10004;</span>{/if} <span class="xp" data-testid="ad-lb-xp">{u.xp} XP</span></summary>
								<p>{u.streakDays} Days streak · {u.listeningMinutes}m Listened · {u.lessonsCompleted} Lessons</p>
								<p>Learning: {u.currentLanguage} ({u.level})</p>
								<p>Contact: {u.email || boardEmails[u.id] || 'No Email'}</p>
							</details>
							<div class="row"><Button variant="quiet" onclick={() => ((xpFor = u), (xpText = String(u.xp)))} data-testid="ad-lb-edit">Manage XP</Button></div>
						</li>
					{/each}
				</ol>
			{/if}
		{:else}
			<form onsubmit={search} class="row"><input bind:value={query} placeholder="Email, name or user id" aria-label="Search users" data-testid="ad-search" /><Button type="submit" variant="primary">Search</Button></form>
			{#if searched && users.length === 0}<p data-testid="ad-no-users">No users found.</p>{/if}
			<ul class="list">
				{#each users as u (u.id)}
					<li class="card" data-testid="ad-user">
						<p><b>{u.displayName || u.id}</b> · {u.email} · {u.xp} XP{u.isPremium ? ' · Premium' : ''}{u.isBanned ? ' · Banned' : ''}</p>
						<div class="row"><Button variant="quiet" onclick={() => showCodes(u.id)} data-testid="ad-codes">Claimed codes</Button><Button variant={u.isPremium ? 'quiet' : 'primary'} onclick={() => togglePremium(u)} data-testid="ad-premium">{u.isPremium ? 'Remove Premium' : 'Grant Premium'}</Button></div>
						{#if claimed[u.id]}<p data-testid="ad-codes-list">{claimed[u.id].length ? claimed[u.id].join(', ') : 'No codes claimed by this user.'}</p>{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}
{#if xpFor}
	<Modal title={`Manage XP: ${xpFor.displayName}`} onclose={() => (xpFor = null)} testid="ad-xp-dialog">
		<form onsubmit={saveXp}>
			<label>Set new XP value (0 to reset/ban)<input type="number" inputmode="numeric" min="0" step="1" bind:value={xpText} data-testid="ad-xp-input" /></label>
			<div class="row"><Button variant="quiet" onclick={() => (xpFor = null)}>Cancel</Button><Button type="submit" variant="primary" data-testid="ad-xp-save">Update Score</Button></div>
		</form>
	</Modal>
{/if}

<style>
	.rank {
		display: inline-block;
		min-inline-size: 2.25rem;
		padding: 0 var(--space-2);
		color: #fff;
		font-weight: 800;
		text-align: center;
		background: #546e7a;
		border-radius: 999px;
	}
	.rank.gold {
		background: #8a6508;
	}
	.rank.silver {
		background: #6b6b6b;
	}
	.rank.bronze {
		background: #8c4a2f;
	}
	.xp {
		margin-inline-start: var(--space-2);
		color: var(--c-accent, #6d28d9);
		font-weight: 700;
	}
	ol.lb {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.admin {
		display: grid;
		gap: var(--space-3);
		max-inline-size: 64rem;
		min-inline-size: 0;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	p {
		margin: 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	[role='tab'] {
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	[role='tab'].on {
		font-weight: 800;
		border-color: var(--c-accent, #2e7d32);
	}
	.list {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.muted {
		color: var(--c-muted);
	}
	input,
	select {
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	label {
		display: grid;
		gap: var(--space-1);
	}
	label.inline {
		display: flex;
		gap: var(--space-2);
		align-items: center;
	}
</style>
