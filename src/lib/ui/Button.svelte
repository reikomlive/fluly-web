<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import './ui.css';

	interface Props extends HTMLButtonAttributes {
		variant?: 'default' | 'primary' | 'quiet';
		children: Snippet;
	}
	let { variant = 'default', children, class: cls = '', type = 'button', ...rest }: Props = $props();
</script>

<button {type} class="btn {variant === 'default' ? '' : variant} {cls}" {...rest}>
	{@render children()}
</button>
