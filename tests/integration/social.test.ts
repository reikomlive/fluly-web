import { describe, expect, it } from 'vitest';
import { buildEvidence, evidenceToMap, recalibrationUpdate } from '../../src/lib/domain/mastery';
import { languageQuery, leagueFromXp, leagueQuery, PUBLIC_CARD_FIELDS } from '../../src/lib/domain/social';
import { PATCHED, adminGet, adminSet, backend, denied, signedInUser } from './helpers';

const person = (name: string, xp: number, lang = 'es') => ({ displayName: name, xp, streakDays: 2, currentLanguage: lang, nativeLanguage: 'en', topics: ['a'], lessonsCompleted: 1, languageLevels: { [lang]: 'b1' }, email: `${name}@private.example`, city: 'Secretville', birthDate: '1990-05-05', isPremium: false });

describe('quiz levels (public read)', () => {
  it('reads an authored level and returns null for a missing one', async () => {
    const b = await backend();
    await signedInUser('quiz');
    await adminSet('quiz_levels/a1_u1', { topic: 'Basics', unitIndex: 1, language: 'es', questions: [{ id: 'q1', targetSentence: 'Hola', correctAnswer: 'Hello', options: ['Hello', 'Bye'] }] });
    const level = await b.getQuizLevel('a1_u1');
    expect(level?.topic).toBe('Basics');
    expect((level?.questions[0] as { id: string }).id).toBe('q1');
    expect(await b.getQuizLevel('nope')).toBeNull();
  });
});

describe('public cards, suggestions and the leaderboard', () => {
  it('getPublicUsers returns the whitelisted fields only, in the order asked, in chunks of 10', async () => {
    const b = await backend();
    const me = await signedInUser('cards');
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) {
      const id = `card${String(i).padStart(2, '0')}`;
      ids.push(id);
      await adminSet(`users/${id}`, person(`P${i}`, i * 10));
    }
    const cards = await b.getPublicUsers([...ids].reverse().concat(['missing_user']));
    expect(cards.map((c) => c.id)).toEqual([...ids].reverse());
    expect(Object.keys(cards[0]).sort()).toEqual(['id', ...PUBLIC_CARD_FIELDS].sort());
    expect(JSON.stringify(cards)).not.toMatch(/private\.example|Secretville|1990/);
    const sug = await b.suggestUsers(me.uid, 5);
    expect(sug).toHaveLength(5);
    expect(sug.some((c) => c.id === me.uid)).toBe(false);
  });

  it('the league and language leaderboards page with a real cursor, best first, and only public fields leave the backend', async () => {
    const b = await backend();
    await signedInUser('lb');
    for (let i = 0; i < 35; i++) await adminSet(`users/lb${String(i).padStart(2, '0')}`, person(`L${i}`, 1000 + i * 10, 'it'));
    await adminSet('users/lbother', person('Other', 1100, 'de'));
    const league = leagueQuery(leagueFromXp(1200)); // Silver 1000 to 2499
    const first = await b.queryLeaderboard(league, null);
    expect(first.items).toHaveLength(30);
    expect(first.next).not.toBeNull();
    expect(first.items[0].xp).toBeGreaterThanOrEqual(first.items[1].xp);
    const all = [...first.items, ...(await b.queryLeaderboard(league, first.next)).items];
    expect(all.map((c) => c.xp)).toEqual([...all.map((c) => c.xp)].sort((x, y) => y - x));
    expect(all.every((c) => c.xp >= 1000 && c.xp <= 2499)).toBe(true);
    const lang = await b.queryLeaderboard(languageQuery('it'), null);
    expect(lang.items).toHaveLength(35);
    expect(lang.next).toBeNull(); // fewer than a full page of 50
    expect(lang.items.every((c) => c.currentLanguage === 'it')).toBe(true);
    expect(JSON.stringify(lang.items)).not.toMatch(/private\.example|Secretville/);
  });
});

describe('follow', () => {
  it('RULES INCOMPATIBILITY: following also updates the target user\'s document, which the users rule only lets its owner (or an admin) do', async () => {
    const b = await backend();
    const me = await signedInUser('f1');
    await adminSet('users/target1', { ...person('Target', 1), followers: [], following: [] });
    // exactly the batch of UserService.followUser: my `following`, and the target's `followers`
    if (PATCHED) {
      await b.setFollow(me.uid, 'target1', true);
      expect(((await adminGet(`users/${me.uid}`)) ?? {}).following).toEqual(['target1']);
      expect((await adminGet('users/target1'))?.followers).toEqual([me.uid]);
      await b.setFollow(me.uid, 'target1', false);
      expect((await adminGet('users/target1'))?.followers).toEqual([]);
      return;
    }
    expect(await denied(b.setFollow(me.uid, 'target1', true))).toBe('permission-denied');
    // the batch is atomic: my own `following` was not written either
    expect(((await adminGet(`users/${me.uid}`)) ?? {}).following).toEqual([]);
    expect((await adminGet('users/target1'))?.followers).toEqual([]);
  });
});

describe('mastery evidence and the quiet recalibration', () => {
  it('writes the evidence document (owner only) and merges the recalibrated placement profile in a transaction', async () => {
    const b = await backend();
    const { uid } = await signedInUser('mast');
    const ev = await buildEvidence({ userId: uid, language: 'es', ability: 'grammarPatterns', score: 0.9, reliability: 0.8, source: 'sentence_quiz', sourceId: 'a1_u1', description: 'Built sentences with 90% accuracy', taskId: 'build_basic_sentences', metadata: { correct: 9, total: 10 } });
    expect(await b.recordMasteryEvidence(uid, { id: ev.id, data: evidenceToMap(ev) }, true)).toBe(true);
    expect(await b.recordMasteryEvidence(uid, { id: ev.id, data: evidenceToMap(ev) }, true)).toBe(false); // first attempt only
    const stored = await adminGet(`users/${uid}/masteryEvidence/${ev.id}`);
    expect(stored).toMatchObject({ userId: uid, ability: 'grammarPatterns', source: 'sentence_quiz', taskId: 'build_basic_sentences' });
    expect(stored?.occurredAt).toBeTruthy();
    await b.updatePlacementProfile(uid, 'es', (existing) => recalibrationUpdate(existing, ev));
    await b.updatePlacementProfile(uid, 'es', (existing) => recalibrationUpdate(existing, ev));
    const profile = await adminGet(`users/${uid}/placementProfiles/es`);
    expect(profile).toMatchObject({ language: 'es', calibrationSource: 'real_usage' });
    expect(((profile?.domains as Record<string, Record<string, unknown>>).grammar).responses).toBe(2);
    // somebody else's evidence cannot be written
    await signedInUser('mast2');
    expect(await b.recordMasteryEvidence(uid, { id: 'x', data: evidenceToMap(ev) }, false)).toBe(false);
    expect(await adminGet(`users/${uid}/masteryEvidence/x`)).toBeNull();
  });
});
