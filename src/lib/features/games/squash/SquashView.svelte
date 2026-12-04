<script lang="ts">
	// /games/lingua-squash: the speaking runner on a 2D canvas. Say (or type) the word shown, then run into the word to squash it.
	import { onDestroy } from 'svelte';
	import { OBSTACLE_SIZE, PLAYER_RADIUS, SquashEngine, speechLocale, squashWords, type SquashResult, type SquashWord } from '$lib/domain/squash';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import { loadVocabulary } from '../../vocab/vocabulary-service';
	import { browserPrefs } from '$lib/storage/prefs';
	import { Listener, speechSupported } from './speech';
	import { SquashSound } from './sound';

	const t = i18n.t;
	let words = $state<SquashWord[] | null>(null);
	let phase = $state<'ready' | 'run' | 'over'>('ready');
	let result = $state.raw<SquashResult | null>(null);
	let score = $state(0);
	let lives = $state(3);
	let target = $state('');
	let squashing = $state(false);
	let toast = $state('');
	let typed = $state('');
	let micProblem = $state(false);
	let canvas = $state<HTMLCanvasElement>();
	let engine: SquashEngine | null = null;
	let listener: Listener | null = null;
	let raf = 0;
	let last = 0;
	let drag: number | null = null;
	const listening = speechSupported();
	const sound = new SquashSound(browserPrefs());
	let muted = $state(sound.muted);
	function toggleSound() {
		sound.setMuted(!muted);
		muted = sound.muted;
	}

	const language = $derived(session.profile?.currentLanguage ?? '');
	$effect(() => {
		if (session.status !== 'signed-in' || words !== null || !session.user) return;
		const uid = session.user.uid;
		const lang = language;
		const level = session.profile?.languageLevels?.[lang] ?? 'B1';
		const native = session.profile?.nativeLanguage ?? 'en';
		void getBackend()
			.then(async (b) => {
				const mine = squashWords(await loadVocabulary(b, uid).catch(() => []), lang);
				if (mine.length > 0) return mine;
				// An empty vocabulary: words of lessons at my level, translated, then the built-in list.
				const { squashFallbackWords, realSources } = await import('../fallback-words');
				return squashFallbackWords(realSources(b), uid, lang, native, level).catch(() => []);
			})
			.catch(() => [])
			.then((list) => (words = list));
	});

	function shuffled<T>(a: T[]): T[] {
		return [...a].sort(() => Math.random() - 0.5);
	}
	function start() {
		if (!words || words.length === 0) return;
		const w = canvas?.width ?? 800;
		const h = canvas?.height ?? 500;
		engine = new SquashEngine(shuffled(words), w, h);
		phase = 'run';
		sound.prepare();
		result = null;
		typed = '';
		micProblem = false;
		if (listening) {
			listener = new Listener(speechLocale(words[0].languageCode), (text, fin) => engine?.hear(text, fin), (k) => (micProblem = k === 'denied'));
			listener.start();
		}
		last = performance.now();
		raf = requestAnimationFrame(frame);
		if (import.meta.env.MODE === 'e2e') (window as unknown as { __flulySquash?: unknown }).__flulySquash = { step: (dt: number, n = 1) => { for (let i = 0; i < n; i++) tick(dt); }, engine: () => engine };
	}
	function frame(now: number) {
		tick(Math.min(0.05, (now - last) / 1000));
		last = now;
		if (phase === 'run') raf = requestAnimationFrame(frame);
	}
	function tick(dt: number) {
		const e = engine;
		if (!e || phase !== 'run') return;
		e.update(dt);
		for (const ev of e.events.splice(0)) {
			if (ev.kind === 'ready') toast = t('READY!');
			else if (ev.kind === 'squash') (toast = t('SQUASHED!'), sound.squash(e.over));
			else if (ev.kind === 'wrong') toast = t('TRY AGAIN');
			else if (ev.kind === 'stumble') toast = t('Ouch!');
		}
		score = e.score;
		lives = e.lives;
		target = e.target?.text ?? '';
		squashing = e.squashing;
		if (e.target && listener) listener.setLocale(speechLocale(e.target.languageCode));
		draw(e);
		if (e.over) {
			cancelAnimationFrame(raf);
			listener?.stop();
			result = e.result();
			phase = 'over';
		}
	}
	function draw(e: SquashEngine) {
		const c = canvas?.getContext('2d');
		if (!c || !canvas) return;
		c.fillStyle = '#1a1a2e';
		c.fillRect(0, 0, canvas.width, canvas.height);
		for (const o of e.obstacles) {
			const half = OBSTACLE_SIZE / 2;
			c.fillStyle = '#7e57c2';
			c.beginPath();
			c.moveTo(o.x, o.y - half);
			c.lineTo(o.x + half, o.y);
			c.lineTo(o.x, o.y + half);
			c.lineTo(o.x - half, o.y);
			c.closePath();
			c.fill();
			c.fillStyle = '#fff';
			c.font = 'bold 22px system-ui, sans-serif';
			c.textAlign = 'center';
			c.fillText(o.word.text, o.x, o.y - half - 8);
		}
		c.fillStyle = e.squashing ? '#ffab40' : '#448aff';
		c.beginPath();
		c.arc(120, e.playerY, PLAYER_RADIUS, 0, Math.PI * 2);
		c.fill();
	}
	function submitTyped(ev: SubmitEvent) {
		ev.preventDefault();
		const v = typed.trim();
		typed = '';
		if (v) engine?.hear(v, true);
	}
	function key(ev: KeyboardEvent) {
		if (phase !== 'run' || !engine) return;
		if (ev.key === 'ArrowUp') (engine.movePlayer(-40), ev.preventDefault());
		if (ev.key === 'ArrowDown') (engine.movePlayer(40), ev.preventDefault());
	}
	onDestroy(() => {
		cancelAnimationFrame(raf);
		listener?.stop();
	});
</script>

<svelte:window onkeydown={key} />
<section class="sq" aria-labelledby="sq-h">
	<header class="head"><h1 id="sq-h">{t('Lingua Squash')}</h1><span class="row"><button type="button" class="snd" aria-pressed={!muted} onclick={toggleSound} data-testid="sq-sound">{muted ? t('Sound off') : t('Sound on')}</button><a href="/game-hub">{t('Game Hub')}</a></span></header>
	{#if session.status === 'guest'}
		<p data-testid="sq-guest">{t('Sign in to play.')}</p>
	{:else if words === null}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else if words.length === 0}
		<p data-testid="sq-nowords">{t('Add some words to your vocabulary first.')}</p>
	{:else}
		<p class="muted">{t('Say the word shown, then run into it to squash it.')}</p>
		<div class="hud" aria-live="polite">
			<span data-testid="sq-score">{t('Score')}: {score}</span>
			<span data-testid="sq-lives">{t('Lives')}: {lives}</span>
			{#if target}<b data-testid="sq-target">{t('Say')}: {target.toUpperCase()}</b>{/if}
			{#if squashing}<span data-testid="sq-power">{t('READY!')}</span>{/if}
			{#if toast}<span class="toast" data-testid="sq-toast">{toast}</span>{/if}
		</div>
		<canvas bind:this={canvas} width="800" height="500" aria-label={t('Game area')} onpointerdown={(e) => (drag = e.clientY)} onpointermove={(e) => { if (drag !== null && engine) { engine.movePlayer(e.clientY - drag); drag = e.clientY; } }} onpointerup={() => (drag = null)} onpointercancel={() => (drag = null)} data-testid="sq-canvas"></canvas>
		{#if phase === 'ready'}
			<Button variant="primary" onclick={start} data-testid="sq-start">{t('Start')}</Button>
		{:else if phase === 'run'}
			{#if micProblem}<p role="alert" data-testid="sq-mic">{t('Microphone permission required')}</p>{/if}
			{#if !listening}<p class="muted">{t('Speech recognition is not available in this browser. Type the word instead.')}</p>{/if}
			<form onsubmit={submitTyped} class="row">
				<input bind:value={typed} placeholder={t('Type the word')} aria-label={t('Type the word')} autocomplete="off" data-testid="sq-type" />
				<Button type="submit">{t('Send')}</Button>
			</form>
			<p class="muted">{t('Up and down arrow keys, or drag, move you.')}</p>
		{:else if result}
			<div class="result" data-testid="sq-result">
				<h2>{t('Run finished')}</h2>
				<p data-testid="sq-final-score">{t('Score')}: {result.score} · +{result.xpAwarded} XP</p>
				<ul>
					<li>{t('Words seen')}: {result.wordsSeen}</li>
					<li>{t('Words squashed')}: {result.wordsSquashed}</li>
					<li>{t('Correct pronunciations')}: {result.correctPronunciations}</li>
					<li>{t('Speech attempts')}: {result.speechAttempts}</li>
					<li>{t('Stumbles')}: {result.stumbles}</li>
				</ul>
				<ul class="words">{#each result.words as w (w.word.id)}<li>{w.word.text} · {w.word.translation}{w.squashed ? ' ✓' : ''}</li>{/each}</ul>
				<div class="row"><Button variant="primary" onclick={start} data-testid="sq-again">{t('Play again')}</Button><a href="/game-hub">{t('Game Hub')}</a></div>
			</div>
		{/if}
	{/if}
</section>

<style>
	.sq {
		display: grid;
		gap: var(--space-3);
		max-inline-size: 52rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2,
	p {
		margin: 0;
	}
	.head,
	.hud,
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		align-items: center;
	}
	.head {
		justify-content: space-between;
	}
	canvas {
		inline-size: 100%;
		block-size: auto;
		aspect-ratio: 8 / 5;
		touch-action: none;
		border-radius: var(--radius);
	}
	.muted {
		color: var(--c-muted);
	}
	.snd {
		padding: var(--space-1) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.toast {
		font-weight: 800;
	}
	input {
		flex: 1 1 10rem;
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.result {
		display: grid;
		gap: var(--space-2);
	}
	.words {
		columns: 2;
		padding-inline-start: 1.2rem;
	}
</style>
