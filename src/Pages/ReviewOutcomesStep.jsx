import OutcomeCard from "../Components/OutcomeCard.jsx";
import { WeightLegend } from "../Components/WeightControl.jsx";
import "./CreateWizard.css";

function ReviewOutcomesStep({
  formData,
  setFormData,
  onBack,
  onNext,
  outcomeLinks,
}) {
  const outcomes = Array.isArray(formData?.outcomes) && formData.outcomes.length > 0
    ? formData.outcomes
    : [];

  const handleWeightChange = (index, weight) => {
    setFormData((prev) => ({
      ...prev,
      outcomes: (prev.outcomes ?? []).map((outcome, i) => (i === index ? { ...outcome, weight } : outcome)),
    }));
  };

  return (
    <div id="review-outcomes" className="wizard-shell review-panel">
      <div className="wizard-header">
        <h3>How does everything look?</h3>
        <p className="wizard-subtitle">Review the parsed outcomes before continuing.</p>
      </div>

      <div className="review-summary">
        <p>{outcomes.length} outcome section{outcomes.length === 1 ? "" : "s"} ready to continue.</p>
        <p>Use + and − to mark how important each outcome is. Important outcomes count more toward the match score.</p>
      </div>

      <WeightLegend />

      <div className="review-card-wrap">
        <OutcomeCard
          outcomes={outcomes}
          outcomeLinks={outcomeLinks}
          onWeightChange={handleWeightChange}
        />
      </div>

      <div className="wizard-actions">
        <button type="button" className="wizard-button secondary" onClick={onBack}>
          Back
        </button>
        <button type="button" className="wizard-button" onClick={onNext}>
          Continue
        </button>
      </div>
    </div>
  );
}

export default ReviewOutcomesStep;