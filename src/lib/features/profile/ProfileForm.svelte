<script lang="ts">
	// Edit profile (EditProfileScreen) and Complete your profile (ProfileCompletionScreen) share this form.
	// Saves exactly the AuthUpdateUser map (see domain/profile.ts) and mirrors a new name onto Firebase Auth.
	import { goto } from '$app/navigation';
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { languageFlag } from '$lib/domain/flags';
	import { COUNTRIES, countryByCode, flagOf } from '$lib/domain/countries';
	import { coarseCenter, snapPoint, type LatLng } from '$lib/domain/nearby';
	import { buildProfileUpdate, hasValidDisplayName, type ProfileEdit } from '$lib/domain/profile';
	import { DEFAULT_LEVEL_VALUE, levelValue, PROFILE_LEVELS } from '$lib/domain/profile-levels';
	import LanguagePicker from './LanguagePicker.svelte';
	import PhotoPicker from './PhotoPicker.svelte';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';

	let { mode }: { mode: 'edit' | 'complete' } = $props();
	const t = i18n.t;
	const p = $derived(session.profile);
	const doc = $derived((p?.doc ?? {}) as Record<string, unknown>);
	let seeded = false;

	let name = $state('');
	let bio = $state('');
	let goal = $state('');
	let city = $state('');
	let country = $state('');
	let countryCode = $state('');
	/** The person's approximate position (already on the 0.2 degree grid); the exact reading from the browser is never kept. */
	let loc = $state<LatLng | null>(null);
	let locDirty = $state(false);
	let locFromBrowser = $state(false);
	let locating = $state(false);
	let locError = $state('');
	let nativeLanguage = $state('en');
	let targets = $state<string[]>([]);
	let levels = $state<Record<string, string>>({});
	let topics = $state<string[]>([]);
	let topicInput = $state('');
	let saving = $state(false);
	let error = $state('');

	$effect(() => {
		if (seeded || !p) return;
		seeded = true;
		name = p.displayName || session.user?.displayName || '';
		bio = typeof doc.bio === 'string' ? doc.bio : '';
		goal = p.learningGoal ?? '';
		city = typeof doc.city === 'string' ? doc.city : '';
		country = typeof doc.country === 'string' ? doc.country : '';
		countryCode = typeof doc.countryCode === 'string' ? doc.countryCode.toUpperCase() : '';
		loc = coarseCenter(doc);
		nativeLanguage = p.nativeLanguage || 'en';
		targets = [...p.targetLanguages];
		levels = { ...p.languageLevels };
		topics = [...p.topics];
	});

	function addTopic() {
		const v = topicInput.trim();
		if (v && !topics.includes(v)) topics = [...topics, v];
		topicInput = '';
	}
	function pickCountry(code: string) {
		countryCode = code;
		const c = countryByCode(code);
		country = c?.name ?? '';
		// LocationService.capitalGeoPoint: a person who picks a country instead of GPS is placed at its capital (snapped like any position)
		if (c?.capital && !locFromBrowser) {
			loc = snapPoint({ lat: c.capital[0], lng: c.capital[1] });
			locDirty = true;
		}
	}
	/** The browser's position, rounded to the grid in the callback: the exact reading is never assigned to anything. */
	function useApproximateLocation() {
		locError = '';
		if (!('geolocation' in navigator)) {
			locError = t('Location is not available. Allow location access in your browser, or choose a country.');
			return;
		}
		locating = true;
		navigator.geolocation.getCurrentPosition(
			(pos) => {
				loc = snapPoint({ lat: pos.coords.latitude, lng: pos.coords.longitude });
				locDirty = true;
				locFromBrowser = true;
				locating = false;
			},
			() => {
				locError = t('Location is not available. Allow location access in your browser, or choose a country.');
				locating = false;
			},
			{ enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 }
		);
	}
	function removeLocation() {
		loc = null;
		locDirty = true;
		locFromBrowser = false;
	}
	// EditProfileScreen._showAddTargetLanguageSheet: a new target language starts at "A1 - Newcomer"; the native language cannot be added.
	function addTarget(code: string) {
		if (targets.includes(code) || code === nativeLanguage) return;
		targets = [...targets, code];
		levels = { ...levels, [code]: DEFAULT_LEVEL_VALUE };
	}
	const removeTarget = (code: string) => {
		targets = targets.filter((c) => c !== code);
		const { [code]: _gone, ...rest } = levels;
		levels = rest;
	};
	const nameOf = (c: string) => AVAILABLE_LANGUAGES.find(([k]) => k === c)?.[1] ?? c;

	async function save(optional: boolean) {
		if (saving || !session.user) return;
		error = '';
		const n = name.trim();
		if (mode === 'complete' && !hasValidDisplayName(n)) {
			error = t('Please enter a name.');
			return;
		}
		if (mode === 'edit' && n === '') {
			error = t('Please enter a name.');
			return;
		}
		saving = true;
		const pending = topicInput.trim();
		const allTopics = pending && !topics.includes(pending) ? [...topics, pending] : topics;
		let edit: ProfileEdit;
		if (mode === 'complete') {
			edit = optional ? { displayName: n, bio: bio.trim(), learningGoal: goal.trim(), topics: allTopics } : { displayName: n };
		} else {
			edit = {
				displayName: n, bio: bio.trim(), city: city.trim() || null, country: country.trim() || null, countryCode: countryCode || null, ...(locDirty ? { location: loc } : {}), nativeLanguage, targetLanguages: targets,
				languageLevels: levels, topics: allTopics, learningGoal: goal.trim()
			};
		}
		try {
			const backend = await getBackend();
			await backend.updateProfile(session.user.uid, buildProfileUpdate($state.snapshot(edit)));
			if (n !== (p?.displayName ?? '')) await backend.setAuthDisplayName(n).catch(() => undefined);
			await session.refreshProfile();
			await goto(mode === 'complete' ? '/home' : '/profile');
		} catch {
			error = t('We could not save your profile. Please try again.');
			saving = false;
		}
	}
</script>

{#if session.status === 'guest'}
	<p class="box" data-testid="form-guest">{t('Sign in to edit your profile.')} <a href="/login">{t('Sign in')}</a></p>
{:else if !p}
	<p class="box" role="status">{t('Loading...')}</p>
{:else}
	<form class="box" onsubmit={(e) => (e.preventDefault(), save(true))} aria-labelledby="pf-h">
		<h1 id="pf-h">{mode === 'edit' ? t('Edit profile') : t('Complete Your Profile')}</h1>
		{#if mode === 'edit'}<PhotoPicker />{/if}
		<label>{t('Display Name')}<input bind:value={name} required maxlength="80" autocomplete="name" data-testid="pf-name" /></label>
		<label>{t('Bio')}<textarea bind:value={bio} rows="3" maxlength="500" data-testid="pf-bio"></textarea></label>
		<label>{t('Learning goal')}<input bind:value={goal} maxlength="200" data-testid="pf-goal" /></label>
		{#if mode === 'edit'}
			<div class="fld">
				<span>{t('Native language')}</span>
				<LanguagePicker title={t('Native language')} label={t('Native language')} current={nativeLanguage} onselect={(c) => (nativeLanguage = c)} testid="pf-native" />
			</div>
			<fieldset>
				<legend>{t('Languages you are learning')}</legend>
				<ul class="chips" data-testid="pf-targets">
					{#each targets as code (code)}
						<li>{languageFlag(code)} {t(nameOf(code))} <button type="button" onclick={() => removeTarget(code)} aria-label={`${t('Remove')} ${t(nameOf(code))}`} data-testid={`pf-target-rm-${code}`}>×</button></li>
					{/each}
				</ul>
				<LanguagePicker title={t('Add language')} buttonLabel={`+ ${t('Add language')}`} exclude={[nativeLanguage, ...targets]} onselect={addTarget} testid="pf-add" />
			</fieldset>
			{#each targets as code (code)}
				<label>{t('{language} level', { language: t(nameOf(code)) })}
					<select value={levelValue(levels[code])} onchange={(e) => (levels = { ...levels, [code]: e.currentTarget.value })} data-testid={`pf-level-${code}`}>{#each PROFILE_LEVELS as lv (lv.code)}<option value={lv.value}>{lv.code} - {t(lv.label)}</option>{/each}</select>
				</label>
			{/each}
			<label>{t('City')}<input bind:value={city} maxlength="80" data-testid="pf-city" /></label>
			<fieldset class="loc">
				<legend>{t('Location')}</legend>
				<label>{t('Country')}
					<select value={countryCode} onchange={(e) => pickCountry(e.currentTarget.value)} data-testid="pf-country">
						<option value="">{t('Select a country')}</option>
						{#each COUNTRIES as c (c.code)}<option value={c.code}>{flagOf(c.code)} {c.name}</option>{/each}
					</select>
				</label>
				<div class="actions">
					<Button onclick={useApproximateLocation} disabled={locating} data-testid="pf-locate">{t('Use my approximate location')}</Button>
					{#if loc}<Button variant="quiet" onclick={removeLocation} data-testid="pf-unlocate">{t('Remove location')}</Button>{/if}
				</div>
				{#if loc}<p role="status" data-testid="pf-loc-saved">{t('Approximate location saved.')}</p>{/if}
				{#if locError}<p role="alert" class="err" data-testid="pf-loc-error">{locError}</p>{/if}
				<p class="hint">{t('Your exact position is never stored or shown. It is rounded to an area about 20 km wide.')}</p>
			</fieldset>
		{/if}
		<div>
			<label>{t('Topics')}<input bind:value={topicInput} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), addTopic())} data-testid="pf-topic" /></label>
			<ul class="chips" data-testid="pf-topics">{#each topics as topic (topic)}<li>{topic} <button type="button" onclick={() => (topics = topics.filter((x) => x !== topic))} aria-label={`${t('Remove')} ${topic}`}>×</button></li>{/each}</ul>
		</div>
		{#if error}<p role="alert" class="err">{error}</p>{/if}
		<div class="actions">
			{#if mode === 'complete'}<Button variant="quiet" onclick={() => save(false)} disabled={saving} data-testid="pf-skip">{t('Skip')}</Button>{:else}<a href="/profile">{t('Cancel')}</a>{/if}
			<Button type="submit" variant="primary" disabled={saving} data-testid="pf-save">{t('Save')}</Button>
		</div>
	</form>
{/if}

<style>
	.hint {
		margin: 0;
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	.box {
		display: grid;
		gap: var(--space-3);
		max-inline-size: 36rem;
		margin: var(--space-6) auto;
		padding-inline: var(--space-4);
	}
	h1 {
		margin: 0;
	}
	label {
		display: grid;
		gap: var(--space-1);
	}
	.fld {
		display: grid;
		gap: var(--space-1);
	}
	input:not([type='checkbox']),
	select,
	textarea {
		min-block-size: 2.75rem;
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	fieldset {
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		list-style: none;
		margin: var(--space-2) 0 0;
		padding: 0;
	}
	.chips li {
		padding: 2px var(--space-3);
		border: 1px solid var(--c-border);
		border-radius: 999px;
	}
	.chips button {
		min-inline-size: 1.5rem;
		min-block-size: 1.5rem;
		font: inherit;
		color: inherit;
		background: none;
		border: 0;
		cursor: pointer;
	}
	.actions {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
		align-items: center;
	}
	.err {
		color: var(--c-error);
	}
</style>
