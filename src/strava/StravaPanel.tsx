import { useEffect, useState } from 'react';
import { StravaClient, UploadQueue, type Status } from './client';
export function StravaPanel({ queue, client }: { queue: UploadQueue; client: StravaClient }) {
  const [status, setStatus] = useState<Status>();
  const [message, setMessage] = useState('Optional local service is not connected.');
  async function refresh() { try { setStatus(await client.status()); setMessage(''); } catch { setStatus(undefined); setMessage('Start the optional local Strava service to connect.'); } }
  useEffect(() => {
    void refresh();
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [client]);
  async function connect() {
    // Open synchronously from the click to avoid popup blocking; never unload the trainer page.
    const authorization = window.open('about:blank', '_blank');
    if (!authorization) { setMessage('Allow a new tab for Strava authorization, then try again. Your trainer stays connected.'); return; }
    authorization.opener = null;
    try { authorization.location.replace(await client.authorize()); setMessage('Finish authorization in the new tab, then return here.'); }
    catch (error) { authorization.close(); setMessage(error instanceof Error ? error.message : 'Could not start Strava authorization.'); }
  }
  async function action(fn: () => Promise<void>) { try { await fn(); } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); } }
  return <section className="strava-panel connection-section" aria-label="Strava integration"><div className="eyebrow">OPTIONAL</div><h2>Strava integration</h2>
    <p role="status">{status?.connected ? 'Connected to Strava' : 'Not connected'}{message ? ` — ${message}` : ''}</p>
    <button className="secondary" onClick={() => void refresh()}>Check connection</button>{' '}
    {status?.connected ? <button className="secondary" onClick={() => void action(async () => { await client.disconnect(); queue.setAuto(false); await refresh(); })}>Disconnect</button>
      : <button className="secondary" onClick={() => void connect()}>Connect with Strava</button>}
    {!status?.connected && <details><summary>Trouble reconnecting?</summary>
      <p>“Limit of connected athletes exceeded” is a Strava app-capacity error. Check <a href="https://www.strava.com/settings/api" target="_blank" rel="noreferrer">API application settings</a> and the signed-in account. Single Player Mode allows only the app owner.</p>
      <p>If Disconnect succeeded but Strava still lists this app, revoke it in <a href="https://www.strava.com/settings/apps" target="_blank" rel="noreferrer">Strava My Apps</a>, then retry connecting. If the owner account remains blocked, contact Strava developer support. Local recordings and upload history are preserved.</p>
    </details>}
    <p><label><input type="checkbox" checked={queue.auto} onChange={e => queue.setAuto(e.target.checked)} /> Automatically upload to Strava</label></p>
    {status?.retryAt && status.retryAt > Date.now() && <p>Rate limited until {new Date(status.retryAt).toLocaleString()}.</p>}
    {queue.storageError && <p role="alert">{queue.storageError}</p>}
    <ul>{queue.items.filter(item => item.status !== 'deleted').map(item => <li key={item.id}>{item.name}: {item.status} {item.message}
      {!['complete', 'uncertain'].includes(item.status) && <button className="secondary" disabled={queue.isBusy(item.id)} onClick={() => void action(() => queue.retry(item.id))}>{item.status === 'processing' ? 'Check upload' : 'Upload / retry'}</button>}
    </li>)}</ul>
  </section>;
}
