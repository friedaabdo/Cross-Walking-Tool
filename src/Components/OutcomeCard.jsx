import "./OutcomeCard.css";
import "./OutcomeRich.css";

function OutcomeCard({ outcomes }) {
return (
  <div className="card-container">
    {outcomes.map((outcome, outcomeIndex) => (
      <div key={`outcome-${outcomeIndex}`} className="outcome-card">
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
    ))}
  </div>
);
}

export default OutcomeCard;
