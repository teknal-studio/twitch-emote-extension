import { describe, expect, it } from 'vitest';
import { channelLoginFromUrl } from '../src/shared/channel';

describe('channelLoginFromUrl', () => {
  it.each([
    ['https://www.twitch.tv/SomeChannel', 'somechannel'],
    ['https://twitch.tv/somechannel/', 'somechannel'],
    ['https://m.twitch.tv/somechannel?x=1#y', 'somechannel'],
    ['https://www.twitch.tv/somechannel/videos', 'somechannel'],
    ['https://www.twitch.tv/popout/somechannel/chat', 'somechannel'],
    ['https://www.twitch.tv/moderator/somechannel', 'somechannel'],
    ['https://www.twitch.tv/embed/somechannel/chat', 'somechannel'],
    ['https://www.twitch.tv/popout/moderator/somechannel/chat', 'somechannel'],
  ])('%s -> %s', (url, login) => expect(channelLoginFromUrl(url)).toBe(login));

  it.each([
    undefined, '', 'chrome://extensions', 'https://www.twitch.tv/',
    'https://www.twitch.tv/directory', 'https://www.twitch.tv/directory/all',
    'https://www.twitch.tv/settings/profile', 'https://www.twitch.tv/videos/123',
    'https://www.twitch.tv/popout', 'https://twitch.tv.evil.com/somechannel',
    'https://clips.twitch.tv/abc', 'https://dashboard.twitch.tv/u/somechannel',
    'https://www.twitch.tv/bad-name!', 'http://www.twitch.tv/somechannel',
    'https://www.twitch.tv/moderator/videos', 'https://www.twitch.tv/popout/moderator',
    'https://www.twitch.tv/popout/directory', 'https://www.twitch.tv/embed/settings',
    'https://www.twitch.tv/login', 'https://www.twitch.tv/signup', 'https://www.twitch.tv/activate',
    'https://www.twitch.tv/bits', 'https://www.twitch.tv/checkout', 'https://www.twitch.tv/messages',
    'https://www.twitch.tv/moderator', 'https://www.twitch.tv/embed',
    'https://www.twitch.tv/popout/popout', 'https://www.twitch.tv/embed/moderator',
  ])('%s -> null', (url) => expect(channelLoginFromUrl(url)).toBeNull());
});
