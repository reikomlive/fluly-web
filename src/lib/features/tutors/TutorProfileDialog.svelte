<script lang="ts">
	// CreateTutorProfileScreen ("Become a Tutor"): a live card preview, display name, profile picture (upload or an image link; required unless the
	// upload failed and the person skips it), country of birth, bio (20 characters or more), the language to teach with a native-speaker box, the
	// level, specialties, the weekly hours (up to 3 time slots a day) and the hourly rate in USD. Saved as tutors/{uid}; an existing profile is
	// edited in place and keeps its rating.
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { MAX_SLOTS_PER_DAY, formFromTutor, emptyWeek, newTutor, parseTime, slotOk, timeValue, tutorDoc, validateTutorForm, TUTOR_LEVELS, TUTOR_SPECIALTIES, type DaySchedule, type Tutor, type TutorForm, type TutorFormError } from '$lib/domain/tutors';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { toast } from '$lib/ui/toast';
	import PhotoPicker from '../profile/PhotoPicker.svelte';
	import LanguagePicker from '../profile/LanguagePicker.svelte';
	import TutorCard from './TutorCard.svelte';

	let { existing = null, onclose, onsaved }: { existing?: Tutor | null; onclose: () => void; onsaved: (t: Tutor) => void } = $props();
	const t = i18n.t;
	const uid = session.user?.uid ?? '';
	const codeOf = (name: string) => AVAILABLE_LANGUAGES.find(([, n]) => n === name)?.[0] ?? 'en';
	const nameOf = (code: string) => AVAILABLE_LANGUAGES.find(([c]) => c === code)?.[1] ?? 'English';
	const start = existing
		? formFromTutor(existing)
		: ({
				name: session.profile?.displayName || '',
				imageUrl: session.user?.photoUrl ?? '',
				country: '',
				bio: '',
				language: nameOf(AVAILABLE_LANGUAGES.some(([c]) => c === session.profile?.currentLanguage) ? (session.profile?.currentLanguage as string) : 'en'),
				isNative: false,
				level: 'Native',
				specialties: [],
				availability: emptyWeek(),
				price: '15.00',
				skipPhoto: false
			} satisfies TutorForm);
	let form = $state<TutorForm>(start);
	let langCode = $state(codeOf(start.language));
	let modal = $state<{ close(): void }>();
	let busy = $state(false);
	let uploading = $state(false);
	let uploadFailed = $state(false);
	let tried = $state(false);
	let failed = $state(false);
	const errors = $derived(validateTutorForm(form));
	const shown = (k: TutorFormError) => tried && errors[k];

	const preview = $derived.by((): Tutor => {
		const price = Number(form.price);
		return {
			id: uid,
			userId: uid,
			name: form.name.trim() || t('Your Name'),
			imageUrl: form.skipPhoto ? '' : form.imageUrl.trim(),
			description: form.bio.trim() || t('Your biography will appear here...'),
			countryOfBirth: form.country,
			timezone: null,
			isNative: form.isNative,
			language: form.language,
			level: form.level,
			specialties: form.specialties,
			otherLanguages: [],
			rating: existing?.rating ?? 5,
			reviews: existing?.reviews ?? 0,
			totalHoursTaught: 0,
			totalStudents: 0,
			pricePerHour: Number.isFinite(price) ? price : 0,
			currency: 'USD',
			isVerified: false,
			isSuperTutor: false,
			isOnline: true,
			profileCompletion: 1,
			availability: form.availability,
			createdAt: Date.now()
		};
	});

	function setDay(i: number, d: DaySchedule) {
		form.availability = form.availability.map((x, j) => (j === i ? d : x));
	}
	function toggleDay(i: number, open: boolean) {
		const d = form.availability[i];
		setDay(i, { ...d, isDayOff: !open, slots: open && d.slots.length === 0 ? [{ startHour: 9, startMinute: 0, endHour: 17, endMinute: 0 }] : d.slots });
	}
	function addSlot(i: number) {
		const d = form.availability[i];
		if (d.slots.length >= MAX_SLOTS_PER_DAY) return;
		const last = d.slots.at(-1);
		const h = last ? Math.min(22, last.endHour) : 9;
		setDay(i, { ...d, slots: [...d.slots, { startHour: h, startMinute: 0, endHour: h + 1, endMinute: 0 }] });
	}
	function editSlot(i: number, k: number, which: 'start' | 'end', value: string) {
		const p = parseTime(value);
		if (!p) return;
		const d = form.availability[i];
		setDay(i, { ...d, slots: d.slots.map((s, j) => (j !== k ? s : which === 'start' ? { ...s, startHour: p.h, startMinute: p.m } : { ...s, endHour: p.h, endMinute: p.m })) });
	}
	function removeSlot(i: number, k: number) {
		const d = form.availability[i];
		setDay(i, { ...d, slots: d.slots.filter((_, j) => j !== k) });
	}
	function toggleSpecialty(s: string, on: boolean) {
		form.specialties = on ? [...form.specialties, s] : form.specialties.filter((x) => x !== s);
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy || uploading) return;
		tried = true;
		failed = false;
		if (Object.keys(errors).length > 0) {
			queueMicrotask(() => document.querySelector<HTMLElement>('[data-testid="tp-form"] [aria-invalid="true"]')?.focus());
			return;
		}
		busy = true;
		const tutor = newTutor({ uid, form, existing });
		try {
			await (await getBackend()).saveTutor(uid, tutorDoc(tutor));
			toast(t('Tutor profile created!'));
			onsaved(tutor);
			modal?.close();
		} catch {
			failed = true;
		}
		busy = false;
	}
</script>

<Modal bind:this={modal} title={t('Become a Tutor')} {onclose} wide dismissible testid="tp-dialog">
	<form onsubmit={submit} novalidate data-testid="tp-form">
		<section aria-labelledby="tp-prev">
			<h3 id="tp-prev">{t('Card Preview')}</h3>
			<p class="hint">{t('This is how students will see you in the feed.')}</p>
			<div data-testid="tp-preview"><TutorCard tutor={preview} preview /></div>
		</section>

		<h3>{t('Basic Information')}</h3>
		<label>{t('Display Name')}<input bind:value={form.name} maxlength="60" placeholder={t('Full Name')} aria-invalid={shown('name') ? 'true' : undefined} aria-describedby={shown('name') ? 'tp-e-name' : undefined} data-testid="tp-name" /></label>
		{#if shown('name')}<p class="err" id="tp-e-name">{t('Required')}</p>{/if}

		<div class="field">
			<span class="lbl">{t('Profile Picture')}</span>
			<PhotoPicker variant="button" standalone shown={/^https?:\/\//i.test(form.imageUrl.trim()) ? form.imageUrl.trim() : null} bind:busy={uploading} onsaved={(url) => ((form.imageUrl = url), (uploadFailed = false), (form.skipPhoto = false))} onfail={() => (uploadFailed = true)} />
			<label class="plain">{t('Paste an image link or upload a photo')}<input bind:value={form.imageUrl} type="url" inputmode="url" oninput={() => (form.skipPhoto = false)} aria-invalid={shown('photo') || shown('photo-scheme') ? 'true' : undefined} aria-describedby="tp-photo-h" data-testid="tp-photo-url" /></label>
			<p class="hint" id="tp-photo-h">{t('Required for all tutor profiles.')}</p>
			{#if shown('photo')}<p class="err">{t('A valid profile photo is required')}</p>{/if}
			{#if shown('photo-scheme')}<p class="err">{t('Use an http or https image link')}</p>{/if}
			{#if uploadFailed && form.imageUrl.trim() === ''}
				<Button variant="quiet" onclick={() => (form.skipPhoto = true)} data-testid="tp-skip-photo">{t('Skip photo because upload failed')}</Button>
				{#if form.skipPhoto}<p class="err" data-testid="tp-skipped">{t('You can continue without a photo because the upload failed.')}</p>{/if}
			{/if}
		</div>

		<label>{t('Country of Birth')}<input bind:value={form.country} maxlength="60" placeholder={t('e.g. United Kingdom')} aria-invalid={shown('country') ? 'true' : undefined} data-testid="tp-country" /></label>
		{#if shown('country')}<p class="err">{t('Required')}</p>{/if}

		<label>{t('Experience & Bio')}<textarea bind:value={form.bio} rows="4" maxlength="1000" placeholder={t('Teaching style...')} aria-invalid={shown('bio') ? 'true' : undefined} data-testid="tp-bio"></textarea></label>
		{#if shown('bio')}<p class="err">{t('Too short')}</p>{/if}

		<h3>{t('Teaching Details')}</h3>
		<div class="field">
			<span class="lbl" id="tp-lang-l">{t('Language to Teach')}</span>
			<LanguagePicker title={t('Language to Teach')} label={t('Language to Teach')} current={langCode} onselect={(c) => ((langCode = c), (form.language = nameOf(c)))} testid="tp-lang" />
		</div>
		<label class="check"><input type="checkbox" bind:checked={form.isNative} data-testid="tp-native" />{t('I am a native speaker')}</label>
		<label>{t('Your Proficiency Level')}<select bind:value={form.level} data-testid="tp-level">{#each TUTOR_LEVELS as l (l)}<option value={l}>{t(l)}</option>{/each}</select></label>
		<fieldset>
			<legend>{t('Specialties')}</legend>
			<div class="chips">{#each TUTOR_SPECIALTIES as s (s)}<label class="chip"><input type="checkbox" checked={form.specialties.includes(s)} onchange={(e) => toggleSpecialty(s, e.currentTarget.checked)} data-testid="tp-spec" />{t(s)}</label>{/each}</div>
		</fieldset>

		<h3>{t('Availability & Rates')}</h3>
		<p class="hint">{t('Set your hours for each day.')}</p>
		<ul class="week" data-testid="tp-week">
			{#each form.availability as d, i (d.dayId)}
				<li>
					<label class="check day"><input type="checkbox" role="switch" checked={!d.isDayOff} onchange={(e) => toggleDay(i, e.currentTarget.checked)} data-testid="tp-day" /><b>{t(d.dayName)}</b>{#if d.isDayOff}<span class="hint">{t('Day Off')}</span>{/if}</label>
					{#if !d.isDayOff}
						<ul class="slots">
							{#each d.slots as s, k (k)}
								<li>
									<label>{t('Start')}<input type="time" value={timeValue(s.startHour, s.startMinute)} onchange={(e) => editSlot(i, k, 'start', e.currentTarget.value)} aria-label={`${t(d.dayName)}: ${t('Start')} ${k + 1}`} data-testid="tp-start" /></label>
									<label>{t('End')}<input type="time" value={timeValue(s.endHour, s.endMinute)} onchange={(e) => editSlot(i, k, 'end', e.currentTarget.value)} aria-label={`${t(d.dayName)}: ${t('End')} ${k + 1}`} aria-invalid={!slotOk(s) ? 'true' : undefined} data-testid="tp-end" /></label>
									<Button variant="quiet" onclick={() => removeSlot(i, k)} aria-label={`${t('Remove')} ${t(d.dayName)} ${k + 1}`}>{t('Remove')}</Button>
									{#if !slotOk(s)}<p class="err">{t('End time must be after start time')}</p>{/if}
								</li>
							{/each}
						</ul>
						<Button variant="quiet" onclick={() => addSlot(i)} disabled={d.slots.length >= MAX_SLOTS_PER_DAY} data-testid="tp-add-slot">{t('Add Time Slot')}</Button>
						{#if d.slots.length >= MAX_SLOTS_PER_DAY}<span class="hint">{t('Maximum 3 slots allowed per day.')}</span>{/if}
					{/if}
				</li>
			{/each}
		</ul>
		{#if shown('availability')}<p class="err" role="alert" data-testid="tp-e-avail">{t('Please add at least one available time slot.')}</p>{/if}

		<label>{t('Hourly Rate (USD)')}<input bind:value={form.price} inputmode="decimal" placeholder="20.00" aria-invalid={shown('price') ? 'true' : undefined} data-testid="tp-price" /></label>
		{#if shown('price')}<p class="err">{t('Enter a valid hourly rate')}</p>{/if}

		{#if failed}<p class="err" role="alert" data-testid="tp-failed">{t('Could not save the tutor profile. Please try again.')}</p>{/if}
		<div class="row"><Button variant="quiet" onclick={() => modal?.close()}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={busy || uploading} data-testid="tp-submit">{t('Create Professional Profile')}</Button></div>
	</form>
</Modal>

<style>
	form {
		display: grid;
		gap: var(--space-3);
	}
	h3,
	p {
		margin: 0;
	}
	h3 {
		font-size: 1rem;
		color: var(--c-accent);
	}
	.hint {
		font-size: 0.8125rem;
		color: var(--c-muted);
	}
	.err {
		font-size: 0.875rem;
		color: var(--c-error);
	}
	label {
		display: grid;
		gap: var(--space-1);
		font-weight: 700;
	}
	label.plain {
		font-weight: 400;
	}
	label.check {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		min-block-size: 2.75rem;
	}
	.field {
		display: grid;
		gap: var(--space-2);
	}
	.lbl {
		font-weight: 700;
	}
	input:not([type='checkbox']),
	select,
	textarea {
		padding: var(--space-2) var(--space-3);
		font: inherit;
		font-weight: 400;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	[aria-invalid='true'] {
		border-color: var(--c-error);
	}
	fieldset {
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0;
		margin-block-end: var(--space-2);
		font-weight: 700;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.chip {
		display: inline-flex;
		flex-direction: row;
		gap: var(--space-2);
		align-items: center;
		min-block-size: 2.75rem;
		padding: 0 var(--space-3);
		font-weight: 600;
		border: 1px solid var(--c-border);
		border-radius: 999px;
	}
	.week,
	.slots {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.week > li {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.slots li {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: end;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		justify-content: flex-end;
	}
</style>
