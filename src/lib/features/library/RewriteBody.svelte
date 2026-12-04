<script lang="ts">
	// AI Rewrite of a lesson (the "Target Level" dialog, the "Rewriting to Level" wait and RewriteService): loaded the first time the tile is used.
	// The new text lesson is saved like the story creator's and opened. The free limit of 2 a day is kept by the server.
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import type { LessonCard } from '$lib/domain/card';
	import { buildRewrittenLessonDoc, parseRewrite, REWRITE_LEVELS, rewriteIsCut, rewriteSource, type RewriteLevel } from '$lib/domain/rewrite';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import '$lib/ui/ui.css';
	import { toast } from '$lib/ui/toast';
	import { WebToolsError, webTools } from '../web-tools/web-tools';

	let { card, uid, source, onclose, onbusy }: { card: LessonCard; uid: string; source: () => Promise<Record<string, unknown>>; onclose: () => void; onbusy: (busy: boolean) => void } = $props();
	const t = i18n.t;
	let phase = $state<'level' | 'writing' | 'error'>('level');
	let level = $state<RewriteLevel>('A1');
	let message = $state('');
	let cut = $state(false);
	// The lesson text is read as soon as the dialog opens, to say up front when it is too long to be rewritten whole.
	onMount(() => void source().then((d) => (cut = rewriteIsCut(d)), () => {}));

	async function rewrite(chosen: RewriteLevel) {
		level = chosen;
		phase = 'writing';
		onbusy(true);
		try {
			const original = await source();
			const text = rewriteSource(original);
			if (!text) throw new WebToolsError('empty', 400);
			const answer = parseRewrite(await webTools('rewrite', { content: text, level: chosen, language: String(original.language ?? card.language) }));
			if (answer.kind === 'off') {
				message = t('AI is not available right now. Please try again later.');
				phase = 'error';
				return;
			}
			if (answer.kind === 'bad') throw new WebToolsError('incomplete', 502);
			const doc = buildRewrittenLessonDoc(original, answer.content, { id: crypto.randomUUID(), uid, level: chosen, originalAuthorId: card.owner || null, now: new Date() });
			await (await getBackend()).saveGeneratedLesson(doc);
			toast(t('Lesson rewritten! ✨'));
			onbusy(false);
			onclose();
			await goto(`/lesson/${encodeURIComponent(String(doc.id))}`);
		} catch (e) {
			// Flutter shows the limit message for every failure of the rewrite; here only a limit says so.
			message = e instanceof WebToolsError && (e.code === 'free-limit' || e.status === 429) ? t('AI Limit reached. Upgrade to Pro.') : t('That did not work. Please try again.');
			phase = 'error';
		} finally {
			onbusy(false);
		}
	}
</script>

{#if phase === 'level'}
	<p class="intro">{t('The AI will rewrite this story for you.')}</p>
	{#if cut}<p class="intro" role="note" data-testid="rewrite-cut">{t('This lesson is long. Only the first part will be rewritten.')}</p>{/if}
	<div class="levels" role="group" aria-label={t('Target Level')}>
		{#each REWRITE_LEVELS as l (l)}
			<button type="button" class="chip" onclick={() => void rewrite(l)} data-testid={`rewrite-${l}`}>{l}</button>
		{/each}
	</div>
{:else if phase === 'writing'}
	<div class="busy" role="status" data-testid="rewrite-writing">
		<p>{t('Rewriting to Level')}</p>
		<strong class="lvl">{level}</strong>
	</div>
{:else}
	<p role="alert" class="err" data-testid="rewrite-error">{message}</p>
	<div class="actions">
		{#if message === t('AI Limit reached. Upgrade to Pro.')}<a class="btn primary" href="/premium" data-testid="rewrite-upgrade">{t('Upgrade')}</a>{/if}
		<Button variant="quiet" onclick={onclose}>{t('Close')}</Button>
	</div>
{/if}

<style>
	.intro {
		margin: 0 0 var(--space-3);
		color: var(--c-muted);
	}
	.levels {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
	}
	.chip {
		min-inline-size: 3.25rem;
		min-block-size: 2.75rem;
		font: inherit;
		font-weight: 700;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border: 1px solid var(--c-accent);
		border-radius: 999px;
		cursor: pointer;
	}
	.chip:focus-visible {
		outline: 3px solid var(--c-focus);
		outline-offset: 2px;
	}
	.busy {
		display: grid;
		justify-items: center;
		gap: var(--space-2);
	}
	.busy p {
		margin: 0;
	}
	.lvl {
		font-size: 2rem;
		letter-spacing: 0.12em;
		color: var(--c-accent);
	}
	.err {
		color: var(--c-error);
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-block-start: var(--space-4);
	}
</style>
