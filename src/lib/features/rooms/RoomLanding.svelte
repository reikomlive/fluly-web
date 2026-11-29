<script lang="ts">
	// /r/:roomId: the invitation page (web_room_landing.html). On a phone it offers the app; everywhere it can continue in the browser.
	import { goto } from '$app/navigation';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import { appLink, platformOf, roomIdFromPath } from './landing';

	let { roomId }: { roomId: string | null } = $props();
	const t = i18n.t;
	const id = $derived(roomIdFromPath(`/r/${roomId ?? ''}`));
	let platform = $state<'ios' | 'android' | 'web'>('web');
	let status = $state<'' | 'opening' | 'failed'>('');
	$effect(() => {
		platform = platformOf(navigator.userAgent);
	});

	function openApp() {
		if (!id) return;
		status = 'opening';
		const done = (opened: boolean) => {
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', onHide);
			if (!opened) status = 'failed';
		};
		const onHide = () => document.hidden && done(true);
		const timer = setTimeout(() => done(false), 2500);
		document.addEventListener('visibilitychange', onHide);
		location.href = appLink(id, platform);
	}
</script>

<main class="landing">
	<h1>{t('Join Language Room')}</h1>
	{#if !id}
		<p role="alert" data-testid="rl-invalid">{t('Invalid room link')}</p>
	{:else}
		<p class="code" data-testid="rl-code">{id}</p>
		<div class="buttons">
			{#if platform !== 'web'}
				<Button variant="primary" onclick={openApp} data-testid="rl-app">{t('Open in Fluly App')}</Button>
				<a class="dl" href={platform === 'ios' ? 'https://apps.apple.com/app/fluly-learn-a-language/id6772330879' : 'https://github.com/reikomlive/download-fluly/releases/latest/download/Fluly-arm64-v8a-release.apk'} data-testid="rl-download">{platform === 'ios' ? t('Download on App Store') : t('Download for Android')}</a>
			{/if}
			<Button variant={platform === 'web' ? 'primary' : undefined} onclick={() => goto(`/speak/room/${encodeURIComponent(id)}`)} data-testid="rl-web">{t('Continue in Browser')}</Button>
		</div>
		{#if status === 'opening'}<p role="status">{t('Opening app...')}</p>{/if}
		{#if status === 'failed'}<p role="alert" data-testid="rl-failed">{t('Could not open app. Please install Fluly first.')}</p>{/if}
	{/if}
</main>

<style>
	.landing {
		display: grid;
		gap: var(--space-3);
		justify-items: center;
		max-inline-size: 30rem;
		margin: var(--space-6) auto;
		padding: var(--space-4);
		text-align: center;
	}
	h1,
	p {
		margin: 0;
	}
	.code {
		font-size: 2rem;
		font-weight: 800;
		overflow-wrap: anywhere;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		justify-content: center;
	}
	.dl {
		align-self: center;
	}
</style>
