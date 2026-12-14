import { mkdir, readFile, open, rename, chmod } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import { join } from 'node:path';

export class ServiceError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export async function createService({ directory, clientId, clientSecret, redirectUri, fetcher = fetch, now = Date.now }) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  const path = join(directory, 'state.json');
  let state;
  try { state = JSON.parse(await readFile(path, 'utf8')); await chmod(path, 0o600); }
  catch (e) { if (e.code !== 'ENOENT') throw e; state = { tokens: null, uploads: {}, oauth: null }; }
  async function save() {
    const temp = `${path}.${randomBytes(8).toString('hex')}`;
    const file = await open(temp, 'wx', 0o600);
    try { await file.writeFile(JSON.stringify(state)); await file.sync(); } finally { await file.close(); }
    await rename(temp, path);
    const parent = await open(directory, 'r');
    try { await parent.sync(); } finally { await parent.close(); }
  }
  // One queue serializes refresh token rotation, submissions and persistence.
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn); queue = next.catch(() => {}); return next; };
  const publicUpload = u => ({ ...u });
  async function request(url, options, emptyResponse = false) {
    let response;
    try { response = await fetcher(url, { ...options, signal: AbortSignal.timeout(20000) }); }
    catch { throw new ServiceError('Network error; preserve pending activity.', 503); }
    if (response.status === 429) {
      state.retryAt = Math.max(now() + 60000, Math.ceil(now() / 900000) * 900000);
      // Conservatively honor daily quota as well as the short window.
      for (const key of ['x-ratelimit', 'x-readratelimit']) {
        const limit = response.headers.get(`${key}-limit`)?.split(',').map(Number);
        const usage = response.headers.get(`${key}-usage`)?.split(',').map(Number);
        if (limit && usage && usage[1] >= limit[1]) state.retryAt = Math.ceil(now() / 86400000) * 86400000;
      }
      const seconds = Number(response.headers.get('retry-after'));
      if (seconds > 0) state.retryAt = Math.max(state.retryAt, now() + seconds * 1000);
      await save(); throw new ServiceError('Strava rate limit; retry after the displayed time.', 429);
    }
    if (!response.ok) throw new ServiceError(response.status === 401 ? 'Reconnect to Strava.' : `Strava request failed (${response.status}).`, response.status);
    return emptyResponse ? undefined : response.json();
  }
  function rateCheck() { if (state.retryAt > now()) throw new ServiceError('Strava rate limit; wait before retrying.', 429); }
  async function token(grant) {
    rateCheck();
    const result = await request('https://www.strava.com/oauth/token', { method: 'POST', body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...grant }) });
    if (!result.access_token || !result.refresh_token || !result.expires_at) throw new ServiceError('Invalid token response.', 502);
    state.tokens = { access_token: result.access_token, refresh_token: result.refresh_token, expires_at: result.expires_at, athleteId: result.athlete?.id ?? state.tokens?.athleteId };
    await save();
  }
  async function access() {
    rateCheck();
    if (!state.tokens) throw new ServiceError('Connect to Strava first.', 401);
    if (state.tokens.expires_at * 1000 < now() + 3600000) await token({ grant_type: 'refresh_token', refresh_token: state.tokens.refresh_token });
    return state.tokens.access_token;
  }
  for (const u of Object.values(state.uploads)) if (u.status === 'submitting') { u.status = 'uncertain'; u.message = 'Submission interrupted. Check Strava before taking further action; automatic retry disabled.'; }
  await save();
  return {
    status: () => ({ connected: !!state.tokens, retryAt: state.retryAt || null, uploads: Object.values(state.uploads).map(publicUpload) }),
    authorize: () => serial(async () => {
      if (!clientId || !clientSecret) throw new ServiceError('Configure the local backend client ID and secret.', 503);
      state.oauth = { value: randomBytes(32).toString('hex'), expires: now() + 600000 }; await save();
      return 'https://www.strava.com/oauth/authorize?' + new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', approval_prompt: 'force', scope: 'activity:write', state: state.oauth.value });
    }),
    callback: params => serial(async () => {
      if (!state.oauth || state.oauth.expires < now() || params.get('state') !== state.oauth.value) throw new ServiceError('Invalid or expired OAuth state.', 403);
      state.oauth = null; await save();
      if (params.get('error') || !params.get('code') || !params.get('scope')?.split(',').includes('activity:write')) throw new ServiceError('Authorization declined or activity:write permission missing.');
      try { await token({ grant_type: 'authorization_code', code: params.get('code') }); }
      catch (e) {
        if (e.status === 403) throw new ServiceError('Strava rejected authorization (403). Check the app’s connected-athlete capacity and confirm you are signing in as its owner in Single Player Mode. Existing local workouts and upload history are unchanged.', 403);
        throw e;
      }
    }),
    disconnect: () => serial(async () => {
      // Revoke directly with the refresh token: no token refresh or upload quota check is needed.
      // The current endpoint is idempotent and returns HTTP 200 with an empty body.
      if (state.tokens) {
        if (!clientId || !clientSecret) throw new ServiceError('Configure the local client ID and secret to revoke Strava access. Credentials retained; retry Disconnect.', 503);
        try {
          await request('https://www.strava.com/oauth/revoke', {
            method: 'POST',
            headers: { Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}` },
            body: new URLSearchParams({ token: state.tokens.refresh_token, token_type_hint: 'refresh_token' })
          }, true);
        } catch (e) {
          throw new ServiceError(`Strava revocation was not confirmed${e.status ? ` (HTTP ${e.status})` : ''}. Credentials retained; retry Disconnect. Workouts and upload history are unchanged.`, e.status || 503);
        }
      }
      const previousTokens = state.tokens, previousOAuth = state.oauth;
      state.tokens = null; state.oauth = null;
      try { await save(); }
      catch {
        state.tokens = previousTokens; state.oauth = previousOAuth;
        throw new ServiceError('Strava access was revoked, but local cleanup failed. Retry Disconnect to finish safely. Workouts and upload history are unchanged.', 503);
      }
    }),
    upload: (id, bytes, retryFailed = false, meta = {}) => serial(async () => {
      if (!/^[a-zA-Z0-9-]{1,100}$/.test(id)) throw new ServiceError('Invalid session ID.');
      if (bytes.length < 14 || bytes.subarray(8,12).toString() !== '.FIT') throw new ServiceError('A FIT activity is required.');
      const hash = createHash('sha256').update(bytes).digest('hex');
      const existing = state.uploads[id] || Object.values(state.uploads).find(u => u.hash === hash);
      if (state.uploads[id] && state.uploads[id].hash !== hash) throw new ServiceError('Session ID already has different FIT content.', 409);
      if (existing?.athleteId && state.tokens && existing.athleteId !== state.tokens.athleteId) throw new ServiceError('Pending upload belongs to another Strava athlete.', 409);
      if (existing && existing.status !== 'retryable' && !(retryFailed && existing.status === 'failed' && !existing.activityId)) return publicUpload(existing);
      const bearer = await access();
      const u = { id: existing?.id || id, hash, athleteId: state.tokens.athleteId, status: 'submitting', updatedAt: now() };
      if (existing?.athleteId && existing.athleteId !== u.athleteId) throw new ServiceError('Pending upload belongs to another Strava athlete.', 409);
      state.uploads[u.id] = u; await save();
      const body = new FormData(); body.set('file', new Blob([bytes]), `${id}.fit`); body.set('data_type', 'fit'); body.set('external_id', `${id}.fit`);
      if (meta.name) body.set('name', String(meta.name).slice(0, 255));
      if (meta.description) body.set('description', String(meta.description).slice(0, 3000));
      try {
        const result = await request('https://www.strava.com/api/v3/uploads', { method: 'POST', headers: { Authorization: `Bearer ${bearer}` }, body });
        u.uploadId = result.id_str || (Number.isSafeInteger(result.id) ? String(result.id) : null);
        u.activityId = result.activity_id || null;
        u.status = result.error ? 'failed' : result.activity_id ? 'complete' : u.uploadId ? 'processing' : 'uncertain';
        u.message = result.error ? String(result.error) : undefined;
      } catch (e) {
        u.status = [401, 429].includes(e.status) ? 'retryable' : [400, 403, 404, 413, 415, 422].includes(e.status) ? 'failed' : 'uncertain'; u.message = e.message;
      }
      await save(); return publicUpload(u);
    }),
    poll: id => serial(async () => {
      const u = state.uploads[id]; if (!u) throw new ServiceError('Upload not found.', 404);
      if (u.status !== 'processing') return publicUpload(u);
      if (u.polledAt && now() - u.polledAt < 2000) return publicUpload(u);
      const bearer = await access();
      if (u.athleteId !== state.tokens.athleteId) throw new ServiceError('Reconnect the original Strava athlete.', 409);
      u.polledAt = now(); await save();
      const result = await request(`https://www.strava.com/api/v3/uploads/${encodeURIComponent(u.uploadId)}`, { headers: { Authorization: `Bearer ${bearer}` } });
      u.activityId = result.activity_id || null;
      u.status = result.error ? 'failed' : result.activity_id ? 'complete' : 'processing';
      u.message = result.error ? String(result.error) : undefined; await save(); return publicUpload(u);
    })
  };
}
