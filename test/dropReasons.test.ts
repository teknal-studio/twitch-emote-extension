import { describe, expect, it } from 'vitest';
import { describeDropReason } from '../src/shared/dropReasons';

describe('describeDropReason', () => {
  it('maps known codes', () => {
    expect(describeDropReason('followers_only_mode', 'x')).toBe('This chat is followers-only');
    expect(describeDropReason('msg_duplicate', 'x'))
      .toBe('Twitch blocked this as a repeat of your last message');
  });
  it('has plain wording for every reason Twitch documents', () => {
    const expected: Record<string, string> = {
      followers_only_mode: 'This chat is followers-only',
      subs_only_mode: 'This chat is subscribers-only',
      emote_only_mode: 'This chat is emote-only, and this combo has other text',
      slow_mode: 'Slow mode is on, wait a moment',
      msg_duplicate: 'Twitch blocked this as a repeat of your last message',
      user_timed_out: "You're timed out in this chat",
      unique_mode: 'This chat only allows unique messages',
      automod_held: 'Held for moderator review',
      channel_suspended: 'This channel is unavailable',
    };
    for (const [code, text] of Object.entries(expected)) {
      expect(describeDropReason(code, 'raw Twitch text')).toBe(text);
    }
  });
  it('does not treat inherited object keys as reasons', () => {
    expect(describeDropReason('constructor', 'Twitch says no')).toBe('Twitch says no');
    expect(describeDropReason('toString', '')).toBe("Twitch didn't accept this message");
  });
  it('falls back to Twitch message, then to a generic line', () => {
    expect(describeDropReason('new_code', 'Twitch says no')).toBe('Twitch says no');
    expect(describeDropReason('new_code', '')).toBe("Twitch didn't accept this message");
  });
});
