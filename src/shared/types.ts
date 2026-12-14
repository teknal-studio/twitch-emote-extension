export interface Emote { id: string; name: string; type: string; ownerId: string;
  formats: string[]; themes: string[]; scales: string[]; }
export interface EmoteList { emotes: Emote[]; owners: Record<string, string>;
  template: string; fetchedAt: number; }
export interface EmoteRef { name: string; id: string; animated: boolean; }
export interface Combo { id: string; name?: string; text: string; emotes: EmoteRef[];
  createdAt: number; updatedAt: number; }
export type Segment =
  | { kind: 'emote'; name: string; id: string; animated: boolean; missing: boolean }
  | { kind: 'text'; text: string };
export type Session = { status: 'loggedOut' }
  | { status: 'loggedIn'; userId: string; login: string };
export interface Channel { login: string; id: string; displayName: string; }
export type SendResult = { ok: true } | { ok: false; reason: string };
