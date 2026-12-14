import { describe, expect, it } from 'vitest';
import { describeDropReason } from '../src/shared/dropReasons';

describe('describeDropReason', () => {
  it('maps known codes', () => {
    expect(describeDropReason('followers_only_mode', 'x')).toBe('This chat is followers-only');
    expect(describeDropReason('msg_duplicate', 'x'))
      .toBe('Twitch blocked this as a repeat of your last message');
  });
  it('falls back to Twitch message, then to a generic line', () => {
    expect(describeDropReason('new_code', 'Twitch says no')).toBe('Twitch says no');
    expect(describeDropReason('new_code', '')).toBe("Twitch didn't accept this message");
  });
});
