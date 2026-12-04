// Work that starts once the page has loaded and gone quiet (see the (app) layout): the activity heartbeat and the service worker.
// One lazily imported module, so the layout carries a single import for both and neither adds to the first load.
import { startActivityHeartbeat } from './activity/heartbeat.svelte';
import { registerServiceWorker, type UpdateHandle } from './offline/register';

export function afterLoad(onUpdate: (handle: UpdateHandle) => void): void {
	startActivityHeartbeat();
	registerServiceWorker(onUpdate);
}
