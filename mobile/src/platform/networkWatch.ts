/** What iOS says of the network → the page's events: `online` also when another network took over (Wi-Fi to cellular — the old connection is dead). */
export function networkWatch(tell: (type: 'online' | 'offline') => void) {
  let was: string | undefined;
  return (s: { type?: string; isConnected?: boolean }) => {
    const now = s.isConnected ? (s.type ?? 'on') : '';
    if (now === was) return;
    was = now;
    tell(now ? 'online' : 'offline');
  };
}
