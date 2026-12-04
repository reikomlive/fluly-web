<script lang="ts">
	// Choose a profile picture and save it (see photo-upload.ts). `avatar`: the big picture with a camera button, as in Edit profile.
	// `button`: a preview and a "Choose a photo" button, as in the profile suggestion sheet. Errors are shown here and never leave the component.
	import { changeProfilePhoto, PhotoError, uploadProfileImage } from './photo-upload';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Avatar from '$lib/ui/Avatar.svelte';
	import Button from '$lib/ui/Button.svelte';

	// `standalone`: only upload the picture and hand its URL to `onsaved`, without changing the account's own photo (the tutor profile's picture);
	// `shown` is the picture to preview then.
	let { variant = 'avatar', onsaved, busy = $bindable(false), standalone = false, shown = null, onfail }: { variant?: 'avatar' | 'button'; onsaved?: (url: string) => void; busy?: boolean; standalone?: boolean; shown?: string | null; onfail?: (e: unknown) => void } = $props();
	const t = i18n.t;
	let input: HTMLInputElement;
	let message = $state('');
	let error = $state('');
	const photo = $derived.by(() => {
		if (standalone) return shown;
		const d = (session.profile?.doc ?? {}) as Record<string, unknown>;
		return typeof d.photoUrl === 'string' && d.photoUrl ? d.photoUrl : (session.user?.photoUrl ?? null);
	});
	const name = $derived(session.profile?.displayName || session.user?.displayName || '');

	function describe(e: unknown): string {
		const k = e instanceof PhotoError ? e.kind : 'unavailable';
		if (k === 'type') return t('Choose a JPG, PNG, WebP or GIF picture.');
		if (k === 'small') return t('File too small ({size} bytes). Try a different photo.', { size: (e as PhotoError).size });
		if (k === 'large') return t('File too large ({size} MB). Limit is 10 MB.', { size: ((e as PhotoError).size / 1024 / 1024).toFixed(1) });
		if (k === 'signed-out') return t('Sign in to upload a photo.');
		return t('Could not upload your photo. Please try again in a moment.');
	}

	async function picked() {
		const file = input.files?.[0];
		input.value = '';
		const uid = session.user?.uid;
		if (!file || !uid || busy) return;
		busy = true;
		error = '';
		message = t('Uploading photo...');
		try {
			const url = standalone ? await uploadProfileImage(file) : await changeProfilePhoto(file, uid);
			// the person may have switched account while the picture travelled
			if (!standalone && session.user?.uid === uid) session.mergeProfileDoc({ photoUrl: url });
			message = t('Photo updated.');
			onsaved?.(url);
		} catch (e) {
			message = '';
			error = describe(e);
			onfail?.(e);
		} finally {
			busy = false;
		}
	}
</script>

<div class="pick {variant}">
	<input bind:this={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif" class="file" tabindex="-1" aria-hidden="true" onchange={picked} data-testid="photo-input" />
	{#if variant === 'avatar'}
		<div class="av">
			<Avatar {name} src={photo} size={100} />
			<button type="button" class="cam" aria-label={t('Change photo')} onclick={() => input.click()} disabled={busy} data-testid="photo-change">
				<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" /></svg>
			</button>
		</div>
	{:else}
		<Avatar {name} src={photo} size={72} />
		<Button variant="primary" onclick={() => input.click()} disabled={busy} data-testid="photo-change">{busy ? t('Uploading photo...') : t('Choose a photo')}</Button>
	{/if}
	<p class="status" role="status" data-testid="photo-status">{message}</p>
	{#if error}<p class="err" role="alert" data-testid="photo-error">{error}</p>{/if}
</div>

<style>
	.pick {
		display: grid;
		justify-items: center;
		gap: var(--space-2);
	}
	.file {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		opacity: 0;
		pointer-events: none;
	}
	.av {
		position: relative;
		line-height: 0;
	}
	.cam {
		position: absolute;
		inset-block-end: 0;
		inset-inline-end: 0;
		display: grid;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: var(--c-accent-text);
		background: var(--c-accent);
		border: 2px solid var(--c-surface);
		border-radius: 50%;
		cursor: pointer;
	}
	.cam svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linejoin: round;
	}
	.cam:disabled {
		opacity: 0.6;
		cursor: progress;
	}
	.status,
	.err {
		margin: 0;
		text-align: center;
		font-size: 0.875rem;
	}
	.status:empty {
		display: none;
	}
	.status {
		color: var(--c-muted);
	}
	.err {
		color: var(--c-error);
	}
</style>
