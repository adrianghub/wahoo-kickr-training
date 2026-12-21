export const ShortcutsTile = ({ freeRide = false }) => {
  return (
    <section className="panel click-controls">
      <span><kbd>↑</kbd> <kbd>↓</kbd> {freeRide ? "Shift one gear" : "Target ±5 W"}</span>
      <span><kbd>Space</kbd> Pause / resume</span>
      <span><kbd>Z</kbd> Zen</span>
      {!freeRide && <span><kbd>N</kbd> Skip interval</span>}
      <span><kbd>Esc</kbd> Stop session</span>
    </section>
  );
}