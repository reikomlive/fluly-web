// The live-room call that outlives its page (Flutter's RoomGlobalManager: the call goes on when the person leaves the room screen).
// The room view puts its session here while it is live; the (app) layout shows the floating mini player for it and fetches that code
// only once a session exists. This module stays tiny on purpose: the layout imports it on every page, including lesson first loads
// (the session class is a type-only import).
import type { RoomSession } from '$lib/features/rooms/room-session.svelte';

class ActiveCall {
	session = $state.raw<RoomSession | null>(null);
}
export const activeCall = new ActiveCall();
