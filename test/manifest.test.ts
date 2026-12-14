import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCOPES } from '../src/config';

const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8'));
const popupHtml = readFileSync('popup.html', 'utf8');

// What the extension may ask of Chrome and Twitch. A change here must be a decision, not a side effect.
describe('manifest', () => {
  it('asks for exactly the four Chrome permissions in the design', () => {
    expect([...manifest.permissions].sort()).toEqual(['activeTab', 'alarms', 'identity', 'storage']);
    expect(manifest.optional_permissions).toBeUndefined();
  });

  it('can reach only Twitch API and login hosts', () => {
    expect([...manifest.host_permissions].sort()).toEqual(['https://api.twitch.tv/*', 'https://id.twitch.tv/*']);
    expect(manifest.optional_host_permissions).toBeUndefined();
  });

  it('never runs on or exposes files to web pages', () => {
    expect(manifest.content_scripts).toBeUndefined();
    expect(manifest.web_accessible_resources).toBeUndefined();
    expect(manifest.externally_connectable).toBeUndefined();
  });

  it('is Manifest V3 with a module worker and the popup as its only page', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.background).toEqual({ service_worker: 'background.js', type: 'module' });
    expect(manifest.action.default_popup).toBe('popup.html');
    expect(Object.keys(manifest.action).sort()).toEqual(['default_icon', 'default_popup']);
    expect(manifest.content_security_policy).toBeUndefined();
  });

  it('ships a square PNG of the stated size for every icon it names', () => {
    expect(Object.keys(manifest.icons)).toEqual(['16', '32', '48', '128']);
    expect(Object.keys(manifest.action.default_icon)).toEqual(['16', '32']);
    const named = { ...manifest.icons, ...manifest.action.default_icon };
    for (const [size, path] of Object.entries(named)) {
      expect(path).toBe(`icons/icon-${size}.png`);
      const file = readFileSync(`public/${path}`);
      expect(file.subarray(1, 4).toString('ascii')).toBe('PNG');
      expect(file.readUInt32BE(16)).toBe(Number(size));
      expect(file.readUInt32BE(20)).toBe(Number(size));
    }
  });

  it('pins the extension ID and states the Chrome version the login relies on', () => {
    expect(typeof manifest.key).toBe('string');
    expect(manifest.key.length).toBeGreaterThan(300);
    expect(manifest.minimum_chrome_version).toBe('116');
  });

  it('requests exactly the two Twitch scopes', () => {
    expect([...SCOPES].sort()).toEqual(['user:read:emotes', 'user:write:chat']);
  });
});

describe('popup page', () => {
  it('loads no script, style or font from another origin', () => {
    expect(popupHtml).not.toMatch(/(?:src|href)\s*=\s*["'](?:https?:)?\/\//i);
    expect(popupHtml).not.toMatch(/<script(?![^>]*\bsrc=)/i);
  });
});
