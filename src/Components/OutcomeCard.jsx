import WeightControl from "./WeightControl.jsx";
import { weightClassName } from "../utils/matchScore";
import "./OutcomeCard.css";
import "./OutcomeRich.css";

// The outcome cards on the review step. Each card's border color shows its importance; with onWeightChange,
// + and - buttons on the left side change it.
function OutcomeCard({ outcomes, onWeightChange }) {
return (
  <div className="card-container">
    {outcomes.map((outcome, outcomeIndex) => (
      <div key={`outcome-${outcomeIndex}`} className={`outcome-card ${weightClassName(outcome.weight)}`}>
        {onWeightChange ? (
          <WeightControl
            weight={outcome.weight ?? 0}
            onChange={(weight) => onWeightChange(outcomeIndex, weight)}
            outcomeLabel={`outcome ${outcomeIndex + 1}`}
          />
        ) : null}

        <div className="outcome-card-body">
          {/* Render header if present */}
          {outcome.header && (
            <strong className="outcome-header">{outcome.header}</strong>
          )}

          {/* Render lines */}
          {outcome.lines.map((line, lineIndex) => {
            const isBullet = line.trim().startsWith('-');
            const text = isBullet ? line.trim().replace(/^-\s*/, '') : line;
            const key = `line-${outcomeIndex}-${lineIndex}`;

            return isBullet ? (
              <ul key={key} className="outcome-bullet-list">
                <li>{text}</li>
              </ul>
            ) : (
              <p key={key} className="outcome-text">
                {text}
              </p>
            );
          })}
        </div>
      </div>
    ))}
  </div>
);
}

export default OutcomeCard;
