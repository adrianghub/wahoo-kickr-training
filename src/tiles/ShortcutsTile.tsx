export const ShortcutsTile = () => {
  return (
    <section className="panel click-controls">
      <span><kbd>↑</kbd> Increase target by 5 W</span>
      <span><kbd>↓</kbd> Decrease target by 5 W</span>
      <span><kbd>Space</kbd> Pause / resume</span>
      <span><kbd>Z</kbd> Toggle Zen view</span>
      <span><kbd>N</kbd> Skip to next step</span>
      <span><kbd>Esc</kbd> Stop session</span>
    </section>
  );
}