// Whether the push "Stay on track" check is still pending on this screen. The contextual profile prompt waits for it
// (Flutter runs the home prompts one at a time before the suggestion may appear).
export const pushPrompt = $state({ active: false });
