<script lang="ts">
	// ContextualProfilePrompt: a quiet card suggesting one missing profile field, 8 s into a deliberate visit to Library, Inbox or
	// Speak (the policy decides: 2 visits, accounts older than a day, once per 7 days, each field twice and 30 days apart).
	// Loaded by the app layout on those screens only. The photo question opens the same picker and upload as Edit profile.
	import { page } from '$app/state';
	import { ProfilePromptPolicy, type ProfilePromptField, type PromptUser } from '$lib/domain/profile-prompt-policy';
	import { pushPrompt } from '$lib/features/push/prompt-state.svelte';
	import { writeProfile } from '$lib/features/home/home-actions';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import { browserPrefs } from '$lib/storage/prefs';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import PhotoPicker from './PhotoPicker.svelte';

	const t = i18n.t;
	/** Flutter's tab numbers (1 Library, 4 Inbox, 5 Practice). */
	const TABS: Record<string, number> = { library: 1, inbox: 4, speak: 5 };
	const tab = $derived(TABS[page.url.pathname.split('/')[1] ?? ''] ?? null);
	const uid = $derived(session.status === 'signed-in' ? (session.user?.uid ?? null) : null);
	const ready = $derived(!pushPrompt.active);

	let policy: ProfilePromptPolicy | undefined;
	let field = $state<ProfilePromptField | null>(null);
	let shownFor = $state<string | null>(null);
	let menu = $state(false);
	let sheet = $state(false);
	let value = $state('');
	let busy = $state(false);
	let uploading = $state(false);
	let error = $state('');
	let modal = $state<{ close(): void }>();

	const user = (): PromptUser | null => {
		const p = session.profile;
		const id = session.user?.uid;
		if (!p || !id) return null;
		const d = p.doc ?? {};
		const c = d.createdAt;
		const at = c && typeof c === 'object' && typeof (c as { seconds?: unknown }).seconds === 'number' ? new Date((c as { seconds: number }).seconds * 1000) : typeof c === 'string' ? new Date(c) : null;
		return { id, createdAt: at && !Number.isNaN(at.getTime()) ? at : null, photoUrl: typeof d.photoUrl === 'string' ? d.photoUrl : session.user?.photoUrl, bio: typeof d.bio === 'string' ? d.bio : '', topics: p.topics ?? [], learningGoal: p.learningGoal };
	};

	// Every change of screen, push-prompt state or account starts the 8 s wait again; leaving cancels it.
	$effect(() => {
		field = null;
		menu = false;
		if (tab === null || !uid || !ready) return;
		const here = tab;
		const timer = setTimeout(() => {
			try {
				// Not over a dialog, and only while the person is looking at the page.
				if (document.visibilityState !== 'visible' || document.querySelector('dialog[open]')) return;
				const u = user();
				if (!u || u.id !== uid) return;
				policy ??= new ProfilePromptPolicy(browserPrefs());
				policy.recordVisit(uid, here);
				const next = policy.candidate(u, here, new Date(), { allowPhoto: true });
				if (!next) return;
				policy.recordShown(uid, next, new Date());
				shownFor = uid;
				field = next;
			} catch {
				// An optional suggestion must never get in the way.
			}
		}, 8000);
		return () => clearTimeout(timer);
	});

	const done = $derived.by(() => {
		const u = user();
		if (!field || !u) return false;
		return field === 'photo' ? !!u.photoUrl?.trim() : field === 'bio' ? !!u.bio?.trim() : field === 'topics' ? u.topics.length > 0 : !!u.learningGoal?.trim();
	});
	const visible = $derived(field !== null && !done && shownFor === uid);

	const TITLE = (f: ProfilePromptField) => (f === 'photo' ? t('Help conversation partners recognize you') : f === 'bio' ? t('Give people an easy way to say hello') : f === 'topics' ? t('What do you enjoy talking about?') : t('What would you like to do with your new language?'));
	const ACTION = (f: ProfilePromptField) => (f === 'photo' ? t('Add a photo') : f === 'bio' ? t('Add a short bio') : f === 'topics' ? t('Add interests') : t('Add a learning goal'));
	const HINT = (f: ProfilePromptField) => (f === 'topics' ? t('Music, travel, cooking…') : f === 'bio' ? t('A little about you and what you enjoy…') : t('For example, feel confident when traveling'));
	const PATH: Record<string, string> = { photo: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', bio: 'M12 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2', topics: 'M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10z', goal: 'M5 21V4m0 0h11l-2 4 2 4H5' };

	function openSheet() {
		value = '';
		error = '';
		busy = false;
		uploading = false;
		sheet = true;
	}
	function dontAsk() {
		if (field && uid) {
			try {
				policy?.disable(uid, field);
			} catch {
				// ignore
			}
		}
		field = null;
	}
	async function save() {
		const f = field;
		const text = value.trim();
		if (!f || busy || !text || session.user?.uid !== uid) return;
		const topics = [...new Set(text.split(',').map((s) => s.trim()).filter(Boolean))];
		if (f === 'topics' && topics.length === 0) return;
		busy = true;
		error = '';
		try {
			await writeProfile(f === 'bio' ? { bio: text } : f === 'topics' ? { topics } : { learningGoal: text });
			modal?.close();
		} catch {
			error = t('Could not save. Please try again.');
		} finally {
			busy = false;
		}
	}
</script>

{#if visible && field}
	<section class="card" aria-label={ACTION(field)} data-testid="pp-card">
		<span class="badge" aria-hidden="true"><svg viewBox="0 0 24 24"><path d={PATH[field]} /></svg></span>
		<div class="body">
			<p class="title">{TITLE(field)}</p>
			<Button variant="primary" onclick={openSheet} data-testid="pp-action">{ACTION(field)}</Button>
		</div>
		<div class="tools">
			<button type="button" class="x" aria-label={t('Not now')} onclick={() => (field = null)} data-testid="pp-dismiss">×</button>
			<button type="button" class="x" aria-label={t('More options')} aria-expanded={menu} onclick={() => (menu = !menu)} data-testid="pp-more">…</button>
			{#if menu}
				<button type="button" class="never" onclick={dontAsk} data-testid="pp-never">{t("Don't ask again")}</button>
			{/if}
		</div>
	</section>
{/if}

{#if sheet && field}
	<Modal title={ACTION(field)} onclose={() => ((sheet = false), done && (field = null))} bind:this={modal} sheet testid="pp-sheet">
		<p class="note">{t('This will be visible on your profile. Sharing is optional.')}</p>
		{#if field === 'photo'}
			<PhotoPicker variant="button" bind:busy={uploading} onsaved={() => modal?.close()} />
			<div class="row">
				<Button variant="quiet" onclick={() => modal?.close()} disabled={uploading} data-testid="pp-cancel">{t('Not now')}</Button>
			</div>
		{:else}
			<label class="fld">
				<span class="sr">{ACTION(field)}</span>
				<textarea bind:value rows="3" maxlength={field === 'bio' ? 280 : 160} placeholder={HINT(field)} disabled={busy} data-testid="pp-input"></textarea>
			</label>
			{#if error}<p class="err" role="alert" data-testid="pp-error">{error}</p>{/if}
			<div class="row">
				<Button variant="quiet" onclick={() => modal?.close()} disabled={busy} data-testid="pp-cancel">{t('Not now')}</Button>
				<Button variant="primary" onclick={save} disabled={busy || !value.trim()} data-testid="pp-save">{busy ? t('Saving...') : t('Save')}</Button>
			</div>
		{/if}
	</Modal>
{/if}

<style>
	.card {
		position: sticky;
		inset-block-end: var(--space-3);
		z-index: 20;
		display: flex;
		gap: var(--space-3);
		align-items: flex-start;
		inline-size: min(37.5rem, calc(100% - 2rem));
		margin: var(--space-3) auto;
		padding: var(--space-3) var(--space-2) var(--space-3) var(--space-4);
		background: var(--c-surface-elevated);
		border: 1px solid var(--c-border-strong);
		border-radius: 1.4rem;
		box-shadow: var(--c-shadow);
		animation: pp-in var(--duration-base, 0.2s) var(--ease-out, ease-out);
	}
	@keyframes pp-in {
		from {
			opacity: 0;
			transform: translateY(0.5rem);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.card {
			animation: none;
		}
	}
	.badge {
		flex: none;
		display: grid;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 0.9rem;
	}
	.badge svg {
		inline-size: 1.4rem;
		block-size: 1.4rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.body {
		flex: 1;
		min-inline-size: 0;
		display: grid;
		gap: var(--space-2);
		justify-items: start;
	}
	.title {
		margin: 0;
		font-weight: 600;
		line-height: 1.35;
		color: var(--c-text);
	}
	.tools {
		position: relative;
		display: flex;
		flex-direction: column;
	}
	.x {
		inline-size: 2.75rem;
		block-size: 2.75rem;
		font: inherit;
		font-size: 1.25rem;
		color: var(--c-muted);
		background: none;
		border: 0;
		border-radius: 50%;
		cursor: pointer;
	}
	.x:focus-visible,
	.never:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.never {
		position: absolute;
		inset-inline-end: 0;
		inset-block-start: 100%;
		z-index: 1;
		min-block-size: 2.75rem;
		padding-inline: var(--space-4);
		font: inherit;
		white-space: nowrap;
		color: var(--c-text);
		background: var(--c-surface-elevated);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius);
		box-shadow: var(--c-shadow);
		cursor: pointer;
	}
	.note {
		margin: 0 0 var(--space-3);
		color: var(--c-muted);
		line-height: 1.5;
	}
	.fld textarea {
		inline-size: 100%;
		box-sizing: border-box;
		padding: var(--space-3);
		font: inherit;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius-lg);
		resize: vertical;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.err {
		margin: var(--space-2) 0 0;
		color: var(--c-error);
	}
	.row {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
		margin-block-start: var(--space-4);
	}
</style>
