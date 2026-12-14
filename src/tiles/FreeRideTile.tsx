interface FreeRideTileProps {
  connected: boolean;
  onStart(): void;
  onJustRide(): void;
}

export function FreeRideTile({ connected, onStart, onJustRide }: FreeRideTileProps) {
  return (
    <section id="free-ride" className="section">
      <h2>Free ride</h2>
      <div className="panel builder">
        <p className="template-preview-description">Adjust resistance as you ride. Choose Just ride to test your trainer and buttons without recording.</p>
        <div className="session-review-actions">
          <button className="primary" disabled={!connected} onClick={onJustRide}>Just ride</button>
          <button className="secondary" disabled={!connected} onClick={onStart}>Record free ride</button>
        </div>
        {!connected && <span className="status">Connect your trainer to start.</span>}
      </div>
    </section>
  );
}
