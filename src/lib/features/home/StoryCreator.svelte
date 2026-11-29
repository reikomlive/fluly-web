<script lang="ts">
	// The home's "Make a story" entry (AIStoryCreatorSection) and its sheet (AILessonGeneratorSheet + the generation screen).
	// Signed-in people only, like Flutter. The text comes from the Supabase `web-tools` function (action `story`): no key in the browser.
	import { goto } from '$app/navigation';
	import { MAX_RETRIES, MAX_TOPIC_LENGTH, RETRY_COOLDOWN_SECONDS, STORY_IDEAS, STORY_LEVELS, buildStoryLessonDoc, parseStory } from '$lib/domain/story';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { WebToolsError, webTools } from '../web-tools/web-tools';

	const t = i18n.t;
	let open = $state(false);
	let level = $state<(typeof STORY_LEVELS)[number]>('A1');
	let topic = $state('');
	let phase = $state<'form' | 'writing' | 'error'>('form');
	let message = $state('');
	let retries = $state(0);
	let wait = $state(0);
	let timer: ReturnType<typeof setInterval> | undefined;
	// Which request the page is waiting for: leaving the dialog must not open a lesson nobody asked for any more.
	let current = 0;

	const language = $derived(session.profile?.currentLanguage || session.profile?.targetLanguages[0] || 'en');

	function close() {
		current++;
		clearInterval(timer);
		open = false;
	}

	function startCooldown() {
		wait = RETRY_COOLDOWN_SECONDS;
		clearInterval(timer);
		timer = setInterval(() => {
			wait = Math.max(0, wait - 1);
			if (wait === 0) clearInterval(timer);
		}, 1000);
	}

	async function generate() {
		const text = topic.trim();
		const uid = session.user?.uid;
		if (!text || !uid) return;
		const ticket = ++current;
		phase = 'writing';
		try {
			const raw = await webTools('story', { topic: text.slice(0, MAX_TOPIC_LENGTH), level, language });
			const story = parseStory(raw);
			if (!story) throw new WebToolsError('incomplete', 502);
			const doc = buildStoryLessonDoc(story, { id: crypto.randomUUID(), userId: uid, language, level, now: new Date() });
			await (await getBackend()).saveGeneratedLesson(doc);
			if (ticket !== current) return;
			clearInterval(timer);
			open = false;
			await goto(`/lesson/${encodeURIComponent(String(doc.id))}`);
		} catch (e) {
			if (ticket !== current) return;
			message = e instanceof WebToolsError && (e.status === 429 || e.status === 401) ? e.message : t('Server error. Try again.');
			phase = 'error';
			startCooldown();
		}
	}

	function retry() {
		retries += 1;
		void generate();
	}
	function openSheet() {
		phase = 'form';
		retries = 0;
		open = true;
	}
</script>

{#if session.status === 'signed-in'}
	<section class="entry" aria-label={t('Make a story')}>
		<button type="button" class="card" onclick={openSheet} data-testid="story-open">
			<span class="icon" aria-hidden="true">✨</span>
			<span class="text">
				<strong>{t('Make a story')}</strong>
				<span class="sub">{t('Create an AI lesson about any topic')}</span>
			</span>
			<span aria-hidden="true" class="chev">›</span>
		</button>
	</section>
{/if}

{#if open}
	<Modal title={t('AI Lesson Creator')} onclose={close} testid="story-dialog" blocking={phase === 'writing'}>
		{#if phase === 'form'}
			<form class="form" onsubmit={(e) => (e.preventDefault(), void generate())}>
				<fieldset class="levels">
					<legend>{t('Difficulty')}</legend>
					{#each STORY_LEVELS as l (l)}
						<label class:on={level === l}><input type="radio" name="story-level" value={l} bind:group={level} data-testid={`story-level-${l}`} />{l}</label>
					{/each}
				</fieldset>
				<ul class="ideas" aria-label={t('Story ideas')}>
					{#each STORY_IDEAS as idea (idea)}
						<li><button type="button" onclick={() => (topic = idea)}>{idea}</button></li>
					{/each}
				</ul>
				<label class="topic">
					{t('What kind of story do you want?')}
					<textarea bind:value={topic} rows="4" maxlength={MAX_TOPIC_LENGTH} placeholder={t('e.g., A sci-fi story about a robot learning to paint...')} data-testid="story-topic"></textarea>
				</label>
				<div class="actions">
					<Button variant="quiet" onclick={close}>{t('Cancel')}</Button>
					<Button type="submit" variant="primary" disabled={topic.trim() === ''} data-testid="story-generate">{t('Generate Lesson')}</Button>
				</div>
			</form>
		{:else if phase === 'writing'}
			<div class="busy" role="status" data-testid="story-writing">
				<strong>{t('Writing Story')}</strong>
				<p>{t('We are crafting your unique story...')}</p>
				<p class="sub">{t('This usually takes about 10-20 seconds')}</p>
			</div>
		{:else}
			<div class="busy" data-testid="story-error">
				<strong>{t('Generation Failed')}</strong>
				<p role="alert">{message}</p>
				<div class="actions">
					{#if retries < MAX_RETRIES}
						<Button variant="primary" onclick={retry} disabled={wait > 0} data-testid="story-retry">{wait > 0 ? t('Wait {seconds}s', { seconds: wait }) : t('Retry')}</Button>
					{:else}
						<Button onclick={close} data-testid="story-back">{t('Go Back')}</Button>
					{/if}
				</div>
			</div>
		{/if}
	</Modal>
{/if}

<style>
	.entry {
		max-inline-size: 60rem;
		margin-inline: auto;
		padding-inline: var(--space-4);
	}
	.card {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		inline-size: 100%;
		min-block-size: 3.5rem;
		padding: var(--space-3) var(--space-4);
		font: inherit;
		color: inherit;
		text-align: start;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.text {
		display: grid;
		flex: 1;
	}
	.sub {
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.chev {
		color: var(--c-muted);
	}
	.form {
		display: grid;
		gap: var(--space-3);
	}
	.levels {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		border: 0;
		margin: 0;
		padding: 0;
	}
	.levels legend {
		font-weight: 700;
		margin-block-end: var(--space-2);
	}
	.levels label {
		min-inline-size: 2.75rem;
		min-block-size: 2.75rem;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-1);
		border: 1px solid var(--c-border);
		border-radius: 999px;
		cursor: pointer;
	}
	.levels label.on {
		border-color: var(--c-accent);
		outline: 2px solid var(--c-accent);
	}
	.levels label {
		position: relative;
	}
	.levels input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}
	.levels label:has(input:focus-visible) {
		outline: 2px solid var(--c-accent);
		outline-offset: 2px;
	}
	.ideas {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.ideas button {
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		font-size: 0.8125rem;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.topic {
		display: grid;
		gap: var(--space-1);
		font-weight: 700;
	}
	textarea {
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		padding: var(--space-3);
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
	}
	.busy {
		display: grid;
		gap: var(--space-2);
	}
	.busy p {
		margin: 0;
	}
</style>
