import { useEffect, useRef, useState, type ReactNode } from 'react';
import { HeartRateMonitor, Trainer } from '../connections/ftms/shared';

export interface ConnectTrainerPopUpData {
  trainer: Trainer;
  heartRate: number | null;
  heartRateConnected: boolean;
  heartRateMonitor: HeartRateMonitor;
  onClose: () => void;
  children?: ReactNode;
}

export const ConnectTrainerPopUp = ({
  trainer,
  heartRate,
  heartRateConnected,
  heartRateMonitor,
  onClose,
  children
}: ConnectTrainerPopUpData) => {
  const [trainerConnecting, setTrainerConnecting] = useState(false);
  const [heartRateConnecting, setHeartRateConnecting] = useState(false);
  const [error, setError] = useState('');

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function connectTrainer() {
    setTrainerConnecting(true);
    setError('');
    try {
      await trainer.connect();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not connect to the trainer.');
    } finally {
      setTrainerConnecting(false);
    }
  }

  async function connectHeartRate() {
    setHeartRateConnecting(true);
    setError('');
    try {
      await heartRateMonitor.connect();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not connect to HeartCast.');
    } finally {
      setHeartRateConnecting(false);
    }
  }

  return (
    <dialog ref={dialog} className="connect-dialog-overlay" aria-labelledby="connections-title"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); onClose(); }}>
      <div className="connect-dialog-content">
        <h1 id="connections-title">Connections</h1>
        <section className="connection-section device-row">
          <div>
            <h2>KICKR trainer</h2>
            <span className={`connection-status ${trainer.connected ? 'is-connected' : ''}`}>
              <i />{trainer.connected ? 'Connected' : trainerConnecting ? 'Connecting…' : 'Required to ride'}
            </span>
          </div>
          {!trainer.connected && <button className="primary" onClick={connectTrainer} disabled={trainerConnecting}>
            {trainerConnecting ? 'Connecting…' : 'Connect KICKR'}
          </button>}
        </section>
        <section className="connection-section device-row">
          <div>
            <h2>Heart-rate monitor</h2>
            <span className={`connection-status ${heartRateConnected ? 'is-connected' : ''}`}>
              <i />{heartRateConnected ? `${heartRateMonitor.isMock ? 'Mock HR' : 'HeartCast'} · ${heartRate ?? 'Waiting for reading'}${heartRate !== null ? ' BPM' : ''}` : 'Optional · HeartCast'}
            </span>
          </div>
          <button className="secondary" aria-label={heartRateConnected ? 'Disconnect heart-rate monitor' : 'Connect heart-rate monitor'}
            disabled={heartRateConnecting} onClick={heartRateConnected ? () => heartRateMonitor.disconnect() : connectHeartRate}>
            {heartRateConnected ? 'Disconnect' : heartRateConnecting ? 'Connecting…' : 'Connect'}
          </button>
        </section>
        {children}
        {error ? <p className="connection-error" role="alert">{error}</p> : null}

        <div className="connection-footer">
          <button className={trainer.connected ? "primary" : "secondary"} onClick={onClose}>Done</button>
        </div>
      </div>
    </dialog>
  );
};
