const REASONS: Record<string, string> = {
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

export function describeDropReason(code: string, message: string): string {
  return Object.hasOwn(REASONS, code) ? REASONS[code] : message || "Twitch didn't accept this message";
}
