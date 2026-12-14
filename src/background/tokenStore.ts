export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  userId: string;
  login: string;
}

const KEY = 'tokens';

// Tokens live only in chrome.storage.local, never in sync.
export async function loadTokens(): Promise<Tokens | null> {
  const stored = await chrome.storage.local.get(KEY);
  return (stored[KEY] as Tokens | undefined) ?? null;
}

export async function saveTokens(t: Tokens): Promise<void> {
  await chrome.storage.local.set({ [KEY]: t });
}

export async function clearTokens(): Promise<void> {
  await chrome.storage.local.remove(KEY);
}
