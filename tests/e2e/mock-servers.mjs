// Mock Firestore REST (SSR reads) and a media server (valid 4 s silent WAV with Range support).
// Nothing here talks to Firebase or any network.
import { createServer } from 'node:http';

const PORT = Number(process.env.MOCK_PORT ?? 4390);
const NUM = (n) => ({ integerValue: String(n) });
const STR = (s) => ({ stringValue: s });
const arr = (values) => ({ arrayValue: { values } });
const DBL = (n) => ({ doubleValue: n });
const map = (fields) => ({ mapValue: { fields } });
const line = (text, start, end) => map({ text: STR(text), start: DBL(start), end: DBL(end) });
const check = (id, extra = {}) => map({
	id: STR(id), prompt: STR(`Question ${id}?`), answer: STR('Right'), options: arr([STR('Wrong'), STR('Right'), STR('Other')]),
	start: DBL(extra.start ?? 0), end: DBL(extra.end ?? 1), reviewStatus: STR(extra.status ?? 'approvedHuman'),
	...(extra.status === 'practiceOnly' ? {} : { reviewerId: STR('editor'), reviewedAt: { timestampValue: '2026-11-01T00:00:00Z' } }),
	...(extra.explanation ? { explanation: STR(extra.explanation) } : {})
});
const PODCAST = {
	language: STR('en'), type: STR('audio'), userId: STR('system_podcast'), isPublic: { booleanValue: true },
	videoUrl: STR('http://localhost:4390/media/test.wav'),
	transcript: arr([line('One small step.', 0, 1), line('Two small steps.', 1, 2), line('Three small steps.', 2, 3.5)]),
	content: STR('One small step. Two small steps. Three small steps.')
};

const demoEpisode = (title, index) => ({
	title: STR(title), language: STR('en'), type: STR('video'), userId: STR('someone'), isPublic: { booleanValue: true },
	videoUrl: STR('http://localhost:4390/media/test.wav'), seriesId: STR('s_demo'), seriesTitle: STR('Demo Series'), seriesIndex: { integerValue: String(index) },
	transcript: arr([line('One small step.', 0, 1), line('Two small steps.', 1, 2), line('Three small steps.', 2, 3.5)]),
	content: STR('One small step. Two small steps. Three small steps.')
});

const docs = {
	// Podcast practice: curated checks (the second one outside the 3.5 s episode is dropped), pilot checks, and transcript vocabulary only.
	'lessons/fs_pod_curated': {
		...PODCAST, title: STR('Curated Podcast'),
		metadata: map({ contentType: STR('podcast'), comprehensionChecks: arr([check('c1', { explanation: 'It was said first.' }), check('c2', { start: 1, end: 2 }), check('late', { start: 10, end: 11 })]) })
	},
	'lessons/fs_pod_pilot': {
		...PODCAST, title: STR('Pilot Podcast'),
		metadata: map({ contentType: STR('podcast'), practiceChecks: arr([check('p1', { status: 'practiceOnly' })]) })
	},
	'lessons/fs_pod_vocab': {
		...PODCAST, title: STR('Vocabulary Podcast'), userId: STR('someone'), source: STR('podcast_rss'), metadata: map({}),
		transcript: arr([
			line('Today the scientists announced a remarkable discovery in Madrid.', 0, 1),
			line('The research team studied the ancient material for several years.', 1, 2),
			line('Their results could change how communities protect local history.', 2, 3.5)
		])
	},
	// A video lesson (the media is the test audio) with a transcript: fullscreen subtitles and the desktop workspace.
	'lessons/fs_video': demoEpisode('Video Lesson', 2),
	// The other episodes of that series (the playlist panel, a series opened from Home, Play all).
	'lessons/fs_first': demoEpisode('Episode 1', 1),
	'lessons/fs_other': demoEpisode('Episode 3', 3),
	// Audio that is not a podcast: no practice button.
	'lessons/fs_not_pod': { ...PODCAST, title: STR('Plain Audio'), userId: STR('someone') },
	// Lesson speaking practice: a text lesson with enough lines for the five tasks.
	'lessons/fs_speak': {
		title: STR('Speak Lesson'), language: STR('en'), type: STR('text'), userId: STR('someone'), isPublic: { booleanValue: true },
		content: STR('The scientists announced a remarkable discovery in Madrid. The research team studied the ancient material for several years. Their results could change how communities protect local history.'),
		sentences: arr([
			STR('The scientists announced a remarkable discovery in Madrid.'),
			STR('The research team studied the ancient material for several years.'),
			STR('Their results could change how communities protect local history.')
		])
	},
	// Cloze practice: a 6-token sentence (multi-blank or scramble), a 22-token one (one smart blank) and a 3-token one (passive).
	'lessons/fs_cloze': {
		title: STR('Cloze Lesson'), language: STR('en'), type: STR('text'), userId: STR('someone'), isPublic: { booleanValue: true },
		content: STR('The old cat sat down quietly. one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twentyone twentytwo. Hello big world.'),
		sentences: arr([
			STR('The old cat sat down quietly'),
			STR('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twentyone twentytwo'),
			STR('Hello big world')
		])
	},
	// A 5000-word text (250 sentences of 20 words): the word chips and the status updates must stay smooth on it.
	'lessons/fs_long': (() => {
		const w = ['the', 'old', 'lighthouse', 'keeper', 'walked', 'slowly', 'toward', 'harbour', 'every', 'morning', 'because', 'storms', 'often', 'changed', 'quickly', 'along', 'northern', 'coast', 'before', 'sunrise'];
		const sentences = Array.from({ length: 250 }, (_, i) => w.map((x, j) => (j === 0 ? x[0].toUpperCase() + x.slice(1) : j === 19 ? x + '.' : w[(j + i) % 20])).join(' '));
		return {
			title: STR('Long Lesson'), language: STR('en'), type: STR('text'), userId: STR('someone'), isPublic: { booleanValue: true },
			content: STR(sentences.join(' ')), sentences: arr(sentences.map(STR))
		};
	})(),
	'lessons/fs_lesson': {
		title: STR('Firestore Lesson'), language: STR('en'), type: STR('text'), userId: STR('someone'),
		content: STR('Served by Firestore. Second sentence here.'),
		sentences: arr([STR('Served by Firestore.'), STR('Second sentence here.')]),
		createdAt: { timestampValue: '2026-01-02T03:04:05.123456Z' }, likes: NUM(3), isPublic: { booleanValue: true }
	},
	'lessons/fs_long_title': {
		title: STR('A very long lesson title that goes on and on about the history of coffee, the markets of Addis Ababa, the ports of Yemen and the cafés of Vienna, far past two lines'),
		language: STR('en'), type: STR('text'), userId: STR('someone'),
		content: STR('Short text. Another sentence.'),
		sentences: arr([STR('Short text.'), STR('Another sentence.')]),
		createdAt: { timestampValue: '2026-01-02T03:04:05.123456Z' }, isPublic: { booleanValue: true }
	},
	// A saved copy or AI story that its owner never published: readable by id (the rules allow it), but never indexable.
	'lessons/fs_private': {
		title: STR('Private Copy'), language: STR('en'), type: STR('text'), userId: STR('someone'), isPublic: { booleanValue: false },
		content: STR('Only for people with the link.'), sentences: arr([STR('Only for people with the link.')])
	},
	// A system lesson stored in Firestore: isPublic is false or absent, userId says it is ours.
	'lessons/fs_system': {
		title: STR('System Lesson'), language: STR('en'), type: STR('text'), userId: STR('system_course'),
		content: STR('Shipped by Fluly.'), sentences: arr([STR('Shipped by Fluly.')])
	},
	// Audio with a subtitle file and no transcript: the reader builds timed sentences from the SRT/VTT.
	'lessons/fs_subs': {
		title: STR('Subtitled Audio'), language: STR('en'), type: STR('audio'), userId: STR('someone'), isPublic: { booleanValue: true },
		videoUrl: STR('http://localhost:4390/media/test.wav'), subtitleUrl: STR('http://localhost:4390/media/test.srt'),
		content: STR('Fallback text only.'), sentences: arr([STR('Fallback text only.')])
	},
	'lessons/fs_subs_flaky': {
		title: STR('Flaky Subtitles'), language: STR('en'), type: STR('audio'), userId: STR('someone'), isPublic: { booleanValue: true },
		videoUrl: STR('http://localhost:4390/media/test.wav'), subtitleUrl: STR('http://localhost:4390/media/flaky.vtt'),
		content: STR('Fallback text only.'), sentences: arr([STR('Fallback text only.')])
	},
	'lessons/fs_subs_missing': {
		title: STR('Missing Subtitles'), language: STR('en'), type: STR('audio'), userId: STR('someone'), isPublic: { booleanValue: true },
		videoUrl: STR('http://localhost:4390/media/test.wav'), subtitleUrl: STR('http://localhost:4390/media/missing.srt'),
		content: STR('Fallback text only.'), sentences: arr([STR('Fallback text only.')])
	},
	'generated_lessons/gen_public': {
		title: STR('Public AI Lesson'), language: STR('fr'), type: STR('text'), isPublic: { booleanValue: true },
		content: STR('Bonjour le monde. Ceci est un test.'), createdAt: STR('2026-01-01T00:00:00Z')
	},
	'generated_lessons/gen_private': {
		title: STR('Private AI Lesson'), language: STR('en'), type: STR('text'), isPublic: { booleanValue: false },
		content: STR('Secret text.')
	}
};

function wav(seconds = 4, rate = 8000) {
	const n = seconds * rate;
	const b = Buffer.alloc(44 + n * 2);
	b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8);
	b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
	b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
	return b;
}
const WAV = wav();
const gates = new Map();

createServer((req, res) => {
	const url = new URL(req.url, 'http://x');
	res.setHeader('access-control-allow-origin', '*');
	const m = /^\/v1\/projects\/[^/]+\/databases\/\(default\)\/documents\/(lessons|generated_lessons)\/(.+)$/.exec(url.pathname);
	if (m) {
		const id = decodeURIComponent(m[2]);
		if (id === 'fs_down') {
			res.writeHead(500).end('{}');
			return;
		}
		const doc = docs[`${m[1]}/${id}`];
		if (!doc) {
			res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":{"code":404}}');
			return;
		}
		res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ name: id, fields: doc }));
		return;
	}
	if (url.pathname === '/media/test.srt') {
		res.writeHead(200, { 'content-type': 'application/x-subrip' }).end('1\n00:00:00,000 --> 00:00:01,500\nFirst subtitle line.\n\n2\n00:00:01,500 --> 00:00:03,000\nSecond <i>subtitle</i> line.\n\n3\n00:00:03,000 --> 00:00:04,000\nThird one.\n');
		return;
	}
	if (url.pathname === '/media/flaky.vtt') {
		// the first request fails; the retry (which carries _fluly_retry) succeeds
		if (!url.searchParams.has('_fluly_retry')) {
			res.writeHead(500).end('try again');
			return;
		}
		res.writeHead(200, { 'content-type': 'text/vtt' }).end('WEBVTT\n\n00:00.000 --> 00:02.000\nRetried line one.\n\n00:02.000 --> 00:04.000\nRetried line two.\n');
		return;
	}
	// Downloads: a file served without CORS headers (the browser refuses to read it), and a file that stops half way until the test releases it.
	if (url.pathname === '/media/nocors.wav') {
		res.removeHeader('access-control-allow-origin');
		res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': WAV.length }).end(req.method === 'HEAD' ? undefined : WAV);
		return;
	}
	if (url.pathname === '/media/slow-release') {
		gates.get(url.searchParams.get('k') ?? '')?.();
		res.writeHead(204).end();
		return;
	}
	if (url.pathname === '/media/slow.wav') {
		const key = url.searchParams.get('k') ?? '';
		res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': WAV.length });
		if (req.method === 'HEAD') return void res.end();
		res.write(WAV.subarray(0, 20_000));
		gates.set(key, () => res.end(WAV.subarray(20_000)));
		req.on('close', () => gates.delete(key));
		return;
	}
	if (url.pathname === '/media/test.wav') {
		const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
		if (range) {
			const start = Number(range[1]);
			const end = range[2] ? Number(range[2]) : WAV.length - 1;
			res.writeHead(206, {
				'content-type': 'audio/wav', 'accept-ranges': 'bytes',
				'content-range': `bytes ${start}-${end}/${WAV.length}`, 'content-length': end - start + 1
			});
			res.end(WAV.subarray(start, end + 1));
		} else {
			res.writeHead(200, { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-length': WAV.length });
			res.end(WAV);
		}
		return;
	}
	res.writeHead(404).end();
}).listen(PORT, () => console.log(`mock servers on ${PORT}`));

// ---- a release simulator for the service worker tests ----
// Port 4391 forwards everything to the app (4176). After POST /__release/next it rewrites the version string inside
// /service-worker.js and /_app/version.json, so the browser sees a byte-different worker, as it would after a deploy.
import { request as httpRequest } from 'node:http';
// Release state is kept per Host header, so tests that use their own name (a1.localhost:4391) cannot disturb each other.
const releases = new Map();
createServer((req, res) => {
	const control = /^\/__release\/(next|reset)\?host=([\w.:-]+)$/.exec(req.url ?? '');
	if (control && req.method === 'POST') {
		releases.set(control[2], control[1] === 'next' ? '-next' : '');
		res.writeHead(204).end();
		return;
	}
	const releaseSuffix = releases.get(req.headers.host ?? '') ?? '';
	// no conditional requests for the two rewritten files: a 304 has no body to rewrite
	const fwd = { ...req.headers, host: 'localhost:4176', 'accept-encoding': 'identity' };
	if (/^\/(?:service-worker\.js|_app\/version\.json)(?:\?|$)/.test(req.url ?? '')) {
		delete fwd['if-none-match'];
		delete fwd['if-modified-since'];
	}
	const upstream = httpRequest({ host: 'localhost', port: 4176, path: req.url, method: req.method, headers: fwd }, (up) => {
		const path = (req.url ?? '').split('?')[0];
		if (releaseSuffix && (path === '/service-worker.js' || path === '/_app/version.json')) {
			const chunks = [];
			up.on('data', (c) => chunks.push(c));
			up.on('end', async () => {
				let body = Buffer.concat(chunks).toString('utf8');
				const v = await versionOf();
				body = body.split(v).join(v + releaseSuffix) + (path === '/service-worker.js' ? `\n// release${releaseSuffix}\n` : '');
				const headers = { ...up.headers };
				delete headers['content-length'];
				delete headers['content-encoding'];
				res.writeHead(up.statusCode ?? 200, headers).end(body);
			});
			return;
		}
		res.writeHead(up.statusCode ?? 502, up.headers);
		up.pipe(res);
	});
	upstream.on('error', () => res.writeHead(502).end());
	req.pipe(upstream);
}).listen(4391);

function versionOf() {
	return new Promise((resolve) => {
		httpRequest({ host: 'localhost', port: 4176, path: '/_app/version.json', headers: { 'accept-encoding': 'identity' } }, (r) => {
			let s = '';
			r.on('data', (c) => (s += c));
			r.on('end', () => resolve(JSON.parse(s).version));
		}).end();
	});
}
