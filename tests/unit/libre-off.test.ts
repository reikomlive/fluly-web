import { beforeEach, describe, expect, it, vi } from 'vitest';

class WebToolsError extends Error {
	constructor(message: string, readonly status: number, readonly reached = status !== 0) {
		super(message);
	}
}
const webTools = vi.fn();
vi.mock('../../src/lib/features/web-tools/web-tools', () => ({ webTools, WebToolsError }));
const { libreTranslate, resetLibreForTests } = await import('../../src/lib/features/vocab/translate');

beforeEach(() => {
	webTools.mockReset();
	resetLibreForTests();
});

describe('LibreTranslate through web-tools is switched off for the session', () => {
	it('on any 4xx answer (400 Unknown action before the backend patch): the second tap makes no call', async () => {
		webTools.mockRejectedValue(new WebToolsError('Unknown action', 400));
		expect(await libreTranslate('casa', 'es', 'en')).toBeNull();
		expect(await libreTranslate('perro', 'es', 'en')).toBeNull();
		expect(webTools).toHaveBeenCalledTimes(1);
	});

	it('still on configured:false; but not for a guest, a 5xx or an offline failure, which may recover', async () => {
		webTools.mockResolvedValueOnce({ translation: null, configured: false });
		await libreTranslate('a', 'es', 'en');
		await libreTranslate('b', 'es', 'en');
		expect(webTools).toHaveBeenCalledTimes(1);

		resetLibreForTests();
		webTools.mockReset();
		webTools.mockRejectedValueOnce(new WebToolsError('Sign in', 401, false)).mockRejectedValueOnce(new WebToolsError('down', 503)).mockRejectedValueOnce(new WebToolsError('offline', 0)).mockResolvedValue({ translation: 'house' });
		for (let i = 0; i < 3; i++) expect(await libreTranslate('casa', 'es', 'en')).toBeNull();
		expect(await libreTranslate('casa', 'es', 'en')).toBe('house');
		expect(webTools).toHaveBeenCalledTimes(4);
	});
});
