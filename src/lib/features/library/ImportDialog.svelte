<script lang="ts">
	// The lesson import dialog (packages/shared_ui/lib/widgets/lesson/lesson_import_dialog.dart, web branch): a YouTube link
	// (thumbnail, title, automatic captions or pasted subtitles), an article link (text fetched by web-tools `article`) or pasted
	// text. Create saves the LessonModel document to lessons/{id} (LessonRepository.saveOrUpdateLesson) and opens it.
	import { goto } from '$app/navigation';
	import { buildImportLessonDoc, firstLine, importLessonId, linkSource, toSrt, youTubeId, youTubeThumbnail } from '$lib/domain/lesson-import';
	import { parseSubtitles } from '$lib/domain/subtitles';
	import type { TranscriptLine } from '$lib/domain/transcript';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { WebToolsError, webTools } from '../web-tools/web-tools';

	let { uid, language, onclose }: { uid: string; language: string; onclose: () => void } = $props();
	const t = i18n.t;

	type Mode = 'none' | 'youtube' | 'article';
	let mode = $state<Mode>('none');
	let link = $state('');
	let title = $state('');
	let pasted = $state('');
	let subtitles = $state('');
	let article = $state<{ title: string; content: string } | null>(null);
	let videoId = $state<string | null>(null);
	let loading = $state(false);
	let saving = $state(false);
	let error = $state('');
	let warning = $state('');
	let autoTitle = '';
	let ticket = 0;

	async function videoTitle(url: string): Promise<string | null> {
		try {
			const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(8000) });
			if (!r.ok) return null;
			const data = (await r.json()) as { title?: unknown };
			return typeof data.title === 'string' && data.title.trim() ? data.title.trim() : null;
		} catch {
			return null;
		}
	}

	async function loadLink() {
		const url = link.trim();
		const kind = linkSource(url);
		if (!kind || loading) return;
		const mine = ++ticket;
		error = '';
		warning = '';
		loading = true;
		if (kind === 'youtube') {
			mode = 'youtube';
			article = null;
			videoId = youTubeId(url);
			if (title === autoTitle) title = '';
			subtitles = '';
			const [captions, name] = await Promise.all([
				videoId ? webTools<{ lines?: TranscriptLine[] }>('captions', { videoId, language }).catch(() => null) : Promise.resolve(null),
				videoTitle(url)
			]);
			if (mine !== ticket) return;
			autoTitle = name ?? t('YouTube video');
			if (!title.trim()) title = autoTitle;
			const lines = Array.isArray(captions?.lines) ? captions.lines : [];
			if (lines.length) subtitles = toSrt(lines);
			else warning = t('Automatic subtitles are unavailable. Upload a subtitle file or paste the subtitles below.');
		} else {
			mode = 'article';
			videoId = null;
			try {
				const data = await webTools<{ title?: unknown; content?: unknown }>('article', { url });
				if (mine !== ticket) return;
				const content = typeof data.content === 'string' ? data.content.trim() : '';
				if (!content) throw new WebToolsError('empty', 422);
				article = { title: typeof data.title === 'string' ? data.title : '', content };
				autoTitle = article.title;
				title = article.title;
			} catch (e) {
				if (mine !== ticket) return;
				mode = 'none';
				article = null;
				error = e instanceof WebToolsError && e.status === 429 ? e.message : t('This article could not be imported by its link. Copy the article text and paste it below.');
			}
		}
		loading = false;
	}

	function onPaste() {
		const line = firstLine(pasted);
		if (line && !title.trim()) title = line.slice(0, 120);
	}

	function onSubtitleFile(e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		if (!file) return;
		if (file.size > 2_000_000) {
			error = t('That file is too large.');
			return;
		}
		void file.text().then((text) => (subtitles = text));
	}

	async function create() {
		const name = title.trim();
		if (!name) {
			error = t('Title is required.');
			return;
		}
		let content = '';
		let transcript: TranscriptLine[] = [];
		let type: 'text' | 'video' = 'text';
		let videoUrl: string | null = null;
		let imageUrl: string | null = null;
		if (mode === 'youtube') {
			const subs = subtitles.trim();
			if (!subs) {
				error = t('Paste subtitle content to continue.');
				return;
			}
			type = 'video';
			videoUrl = link.trim();
			imageUrl = videoId ? youTubeThumbnail(videoId) : null;
			transcript = parseSubtitles(subs);
			content = transcript.length ? transcript.map((l) => l.text).join(' ') : subs;
		} else if (mode === 'article' && article) {
			content = article.content;
		} else {
			content = pasted.trim();
			if (!content) {
				error = t('Add some content to continue.');
				return;
			}
		}
		error = '';
		saving = true;
		try {
			const doc = buildImportLessonDoc({ id: importLessonId(), userId: uid, title: name, language, content, transcript, type, videoUrl, imageUrl, now: new Date() });
			await (await getBackend()).saveImportedLesson(doc);
			onclose();
			await goto(`/lesson/${encodeURIComponent(String(doc.id))}`);
		} catch {
			error = t('We could not save this lesson. Please try again.');
		} finally {
			saving = false;
		}
	}
</script>

<Modal title={t('Import a lesson')} {onclose} testid="import-dialog" blocking={saving}>
	<form class="form" onsubmit={(e) => (e.preventDefault(), void create())}>
		<label class="field">
			<span>{t('Article or YouTube link')}</span>
			<span class="row">
				<input type="url" inputmode="url" bind:value={link} placeholder="https://" onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), void loadLink())} data-testid="import-link" />
				<Button onclick={() => void loadLink()} disabled={!linkSource(link) || loading} data-testid="import-load">{t('Load link')}</Button>
			</span>
		</label>

		{#if loading}
			<p class="status" role="status" data-testid="import-loading"><span class="spin" aria-hidden="true"></span>{mode === 'youtube' ? t('Fetching subtitles...') : t('Loading...')}</p>
		{/if}

		{#if mode === 'youtube' && !loading}
			<div class="preview" data-testid="import-video">
				{#if videoId}<img src={youTubeThumbnail(videoId)} alt="" width="120" height="68" />{/if}
				<p>{subtitles.trim() ? t('Subtitles ready. You can edit them below.') : t('Paste the subtitles to continue.')}</p>
			</div>
			{#if warning}<p class="warn" role="status" data-testid="import-warning">{warning}</p>{/if}
			<label class="field">
				<span>{t('Subtitles')}</span>
				<textarea rows="6" bind:value={subtitles} placeholder={'1\n00:00:01,000 --> 00:00:03,000\n...'} data-testid="import-subtitles"></textarea>
			</label>
			<label class="file">
				<input type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" onchange={onSubtitleFile} data-testid="import-subtitle-file" />
				<span>{t('Upload a subtitle file (SRT or VTT)')}</span>
			</label>
		{:else if mode === 'article' && article && !loading}
			<div class="preview text" data-testid="import-article">
				<strong>{t('Article loaded')}</strong>
				<p>{article.content.slice(0, 220)}{article.content.length > 220 ? '...' : ''}</p>
			</div>
		{:else if !loading}
			<label class="field">
				<span>{t('Or paste the text')}</span>
				<textarea rows="7" bind:value={pasted} oninput={onPaste} data-testid="import-text"></textarea>
			</label>
		{/if}

		<label class="field">
			<span>{t('Title')}</span>
			<input type="text" bind:value={title} maxlength="200" placeholder={t('Lesson title')} data-testid="import-title" />
		</label>

		{#if error}<p class="error" role="alert" data-testid="import-error">{error}</p>{/if}

		<div class="actions">
			<Button variant="quiet" onclick={onclose}>{t('Cancel')}</Button>
			<Button type="submit" variant="primary" disabled={saving || loading} data-testid="import-create">{saving ? t('Saving...') : t('Create lesson')}</Button>
		</div>
	</form>
</Modal>

<style>
	.form {
		display: grid;
		gap: var(--space-4);
		min-inline-size: min(32rem, 100%);
	}
	.field {
		display: grid;
		gap: var(--space-1);
		font-weight: 600;
		font-size: 0.875rem;
	}
	.row {
		display: flex;
		gap: var(--space-2);
	}
	.row :global(button) {
		flex: none;
		white-space: nowrap;
	}
	input[type='url'],
	input[type='text'],
	textarea {
		inline-size: 100%;
		min-inline-size: 0;
		padding: 0.65rem 0.8rem;
		font: inherit;
		font-weight: 400;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1.5px solid var(--c-border-strong);
		border-radius: var(--radius);
	}
	textarea {
		resize: vertical;
		font-size: 0.9375rem;
	}
	input:focus-visible,
	textarea:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 1px;
	}
	.preview {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		padding: var(--space-3);
		background: var(--c-accent-soft);
		border-radius: var(--radius);
	}
	.preview img {
		flex: none;
		inline-size: 7.5rem;
		block-size: auto;
		aspect-ratio: 16 / 9;
		object-fit: cover;
		border-radius: calc(var(--radius) - 4px);
	}
	.preview p {
		margin: 0;
		font-size: 0.875rem;
	}
	.preview.text {
		display: grid;
		gap: var(--space-1);
	}
	.status,
	.warn,
	.error {
		margin: 0;
		font-size: 0.875rem;
	}
	.status {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		color: var(--c-muted);
	}
	.warn {
		color: var(--c-text);
		padding: var(--space-2) var(--space-3);
		background: color-mix(in srgb, var(--c-gold-bright, #fcd34d) 25%, transparent);
		border-radius: var(--radius);
	}
	.error {
		color: var(--c-error);
		font-weight: 600;
	}
	.file {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		font-size: 0.875rem;
		color: var(--c-muted);
	}
	.file input {
		max-inline-size: 100%;
	}
	.spin {
		inline-size: 1rem;
		block-size: 1rem;
		border: 2px solid var(--c-border-strong);
		border-block-start-color: var(--c-accent);
		border-radius: 50%;
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.spin {
			animation-duration: 2.4s;
		}
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
	}
</style>
