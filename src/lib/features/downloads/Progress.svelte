<script lang="ts">
	// A progress bar with the progressbar role. Without a known total it is indeterminate (no aria-valuenow), as Flutter's LinearProgressIndicator.
	let { ratio, label, thin = false, testid }: { ratio: number | null; label: string; thin?: boolean; testid?: string } = $props();
</script>

<div class="bar" class:thin class:indeterminate={ratio === null} role="progressbar" aria-label={label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={ratio === null ? undefined : Math.round(ratio * 100)} data-testid={testid}>
	<span style:inline-size={ratio === null ? undefined : `${ratio * 100}%`}></span>
</div>

<style>
	.bar {
		block-size: 0.5rem;
		overflow: hidden;
		background: var(--c-accent-soft);
		border-radius: 999px;
	}
	.thin {
		block-size: 0.3rem;
	}
	span {
		display: block;
		block-size: 100%;
		background: var(--c-accent);
		border-radius: inherit;
		transition: inline-size 120ms linear;
	}
	.indeterminate span {
		inline-size: 35%;
		animation: slide 1.1s ease-in-out infinite alternate;
	}
	@keyframes slide {
		from {
			margin-inline-start: 0;
		}
		to {
			margin-inline-start: 65%;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.indeterminate span {
			animation: none;
			inline-size: 100%;
			opacity: 0.45;
		}
		span {
			transition: none;
		}
	}
</style>
