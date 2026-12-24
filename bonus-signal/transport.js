import config from './game-config.js';
let realtime;
const cloud = config.mode === 'supabase' && /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(config.url || '') && /^sb_publishable_/.test(config.key || '');
const local = config.mode === 'local' && ['127.0.0.1','localhost'].includes(location.hostname);
export const configured = cloud || local;
export async function rpc(payload) {
  if (!configured) throw new Error('not_configured');
  const endpoint = local ? '/api/signal' : `${config.url}/rest/v1/rpc/signal_room`;
  const response = await fetch(endpoint, {
    method:'POST', cache:'no-store', credentials:'omit',
    headers:{ 'Content-Type':'application/json', ...(cloud ? { apikey:config.key } : {}) },
    body:JSON.stringify(payload), signal:AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error('network');
  return response.json();
}
export async function subscribe(topic, pulse, status) {
  if (!configured || !/^[a-f0-9-]{36}$/.test(topic)) return () => {};
  if (local) {
    const events = new EventSource(`/api/signal/events/${encodeURIComponent(topic)}`);
    events.onmessage = pulse;
    events.onopen = () => status(true);
    events.onerror = () => status(false);
    return () => events.close();
  }
  const { RealtimeClient } = await import('./realtime.js');
  realtime ||= new RealtimeClient(`${config.url.replace('https:','wss:')}/realtime/v1`, { params:{ apikey:config.key } });
  // Broadcasts are empty wake signals only. No data from the socket is applied to game state.
  const channel = realtime.channel(`signal:${topic}`, { config:{ private:false } });
  channel.on('broadcast',{ event:'changed' },pulse).subscribe(value => status(value === 'SUBSCRIBED'));
  return () => { void realtime.removeChannel(channel); };
}
