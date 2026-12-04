<script lang="ts">
	// RewardChest (journey atoms): the locked chest until the quest is done, then the open chest with coins; the "+N XP" tag under it.
	// Static, as in Flutter: nothing moves, so there is nothing to switch off for reduced motion.
	let { done, xp, testid }: { done: boolean; xp: number; testid?: string } = $props();
</script>

<span class="chest" class:done data-testid={testid} data-state={done ? 'open' : 'locked'}>
	{#if done}
		<svg viewBox="0 0 100 100" width="45" height="45" aria-hidden="true" focusable="false">
			<ellipse cx="50" cy="60" rx="46" ry="36" fill="#A78BFA" opacity="0.18" />
			<rect x="5" y="52" width="90" height="45" rx="8" fill="#7C3AED" />
			<rect x="5" y="52" width="90" height="22" rx="8" fill="#9333EA" opacity="0.5" />
			<path d="M5 67h90M5 79h90" stroke="#3730A3" stroke-width="1.5" opacity="0.4" />
			<rect x="5" y="60" width="90" height="9" fill="#D97706" />
			<rect x="5" y="60" width="90" height="4" fill="#FCD34D" opacity="0.7" />
			<circle cx="14" cy="64" r="4" fill="#FCD34D" stroke="#92400E" />
			<circle cx="86" cy="64" r="4" fill="#FCD34D" stroke="#92400E" />
			<rect x="12" y="54" width="76" height="14" rx="4" fill="#C4B5FD" opacity="0.25" />
			<g transform="rotate(-15,50,6)">
				<rect x="2" y="6" width="96" height="38" rx="8" fill="#9333EA" />
				<rect x="2" y="6" width="96" height="18" rx="8" fill="#C4B5FD" opacity="0.3" />
				<rect x="2" y="34" width="96" height="8" fill="#D97706" opacity="0.9" />
				<rect x="2" y="34" width="96" height="4" fill="#FCD34D" opacity="0.6" />
			</g>
			<g fill="#FCD34D" stroke="#D97706" stroke-width="1.5">
				<circle cx="34" cy="50" r="7" />
				<circle cx="50" cy="44" r="8" />
				<circle cx="66" cy="50" r="7" />
			</g>
			<ellipse cx="50" cy="98" rx="40" ry="5" fill="#4C1D95" opacity="0.3" />
		</svg>
	{:else}
		<svg viewBox="0 0 100 90" width="45" height="41" aria-hidden="true" focusable="false">
			<rect x="5" y="45" width="90" height="42" rx="8" fill="#5B52F0" />
			<rect x="5" y="45" width="90" height="20" rx="8" fill="#7B74FF" opacity="0.6" />
			<path d="M5 60h90M5 72h90" stroke="#2D2A6E" stroke-width="1.5" opacity="0.5" />
			<rect x="5" y="53" width="90" height="9" fill="#D97706" />
			<rect x="5" y="53" width="90" height="4" fill="#FCD34D" opacity="0.7" />
			<circle cx="14" cy="57" r="4" fill="#FCD34D" stroke="#92400E" />
			<circle cx="86" cy="57" r="4" fill="#FCD34D" stroke="#92400E" />
			<rect x="5" y="8" width="90" height="42" rx="8" fill="#7C6FFF" />
			<rect x="5" y="8" width="90" height="20" rx="8" fill="#A89DFF" opacity="0.5" />
			<rect x="5" y="38" width="90" height="9" fill="#D97706" />
			<rect x="5" y="38" width="90" height="4" fill="#FCD34D" opacity="0.7" />
			<circle cx="14" cy="42" r="4" fill="#FCD34D" stroke="#92400E" />
			<circle cx="86" cy="42" r="4" fill="#FCD34D" stroke="#92400E" />
			<rect x="38" y="46" width="24" height="19" rx="5" fill="#FCD34D" stroke="#92400E" stroke-width="1.5" />
			<path d="M43 46Q43 34 50 34Q57 34 57 46" fill="none" stroke="#FCD34D" stroke-width="4" stroke-linecap="round" />
			<circle cx="50" cy="53" r="3.5" fill="#92400E" />
			<rect x="48.5" y="53" width="3" height="5" rx="1" fill="#92400E" />
			<ellipse cx="50" cy="89" rx="40" ry="5" fill="#1E1B4B" opacity="0.3" />
		</svg>
	{/if}
	<span class="tag">+{xp} XP</span>
</span>

<style>
	.chest {
		position: relative;
		display: grid;
		flex: none;
		place-items: start center;
		inline-size: 4.7rem;
		block-size: 4.7rem;
		padding-block-start: 0.5rem;
		background: var(--c-accent-soft);
		border-radius: 1rem;
	}
	.tag {
		position: absolute;
		inset-block-end: 0.375rem;
		padding: 2px 6px;
		font-size: 0.6875rem;
		font-weight: 900;
		color: var(--c-text);
		background: var(--c-border-strong);
		border-radius: 6px;
	}
	.done .tag {
		color: #fff;
		background: #4338ca;
	}
</style>
