import { describe, expect, it } from 'vitest';
import { blockFields, blockedIds, isBlocked, isFollowing, reportReason, unblockFields } from '../../src/lib/domain/safety';

const me = { blockedUsers: ['old'], following: ['a', 'b'], friends: ['b', 'c'] };

describe('safety', () => {
	it('reads the block and follow lists, ignoring anything that is not a list of ids', () => {
		expect(blockedIds({ blockedUsers: ['x', 3, null] })).toEqual(['x']);
		expect(blockedIds({})).toEqual([]);
		expect(blockedIds(null)).toEqual([]);
		expect(isBlocked(me, 'old')).toBe(true);
		expect(isBlocked(me, 'a')).toBe(false);
		expect(isFollowing(me, 'a')).toBe(true);
	});

	it('blocking adds to the list once and removes the person from following and friends', () => {
		expect(blockFields(me, 'b')).toEqual({ blockedUsers: ['old', 'b'], following: ['a'], friends: ['c'] });
		expect(blockFields({ ...me, blockedUsers: ['b'] }, 'b').blockedUsers).toEqual(['b']);
		expect(blockFields({}, 'z')).toEqual({ blockedUsers: ['z'], following: [], friends: [] });
	});

	it('unblocking changes only the block list', () => {
		expect(unblockFields(me, 'old')).toEqual({ blockedUsers: [] });
		expect(unblockFields(me, 'nobody')).toEqual({ blockedUsers: ['old'] });
	});

	it('a report reason is trimmed, capped at 500 characters and never empty', () => {
		expect(reportReason('   ')).toBeNull();
		expect(reportReason('  spam  ')).toBe('spam');
		expect(reportReason('x'.repeat(600))).toHaveLength(500);
	});

});
