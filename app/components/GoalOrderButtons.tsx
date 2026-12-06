type GoalOrderButtonsProps = {
  index: number;
  count: number;
  disabled?: boolean;
  onMove: (direction: -1 | 1) => void;
  onRemove?: () => void;
};

export function GoalOrderButtons({ index, count, disabled, onMove, onRemove }: GoalOrderButtonsProps) {
  const label = `lance ${index + 1}`;
  return <div className="goal-order-buttons">
    {count > 1 && <>
      <button type="button" className="ghost goal-order-move" aria-label={`Subir ${label}`} disabled={disabled || index === 0}
        title="Subir" onClick={() => onMove(-1)}>↑</button>
      <button type="button" className="ghost goal-order-move" aria-label={`Descer ${label}`} disabled={disabled || index === count - 1}
        title="Descer" onClick={() => onMove(1)}>↓</button>
    </>}
    {onRemove && <button type="button" className="ghost goal-order-remove" aria-label={`Remover ${label}`} disabled={disabled}
      title="Remover" onClick={onRemove}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6m4-6v6"/>
      </svg>
    </button>}
  </div>;
}
