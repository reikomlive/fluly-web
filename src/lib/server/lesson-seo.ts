// Search and AI-answer data for a bundled lesson page, computed at build time and stored in the lesson's JSON (so the lesson
// page's JavaScript only places it): a descriptive title and description, the language's directory page, and schema.org
// LearningResource + BreadcrumbList JSON-LD.
import type { Lesson } from '../domain/lesson';
import type { LessonSeo, LessonView } from '../domain/lesson-view';
import { directoryFor, languageName } from './lesson-directory';

const SITE = 'https://fluly.io';
const LEVEL: Record<string, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

export function lessonSeo(lesson: Lesson, view: LessonView): LessonSeo {
	const name = languageName(lesson.language);
	const level = LEVEL[(lesson.difficulty || '').toLowerCase()] ?? null;
	const cefr = typeof lesson.metadata?.cefrRange === 'string' && lesson.metadata.cefrRange ? String(lesson.metadata.cefrRange) : null;
	const levelText = cefr ?? level;
	const kind = view.mediaKind === 'video' || view.mediaKind === 'youtube-audio' ? 'video' : view.mediaKind === 'audio' ? 'audio' : 'reading';
	const minutes = view.durationSeconds ? Math.max(1, Math.round(view.durationSeconds / 60)) : null;
	const dir = directoryFor(lesson.language);

	const title = `${clip(lesson.title.trim(), 60)}: ${name} ${kind} lesson${levelText ? ` (${levelText})` : ''}`;
	const how =
		kind === 'reading'
			? 'Read it with tap-to-translate on every word'
			: `${kind === 'video' ? 'Watch' : 'Listen'} with the synced transcript and tap any word to translate it`;
	const lead = `Free ${name} ${kind} lesson${levelText ? ` for ${levelText.toLowerCase()} learners` : ''}${minutes ? ` (${minutes} min)` : ''}. ${how}, then review new words with spaced repetition on Fluly.`;
	// The first real sentence (credit lines such as "Source: Wikisource" are not the lesson).
	const real = view.chunks.map((c) => c.trim()).filter((c) => c !== '' && !/^(source|fuente|quelle|fonte|источник)\s*:/i.test(c));
	const first = real.find((c) => c.length > 20) ?? real[0];
	const description = clip(first ? `${lead} “${clip(first, 90)}”` : lead, 300);

	const url = `${SITE}/lesson/${encodeURIComponent(lesson.id)}`;
	const graph: Record<string, unknown>[] = [
		{
			'@type': 'LearningResource',
			'@id': `${url}#lesson`,
			name: lesson.title.trim(),
			url,
			description: lead,
			inLanguage: view.lang,
			learningResourceType: kind === 'reading' ? 'Reading' : kind === 'video' ? 'Video' : 'Audio',
			educationalUse: 'Language learning',
			isAccessibleForFree: true,
			...(levelText ? { educationalLevel: levelText } : {}),
			...(minutes ? { timeRequired: `PT${minutes}M` } : {}),
			...(view.imageUrl ? { image: view.imageUrl } : {}),
			...(view.seriesTitle ? { isPartOf: { '@type': 'CreativeWorkSeries', name: view.seriesTitle } } : {}),
			teaches: `${name} (${levelText ?? 'all levels'})`,
			about: { '@type': 'Language', name },
			provider: { '@type': 'Organization', name: 'Fluly', url: SITE }
		},
		{
			'@type': 'BreadcrumbList',
			itemListElement: [
				{ '@type': 'ListItem', position: 1, name: 'Fluly', item: `${SITE}/` },
				{ '@type': 'ListItem', position: 2, name: 'Lessons', item: `${SITE}/lessons` },
				...(dir && dir.href !== '/lessons' ? [{ '@type': 'ListItem', position: 3, name: `${name} lessons`, item: `${SITE}${dir.href}` }] : []),
				{ '@type': 'ListItem', position: dir && dir.href !== '/lessons' ? 4 : 3, name: lesson.title.trim(), item: url }
			]
		}
	];
	return {
		title,
		description,
		languageName: name,
		directory: dir ? dir.href : null,
		jsonLd: JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')
	};
}
