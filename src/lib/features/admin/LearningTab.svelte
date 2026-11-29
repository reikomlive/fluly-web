<script lang="ts">
	// "Learning" tab (push_notifications_tab.dart): saves a learning opportunity into one learner's System Notifications. Like Flutter it sends
	// no push alert and calls no server function; the only write is users/{uid}/notifications (add). Data access: data/learning.ts.
	import { getBackend } from '$lib/firebase/backend';
	import Button from '$lib/ui/Button.svelte';
	import { MESSAGE_MAX, TITLE_MAX, saveOpportunity, validateOpportunity, type Opportunity, type OpportunityErrors } from './data/learning';

	let form = $state<Opportunity>({ userId: '', title: '', message: '', destination: '' });
	let errors = $state<OpportunityErrors>({});
	let saving = $state(false);
	let result = $state<{ ok: boolean; message: string } | null>(null);
	let history = $state<Array<{ title: string; userId: string; at: Date }>>([]);

	async function save(e: SubmitEvent) {
		e.preventDefault();
		errors = validateOpportunity(form);
		if (Object.keys(errors).length) return;
		saving = true;
		result = null;
		const r = await saveOpportunity(await getBackend(), form);
		saving = false;
		if (!r.ok) return void (result = { ok: false, message: r.message });
		history = [{ title: form.title.trim(), userId: form.userId.trim(), at: new Date() }, ...history].slice(0, 30);
		result = { ok: true, message: 'Saved to this learner’s System Notifications.' };
	}
</script>

<section class="learning" aria-labelledby="lr-h">
	<form onsubmit={save} novalidate data-testid="lr-form">
		<p class="eyebrow">LEARNING OPPORTUNITY</p>
		<h2 id="lr-h">Add a useful next step for one learner.</h2>
		<p class="muted">It will appear in System Notifications in their inbox and open the lesson or progress page when tapped. This does not send a push alert.</p>
		<label>Learner ID<input bind:value={form.userId} placeholder="Firebase User ID" autocomplete="off" aria-invalid={!!errors.userId} data-testid="lr-user" /></label>
		{#if errors.userId}<p class="err" data-testid="lr-err-user">{errors.userId}</p>{/if}
		<label>Title<input bind:value={form.title} maxlength={TITLE_MAX} placeholder="A specific learning opportunity" aria-invalid={!!errors.title} data-testid="lr-title" /></label>
		<small class="muted">{form.title.length}/{TITLE_MAX}</small>
		{#if errors.title}<p class="err">{errors.title}</p>{/if}
		<label>Message<textarea bind:value={form.message} maxlength={MESSAGE_MAX} rows="3" placeholder="Explain why this next step fits their progress." aria-invalid={!!errors.message} data-testid="lr-message"></textarea></label>
		<small class="muted">{form.message.length}/{MESSAGE_MAX}</small>
		{#if errors.message}<p class="err">{errors.message}</p>{/if}
		<label>In-app destination<input bind:value={form.destination} placeholder="/lesson/lesson-id or /progress" aria-invalid={!!errors.destination} data-testid="lr-dest" /></label>
		{#if errors.destination}<p class="err" data-testid="lr-err-dest">{errors.destination}</p>{/if}
		<Button type="submit" variant="primary" disabled={saving} data-testid="lr-save">{saving ? 'Saving...' : 'Add to System Notifications'}</Button>
		{#if result}<p role={result.ok ? 'status' : 'alert'} class:err={!result.ok} data-testid="lr-result">{result.message}</p>{/if}
	</form>
	<div>
		<p class="eyebrow">RECENTLY ADDED</p>
		{#if history.length === 0}
			<p class="muted">No learning opportunities added this session.</p>
		{:else}
			<ul data-testid="lr-history">
				{#each history as h, i (i)}<li><b>{h.title}</b> · {h.userId} · {h.at.toLocaleTimeString()}</li>{/each}
			</ul>
		{/if}
	</div>
</section>

<style>
	.learning {
		display: grid;
		gap: var(--space-4);
	}
	form {
		display: grid;
		gap: var(--space-2);
	}
	h2,
	p {
		margin: 0;
	}
	.eyebrow {
		font-size: 0.75rem;
		font-weight: 800;
		letter-spacing: 0.08em;
	}
	.muted {
		color: var(--c-muted);
	}
	.err {
		color: var(--c-danger, #b91c1c);
	}
	label {
		display: grid;
		gap: var(--space-1);
	}
	input,
	textarea {
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	ul {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}
</style>
