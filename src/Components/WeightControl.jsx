import { MAX_WEIGHT, MIN_WEIGHT, WEIGHT_LABELS, clampWeight, weightClassName } from "../utils/matchScore";
import "./WeightControl.css";

// The importance of one outcome. With onChange: + and - buttons (the card's border color shows the level).
// Without onChange: nothing visible, only the level for screen readers (the border color shows it to everyone else).
function WeightControl({ weight = 0, onChange, outcomeLabel = "this outcome" }) {
  const level = clampWeight(weight);
  const label = WEIGHT_LABELS[level];

  if (!onChange) {
    return <span className="visually-hidden">Importance: {label}.</span>;
  }

  return (
    <div className="weight-control" role="group" aria-label={`Importance of ${outcomeLabel}`}>
      <button
        type="button"
        className="weight-button"
        onClick={() => onChange(level + 1)}
        disabled={level >= MAX_WEIGHT}
        aria-label={`Make ${outcomeLabel} more important`}
        title={`More important (now: ${label})`}
      >
        +
      </button>
      <span className="visually-hidden" aria-live="polite">
        Importance: {label}
      </span>
      <button
        type="button"
        className="weight-button"
        onClick={() => onChange(level - 1)}
        disabled={level <= MIN_WEIGHT}
        aria-label={`Make ${outcomeLabel} less important`}
        title={`Less important (now: ${label})`}
      >
        −
      </button>
    </div>
  );
}

// The five border colors and what they mean.
export function WeightLegend() {
  return (
    <ul className="weight-legend" aria-label="Card border colors show importance">
      {[2, 1, 0, -1, -2].map((level) => (
        <li key={level} className="weight-legend-item">
          <span className={`weight-legend-swatch ${weightClassName(level)}`} aria-hidden="true" />
          {WEIGHT_LABELS[level]}
        </li>
      ))}
    </ul>
  );
}

export default WeightControl;
