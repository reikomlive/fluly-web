import { describe, expect, it } from 'vitest';
import { buildStoryLessonDoc } from '../../src/lib/domain/story';
import { adminGet, backend, denied, signedInUser } from './helpers';

const story = { title: 'Le chat', content: 'Le chat dort.', sentences: ['Le chat dort.'] };

describe('AI story creator: saving the generated lesson (saveOrUpdateLesson)', () => {
	it('writes lessons/{id} with the whole Flutter document, readable by anyone, owned by the caller', async () => {
		const b = await backend();
		const { uid } = await signedInUser('story');
		const doc = buildStoryLessonDoc(story, { id: crypto.randomUUID(), userId: uid, language: 'fr', level: 'A2', now: new Date() });
		await b.saveGeneratedLesson(doc);
		expect(await adminGet(`lessons/${doc.id}`)).toMatchObject({ userId: uid, type: 'ai_story', language: 'fr', difficulty: 'A2', isPublic: false, isLocal: false, sentences: ['Le chat dort.'] });
	});

	it('NEGATIVE: a lesson that names somebody else as its owner is refused, and so is overwriting another person\'s lesson', async () => {
		const b = await backend();
		const a = await signedInUser('storya');
		const doc = buildStoryLessonDoc(story, { id: crypto.randomUUID(), userId: a.uid, language: 'fr', level: 'A1', now: new Date() });
		await b.saveGeneratedLesson(doc);
		await signedInUser('storyb');
		expect(await denied(b.saveGeneratedLesson({ ...doc, title: 'Hijacked' }))).toBe('permission-denied');
		expect(await denied(b.saveGeneratedLesson({ ...doc, id: crypto.randomUUID(), userId: a.uid }))).toBe('permission-denied');
		expect((await adminGet(`lessons/${doc.id}`))?.title).toBe('Le chat');
	});
});
