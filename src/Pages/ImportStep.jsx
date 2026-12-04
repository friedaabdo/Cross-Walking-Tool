import { useState } from "react";

import InputLine from "../Components/InputLine.jsx";
import LoadingAnimation from "../Components/LoadingAnimation.jsx";
import { agentResultToUpdates } from "../utils/agentImport";
import { extractSyllabusText, handleFileUpload, parseLinkWithAgent, parseSyllabusWithAgent } from "../utils/fileHandler";
import "./CreateWizard.css";

// First step of creating a CUNY course or learning experience: upload a document (or, for a learning experience, paste a
// link) and let the agent read it. On success it moves on to the inputs page with the fields filled in. Skipping goes to
// the inputs page empty.
function ImportStep({ formData, setFormData, setOutcomesDraft, onNext, onBack, outcomeType }) {
  const isLearningExperience = outcomeType === "learningExperience";
  const documentName = isLearningExperience ? "certification or training document" : "course syllabus";

  // { state: "reading" | "error", message }
  const [status, setStatus] = useState(null);
  const [link, setLink] = useState(formData?.LElink ?? "");
  const isReading = status?.state === "reading";

  const applyResult = async (agentResult, importNote, { keepLink = false } = {}) => {
    const { updates, outcomesDraft } = await agentResultToUpdates(agentResult, { keepLink });
    setFormData((prev) => ({ ...prev, ...updates, importNote }));
    setOutcomesDraft?.(outcomesDraft);
    onNext();
  };

  const handleFileChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    let dataUrl;
    try {
      dataUrl = await handleFileUpload(file);
    } catch (error) {
      setStatus({ state: "error", message: error.message || "The file couldn't be opened." });
      event.target.value = "";
      return;
    }

    // The file stays attached to the record even if it can't be read.
    setFormData((prev) => ({ ...prev, syllabusFile: dataUrl, syllabusFileName: file.name }));
    setStatus({ state: "reading", message: `Reading ${file.name}…` });

    try {
      const text = await extractSyllabusText(file);
      const agentResult = await parseSyllabusWithAgent(text, outcomeType);
      await applyResult(agentResult, { kind: "file", label: file.name });
    } catch (error) {
      console.error("Failed to read the document with the agent:", error);
      setStatus({
        state: "error",
        message: `Couldn't read ${file.name} automatically (${error.message}). It is still attached; you can continue and enter the details by hand.`,
      });
    }
  };

  const handleReadLink = async () => {
    const url = link.trim();
    if (!url) {
      return;
    }

    setFormData((prev) => ({ ...prev, LElink: url }));
    setStatus({ state: "reading", message: "Reading the link…" });

    try {
      const { result, sources } = await parseLinkWithAgent(url);
      await applyResult(result, { kind: "link", label: url, sources }, { keepLink: true });
    } catch (error) {
      console.error("Failed to read the link with the agent:", error);
      setStatus({
        state: "error",
        message: `Couldn't read the link automatically (${error.message}). You can upload a file instead, or continue and enter the details by hand.`,
      });
    }
  };

  return (
    <div id="import-step" className="wizard-shell">
      <div className="wizard-header">
        <h3>Start with a document</h3>
        <p className="wizard-subtitle">
          Upload the {documentName}
          {isLearningExperience ? " or paste a link to it" : ""}, and we'll fill in the details for you. You can review and
          correct everything on the next page.
        </p>
      </div>

      <div className="import-options">
        <div className="field-group import-option">
          <label htmlFor="import-file">Upload a file (PDF or Word .docx)</label>
          <InputLine id="import-file" type="file" accept=".pdf,.doc,.docx" onChange={handleFileChange} disabled={isReading} />
          {formData?.syllabusFileName ? <p className="import-attached">Attached: {formData.syllabusFileName}</p> : null}
        </div>

        {isLearningExperience ? (
          <>
            <p className="import-divider">or</p>
            <div className="field-group import-option">
              <label htmlFor="import-link">Paste a link</label>
              <InputLine
                id="import-link"
                type="url"
                placeholder="https://www.comptia.org/en-us/certifications/security/"
                value={link}
                onChange={(event) => setLink(event.target.value)}
                disabled={isReading}
              />
              <button
                type="button"
                className="wizard-button secondary import-link-button"
                onClick={handleReadLink}
                disabled={!link.trim() || isReading}
              >
                Read from link
              </button>
            </div>
          </>
        ) : null}
      </div>

      {isReading ? <LoadingAnimation message={status.message} /> : null}
      {status?.state === "error" ? (
        <p className="import-status is-error" role="status" aria-live="polite">
          {status.message}
        </p>
      ) : null}

      <div className="wizard-actions">
        {onBack ? (
          <button type="button" className="wizard-button secondary" onClick={onBack} disabled={isReading}>
            Back
          </button>
        ) : null}
        <button type="button" className="wizard-button secondary" onClick={onNext} disabled={isReading}>
          {formData?.importNote ? "Continue" : "Skip — enter details by hand"}
        </button>
      </div>
    </div>
  );
}

export default ImportStep;
