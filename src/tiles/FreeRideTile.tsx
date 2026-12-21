interface FreeRideTileProps {
  connected: boolean;
  onStart(): void;
  onJustRide(): void;
}

export function FreeRideTile({ connected, onStart, onJustRide }: FreeRideTileProps) {
  return (
    <section id="free-ride" className="quick-ride">
      <svg className="ride-profile" viewBox="0 0 520 200" preserveAspectRatio="none" fill="none" aria-hidden="true">
        {Array.from({ length: 16 }, (_, i) => (
          <path key={i} d={`M0 180 Q100 ${172+i*3} 180 ${125+i*5} T295 ${100+i*4} C380 ${136+i*4} 400 ${-30+i*9} 530 ${35+i*8}`} />
        ))}
      </svg>
      <h2>Free ride</h2>
      <p>20 gears · Start in gear 8</p>
      <div className="quick-actions">
        <button className="primary" disabled={!connected} onClick={onJustRide}>Just ride</button>
        <button className="secondary" disabled={!connected} onClick={onStart}>Record free ride</button>
      </div>
      <small>{connected ? 'Just ride starts without recording.' : 'Connect your KICKR to ride.'}</small>
    </section>
  );
}
