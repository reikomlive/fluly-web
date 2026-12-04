<script lang="ts">
	// TutorScheduleDialog: "{name} is offline" with Message Tutor, Follow Tutor and the weekly schedule (days with open hours only).
	import { goto } from '$app/navigation';
	import { activeDays, type Tutor } from '$lib/domain/tutors';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Avatar from '$lib/ui/Avatar.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { toast } from '$lib/ui/toast';

	let { tutor, following, onclose }: { tutor: Tutor; following: boolean; onclose: () => void } = $props();
	const t = i18n.t;
	const me = $derived(session.user?.uid ?? '');
	const days = $derived(activeDays(tutor));
	let modal = $state<{ close(): void }>();

	function message() {
		modal?.close();
		void goto(`/inbox?with=${encodeURIComponent(tutor.userId)}`);
	}
	async function toggleFollow() {
		const on = !following;
		const list = Array.isArray(session.profile?.doc.following) ? (session.profile!.doc.following as string[]) : [];
		session.mergeProfileDoc({ following: on ? [...list.filter((x) => x !== tutor.userId), tutor.userId] : list.filter((x) => x !== tutor.userId) });
		try {
			await (await getBackend()).setFollow(me, tutor.userId, on);
		} catch {
			session.mergeProfileDoc({ following: list });
			toast(t('Could not update follow. Please try again.'));
		}
	}
</script>

<Modal bind:this={modal} title={t('{name} is offline', { name: tutor.name })} {onclose} dismissible testid="tt-offline">
	<div class="who"><Avatar name={tutor.name} src={/^https?:\/\//i.test(tutor.imageUrl) ? tutor.imageUrl : null} size={48} /><p>{t('Follow to know when the lesson starts')}</p></div>
	<div class="actions">
		<Button variant="primary" onclick={message} data-testid="tt-message">{t('Message Tutor')}</Button>
		<Button variant="quiet" onclick={toggleFollow} aria-pressed={following} data-testid="tt-follow-btn">{following ? t('Following') : t('Follow Tutor')}</Button>
	</div>
	<h3>{t('Weekly Schedule')}</h3>
	{#if days.length === 0}
		<p class="muted" data-testid="tt-no-hours">{t('No scheduled hours. Contact tutor directly.')}</p>
	{:else}
		<ul class="days" data-testid="tt-schedule">{#each days as d (d.dayName)}<li><b>{t(d.dayName)}</b><span>{d.times}</span></li>{/each}</ul>
	{/if}
</Modal>

<style>
	p,
	h3 {
		margin: 0;
	}
	.who {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		margin-block-end: var(--space-3);
	}
	.actions {
		display: grid;
		gap: var(--space-2);
		margin-block-end: var(--space-4);
	}
	h3 {
		margin-block-end: var(--space-2);
		font-size: 0.9375rem;
		color: var(--c-accent);
	}
	.muted {
		color: var(--c-muted);
	}
	.days {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.days li {
		display: flex;
		gap: var(--space-3);
		justify-content: space-between;
		padding: var(--space-2) var(--space-3);
		background: var(--c-surface-subtle);
		border-radius: 0.5rem;
	}
	.days span {
		color: var(--c-accent);
		text-align: end;
	}
</style>
