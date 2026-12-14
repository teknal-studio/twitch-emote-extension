import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import { EmoteGrid } from '../src/popup/EmoteGrid';
import type { Emote, EmoteList } from '../src/shared/types';

const emote = (id: string, name: string, ownerId = '0', type = 'globals'): Emote =>
  ({ id, name, type, ownerId, formats: ['static'], themes: ['dark'], scales: ['2.0'] });
const listOf = (emotes: Emote[], owners: Record<string, string> = {}): EmoteList =>
  ({ emotes, owners, template: '', fetchedAt: 0 });

const groupNames = () => screen.getAllByRole('group').map(g => g.getAttribute('aria-label'));
const namesIn = (group: string) =>
  within(screen.getByRole('group', { name: group })).getAllByRole('button').map(b => b.getAttribute('title'));
const emoteButtons = () => screen.getAllByRole('group').flatMap(g => within(g).getAllByRole('button'));

afterEach(cleanup);

describe('EmoteGrid', () => {
  it('groups: "Global" first, then one group per owner by display name A-Z, then "Other"', () => {
    const list = listOf([
      emote('1', 'zedHype', 'b2', 'subscriptions'),
      emote('2', 'Kappa'),
      emote('3', 'alphaWave', 'b1', 'subscriptions'),
      emote('4', 'mystery', 'b9', 'subscriptions'),
      emote('5', 'LUL', '', 'smilies'),
      emote('6', 'alphaHi', 'b1', 'subscriptions'),
      emote('7', 'turboFace', 'b3', 'globals'),
    ], { b1: 'alpha', b2: 'Zed' });
    render(<EmoteGrid list={list} theme="dark" onPick={() => {}} />);
    // A-Z ignoring case: "alpha" before "Zed".
    expect(groupNames()).toEqual(['Global', 'alpha', 'Zed', 'Other']);
    expect(screen.getAllByRole('heading').map(h => h.textContent)).toEqual(['Global', 'alpha', 'Zed', 'Other']);
    expect(namesIn('Global')).toEqual(['Kappa', 'LUL', 'turboFace']);
    expect(namesIn('alpha')).toEqual(['alphaWave', 'alphaHi']);
    expect(namesIn('Zed')).toEqual(['zedHype']);
    // "Other" holds emotes whose owner has no display name.
    expect(namesIn('Other')).toEqual(['mystery']);
  });

  it('empty groups are not rendered', () => {
    render(<EmoteGrid list={listOf([emote('1', 'alphaWave', 'b1', 'subscriptions')], { b1: 'alpha' })}
      theme="dark" onPick={() => {}} />);
    expect(groupNames()).toEqual(['alpha']);
  });

  it('follower emotes for the current channel appear under that channel name', () => {
    const list = listOf([emote('1', 'Kappa'), emote('9', 'chanFollow', 'b42', 'follower')], { b42: 'SomeChannel' });
    render(<EmoteGrid list={list} theme="dark" onPick={() => {}} />);
    expect(groupNames()).toEqual(['Global', 'SomeChannel']);
    expect(namesIn('SomeChannel')).toEqual(['chanFollow']);
  });

  it('search filters by case-insensitive substring of the emote name across groups', () => {
    const list = listOf([
      emote('1', 'Kappa'), emote('2', 'LUL'), emote('3', 'myKAPow', 'b1', 'subscriptions'),
      emote('4', 'alphaWave', 'b1', 'subscriptions'), emote('5', 'zedNope', 'b2', 'subscriptions'),
    ], { b1: 'alpha', b2: 'Zed' });
    render(<EmoteGrid list={list} theme="dark" onPick={() => {}} />);
    fireEvent.input(screen.getByPlaceholderText('Search your emotes'), { target: { value: 'kap' } });
    expect(groupNames()).toEqual(['Global', 'alpha']);
    expect(namesIn('Global')).toEqual(['Kappa']);
    expect(namesIn('alpha')).toEqual(['myKAPow']);
  });

  it('a search with no matches says so', () => {
    render(<EmoteGrid list={listOf([emote('1', 'Kappa')])} theme="dark" onPick={() => {}} />);
    fireEvent.input(screen.getByPlaceholderText('Search your emotes'), { target: { value: 'zzz' } });
    expect(screen.queryAllByRole('group')).toHaveLength(0);
    expect(screen.getByText('No emotes match "zzz"')).toBeTruthy();
  });

  it('clicking an emote calls onPick with its exact name', () => {
    const onPick = vi.fn();
    render(<EmoteGrid list={listOf([emote('25', 'Kappa'), emote('26', 'kappa')])} theme="dark" onPick={onPick} />);
    fireEvent.click(screen.getByRole('button', { name: 'kappa' }));
    expect(onPick).toHaveBeenCalledWith('kappa');
    fireEvent.click(screen.getByRole('button', { name: 'Kappa' }));
    expect(onPick).toHaveBeenLastCalledWith('Kappa');
  });

  it('emote buttons have the name as title, the image as alt, and load lazily', () => {
    render(<EmoteGrid list={listOf([emote('25', 'Kappa')])} theme="light" onPick={() => {}} />);
    const button = screen.getByRole('button', { name: 'Kappa' });
    expect(button.getAttribute('title')).toBe('Kappa');
    const img = within(button).getByAltText('Kappa');
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.getAttribute('src')).toBe('https://static-cdn.jtvnw.net/emoticons/v2/25/static/light/2.0');
  });

  it('renders at most 200 emotes until "Show more" is clicked', () => {
    const emotes = Array.from({ length: 450 }, (_, i) => emote(`g${i}`, `e${i}`));
    render(<EmoteGrid list={listOf(emotes)} theme="dark" onPick={() => {}} />);
    expect(emoteButtons()).toHaveLength(200);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(emoteButtons()).toHaveLength(400);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(emoteButtons()).toHaveLength(450);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('the cap spans groups in display order, and a new search resets it', () => {
    const emotes = [
      ...Array.from({ length: 150 }, (_, i) => emote(`s${i}`, `sub${i}`, 'b1', 'subscriptions')),
      ...Array.from({ length: 150 }, (_, i) => emote(`g${i}`, `glob${i}`)),
    ];
    render(<EmoteGrid list={listOf(emotes, { b1: 'alpha' })} theme="dark" onPick={() => {}} />);
    expect(namesIn('Global')).toHaveLength(150);
    expect(namesIn('alpha')).toHaveLength(50);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(emoteButtons()).toHaveLength(300);
    fireEvent.input(screen.getByPlaceholderText('Search your emotes'), { target: { value: 'b' } });
    // "b" matches all 300 (sub…, glob…): the cap is back to 200.
    expect(emoteButtons()).toHaveLength(200);
  });
});
