// The home's AI story creator (ai_lesson_generator_sheet.dart + GeminiService.generateLesson + LessonBloc._onLessonGenerateRequested).
// The text is written by the Supabase `web-tools` function (action `story`), never with a key in the browser.

export const STORY_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;

/** The idea chips of the sheet, as in Flutter (English, shown as written). */
export const STORY_IDEAS = [
	'Avengers eating Shawarma',
	'Ordering coffee in Paris',
	'Job interview at Google',
	'Lost astronaut in space',
	'Detective interrogating a dragon',
	'Cooking a magical pizza',
	'First date in Tokyo',
	'Buying a train ticket',
	'Zombies in the supermarket',
	'A cat describing its day',
	'Explaining internet to a viking',
	'Negotiating with a merchant',
	'Superhero laundry day',
	'Time traveler lost in 2024',
	'Robot learning to love'
] as const;

/** web-tools refuses a topic over 500 characters (and the body over 8 KB). */
export const MAX_TOPIC_LENGTH = 500;
/** After a failure the retry button waits this long (`_startCooldown`), and the second retry is the last one (`_retryCount >= 2`). */
export const RETRY_COOLDOWN_SECONDS = 60;
export const MAX_RETRIES = 2;

export interface StoryResponse {
	title: string;
	content: string;
	sentences: string[];
	difficulty?: string;
}

/** GeminiService.generateLesson's check of the answer: a title, a text and a non-empty list of non-empty sentences. */
export function parseStory(data: unknown): StoryResponse | null {
	if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
	const d = data as Record<string, unknown>;
	const ok = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
	if (!ok(d.title) || !ok(d.content) || !Array.isArray(d.sentences) || d.sentences.length === 0 || !d.sentences.every(ok)) return null;
	return { title: d.title, content: d.content, sentences: d.sentences as string[], difficulty: d.difficulty === undefined ? undefined : String(d.difficulty) };
}

/**
 * The document the app saves to `lessons/{id}`: GeminiService builds the lesson, the bloc then forces
 * `type: 'ai_story'`, `isLocal: false`, `userId` and `language`, and LessonModel.toMap writes every key
 * (createdAt as an ISO string, like the app).
 */
export function buildStoryLessonDoc(story: StoryResponse, o: { id: string; userId: string; language: string; level: string; now: Date }): Record<string, unknown> {
	return {
		id: o.id,
		userId: o.userId,
		title: story.title,
		language: o.language,
		content: story.content,
		sentences: story.sentences,
		transcript: [],
		createdAt: o.now.toISOString(),
		progress: 0,
		imageUrl: null,
		isFavorite: false,
		type: 'ai_story',
		originality: 'original',
		difficulty: story.difficulty?.trim() ? story.difficulty : o.level,
		genre: 'general',
		source: 'system',
		originalAuthorId: null,
		isPublic: false,
		isPublished: false,
		tags: [],
		likes: 0,
		views: 0,
		commentCount: 0,
		metadata: {},
		seriesId: null,
		seriesTitle: null,
		seriesIndex: null,
		videoUrl: null,
		subtitleUrl: null,
		isLocal: false
	};
}
