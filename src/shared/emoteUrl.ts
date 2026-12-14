export function emoteImageUrl(id: string, animated: boolean, theme: 'light' | 'dark'): string {
  return `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(id)}/${animated ? 'animated' : 'static'}/${theme}/2.0`;
}
