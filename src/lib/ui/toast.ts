// A short status message outside any dialog (Flutter's SnackBar). One live region on the page body, created on first use, so
// nothing is added to the pages that never need it. Screen readers announce it (role=status), it fades after a few seconds.
let timer: ReturnType<typeof setTimeout> | undefined;

export function toast(message: string, ms = 3500): void {
	if (typeof document === 'undefined') return;
	let el = document.getElementById('fluly-toast');
	if (!el) {
		el = document.createElement('div');
		el.id = 'fluly-toast';
		el.setAttribute('role', 'status');
		el.setAttribute('aria-live', 'polite');
		el.setAttribute('data-testid', 'toast');
		Object.assign(el.style, {
			position: 'fixed', insetInline: '0', insetBlockEnd: 'calc(var(--bar-height, 3.75rem) + 1rem)', marginInline: 'auto', zIndex: '2000',
			inlineSize: 'fit-content', maxInlineSize: 'calc(100vw - 2rem)', padding: '0.7rem 1.1rem', borderRadius: '999px', font: '600 0.9rem var(--font-ui, system-ui)',
			color: 'var(--c-accent-text, #fff)', background: 'var(--c-accent, #5b52f0)', boxShadow: 'var(--c-glow, 0 4px 14px rgba(0,0,0,.3))',
			opacity: '0', pointerEvents: 'none', transition: 'opacity 200ms'
		} satisfies Partial<CSSStyleDeclaration>);
		document.body.append(el);
	}
	const region = el;
	// the region exists before its text changes, which is what makes assistive technology read it
	setTimeout(() => {
		region.textContent = message;
		region.style.opacity = '1';
	}, 30);
	clearTimeout(timer);
	timer = setTimeout(() => {
		region.style.opacity = '0';
		setTimeout(() => (region.textContent = ''), 250);
	}, ms);
}
