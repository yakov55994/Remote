// Cloudflare Pages Function: מעביר בקשות מהשלט ל-API של Sensibo.
// הדפדפן פונה לאותו דומיין, ולכן אין תלות ב-CORS. המפתח מגיע בכותרת של כל
// בקשה, לא נשמר כאן ולא נרשם ללוג. רק הפעולות שהשלט צריך מותרות.

const ID = '([A-Za-z0-9_-]{1,64})';
const PODS_FIELDS = 'id,room,acState,measurements,connectionStatus,remoteCapabilities,temperatureUnit,timer,productModel';

const ROUTES = [
  { method: 'GET', re: /^pods$/, to: () => `/api/v2/users/me/pods?fields=${PODS_FIELDS}` },
  { method: 'POST', re: new RegExp(`^pods/${ID}/state$`), to: (id) => `/api/v2/pods/${id}/acStates` },
  { method: 'PUT', re: new RegExp(`^pods/${ID}/timer$`), to: (id) => `/api/v1/pods/${id}/timer/` },
  { method: 'DELETE', re: new RegExp(`^pods/${ID}/timer$`), to: (id) => `/api/v1/pods/${id}/timer/` },
];

const reply = (status, body) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

export async function onRequest({ request, params }) {
  const path = [].concat(params.path || []).join('/');
  const key = (request.headers.get('X-Api-Key') || '').trim();
  if (!key) return reply(401, { error: 'missing_key' });

  const route = ROUTES.find((r) => r.method === request.method && r.re.test(path));
  if (!route) return reply(404, { error: 'unknown_route' });

  const url = new URL('https://home.sensibo.com' + route.to(path.match(route.re)[1]));
  const headers = { Accept: 'application/json', 'X-Api-Key': key };
  // ב-v1 (טיימר) המפתח מועבר כפרמטר, כמו בספריית pysensibo.
  if (url.pathname.startsWith('/api/v1/')) url.searchParams.set('apiKey', key);

  const init = { method: request.method, headers, signal: AbortSignal.timeout(25000) };
  if (request.method === 'POST' || request.method === 'PUT') {
    headers['Content-Type'] = 'application/json';
    init.body = await request.text();
  }

  let upstream;
  let text;
  try {
    upstream = await fetch(url, init);
    text = await upstream.text();
  } catch {
    return reply(504, { error: 'sensibo_unreachable' });
  }
  try {
    JSON.parse(text);
  } catch {
    return reply(upstream.ok ? 502 : upstream.status, { error: 'bad_upstream_response' });
  }
  return reply(upstream.status, text);
}
