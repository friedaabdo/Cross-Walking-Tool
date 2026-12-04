import { MATCH_THRESHOLD } from "../utils/matchScore";
import "./MatchProgress.css";

// Progress bar for the weighted match score, with a marker at the match threshold (70%).
function MatchProgress({ score }) {
  const percent = Math.round(score * 100);
  const thresholdPercent = Math.round(MATCH_THRESHOLD * 100);
  const reached = score >= MATCH_THRESHOLD;

  return (
    <div className={`match-progress${reached ? " is-reached" : ""}`}>
      <div className="match-progress-label">
        <span>
          Weighted match: <strong>{percent}%</strong>
        </span>
        <span className="match-progress-status">
          {reached ? `Reached the ${thresholdPercent}% match threshold` : `${thresholdPercent}% needed for a match`}
        </span>
      </div>
      <div
        className="match-progress-track"
        role="progressbar"
        aria-label="Weighted match"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}%, ${reached ? "match threshold reached" : `${thresholdPercent}% needed`}`}
      >
        <div className="match-progress-fill" style={{ width: `${Math.min(100, percent)}%` }} />
        <div className="match-progress-threshold" style={{ left: `${thresholdPercent}%` }} title={`${thresholdPercent}% match threshold`} />
      </div>
    </div>
  );
}

export default MatchProgress;
