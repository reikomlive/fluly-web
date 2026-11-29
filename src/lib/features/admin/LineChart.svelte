<script lang="ts">
	// A plain SVG line chart for the admin tabs (Flutter uses fl_chart LineChart). One shared y axis, 2px lines, a hover crosshair with
	// the values of every series, a legend for two or more series and a table view for screen readers. Missing values (null) break the line.
	interface Series {
		label: string;
		values: Array<number | null>;
	}
	let { series, labels, fraction = false, title, testid }: { series: Series[]; labels: string[]; fraction?: boolean; title: string; testid?: string } = $props();

	const W = 640;
	const H = 220;
	const L = 48;
	const R = 12;
	const T = 12;
	const B = 28;
	let hover = $state<number | null>(null);

	const all = $derived(series.flatMap((s) => s.values.filter((v): v is number => v !== null)));
	const max = $derived(fraction ? 1 : Math.max(1, ...all) * 1.1);
	const n = $derived(Math.max(1, labels.length - 1));
	const x = (i: number) => L + ((W - L - R) * i) / n;
	const y = (v: number) => T + (H - T - B) * (1 - v / max);
	const fmt = (v: number | null) => (v === null ? 'none' : fraction ? `${(v * 100).toFixed(1)}%` : Number.isInteger(v) ? String(v) : v.toFixed(1));
	const paths = $derived(
		series.map((s) => {
			let d = '';
			let pen = false;
			s.values.forEach((v, i) => {
				if (v === null) return void (pen = false);
				d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
				pen = true;
			});
			return d;
		})
	);
	const ticks = $derived([0, 0.25, 0.5, 0.75, 1].map((f) => f * max));
	const every = $derived(Math.max(1, Math.ceil(labels.length / 7)));
	function move(e: PointerEvent) {
		const svg = e.currentTarget as SVGSVGElement;
		const r = svg.getBoundingClientRect();
		const px = ((e.clientX - r.left) / r.width) * W;
		hover = Math.min(labels.length - 1, Math.max(0, Math.round(((px - L) / (W - L - R)) * n)));
	}
</script>

<figure class="chart" data-testid={testid}>
	<figcaption>{title}</figcaption>
	{#if all.length === 0}
		<p class="empty">No eligible data</p>
	{:else}
		{#if series.length > 1}
			<ul class="legend">
				{#each series as s, i (s.label)}<li><span class={`key s${i}`}></span>{s.label}</li>{/each}
			</ul>
		{/if}
		<svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} onpointermove={move} onpointerleave={() => (hover = null)}>
			{#each ticks as t (t)}
				<line class="grid" x1={L} x2={W - R} y1={y(t)} y2={y(t)} />
				<text class="axis" x={L - 6} y={y(t) + 4} text-anchor="end">{fmt(t)}</text>
			{/each}
			{#each labels as l, i (i)}
				{#if i % every === 0}<text class="axis" x={x(i)} y={H - 8} text-anchor="middle">{l}</text>{/if}
			{/each}
			{#each paths as d, i (i)}<path class={`line s${i}`} {d} />{/each}
			{#if labels.length < 15}
				{#each series as s, si (s.label)}
					{#each s.values as v, i (i)}{#if v !== null}<circle class={`dot s${si}`} cx={x(i)} cy={y(v)} r="4" />{/if}{/each}
				{/each}
			{/if}
			{#if hover !== null}
				<line class="cross" x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} />
			{/if}
		</svg>
		{#if hover !== null}
			<p class="tip" role="status">{labels[hover]} · {series.map((s) => `${series.length > 1 ? `${s.label} ` : ''}${fmt(s.values[hover!] ?? null)}`).join(' · ')}</p>
		{/if}
		<table class="sr">
			<caption>{title}</caption>
			<thead><tr><th>Date</th>{#each series as s (s.label)}<th>{s.label}</th>{/each}</tr></thead>
			<tbody>{#each labels as l, i (i)}<tr><td>{l}</td>{#each series as s (s.label)}<td>{fmt(s.values[i] ?? null)}</td>{/each}</tr>{/each}</tbody>
		</table>
	{/if}
</figure>

<style>
	.chart {
		--s0: #257de0;
		--s1: #f47230;
		margin: 0;
		display: grid;
		gap: var(--space-1);
	}
	@media (prefers-color-scheme: dark) {
		:global(:root:not([data-theme='light'])) .chart {
			--s0: #338ced;
			--s1: #e76624;
		}
	}
	:global(:root[data-theme='dark']) .chart {
		--s0: #338ced;
		--s1: #e76624;
	}
	figcaption {
		font-weight: 700;
	}
	svg {
		inline-size: 100%;
		block-size: auto;
		touch-action: pan-y;
	}
	.grid {
		stroke: var(--c-border);
		stroke-width: 1;
	}
	.axis {
		fill: var(--c-muted);
		font-size: 11px;
	}
	.line {
		fill: none;
		stroke-width: 2;
		stroke-linejoin: round;
	}
	.line.s0,
	.dot.s0 {
		stroke: var(--s0);
	}
	.line.s1,
	.dot.s1 {
		stroke: var(--s1);
	}
	.dot {
		fill: var(--c-surface);
		stroke-width: 2;
	}
	.cross {
		stroke: var(--c-muted);
		stroke-dasharray: 3 3;
	}
	.legend {
		display: flex;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.key {
		display: inline-block;
		inline-size: 12px;
		block-size: 3px;
		margin-inline-end: 6px;
		vertical-align: middle;
		background: var(--s0);
	}
	.key.s1 {
		background: var(--s1);
	}
	.tip,
	.empty {
		margin: 0;
		color: var(--c-muted);
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
</style>
