import { useState, useEffect } from "react";

import InputLine from "../Components/InputLine.jsx";
import { fetchDepartments } from "../utils/agentImport";
import "./CreateWizard.css";

// Value of the dropdown choice for a department that will be added on save.
const NEW_OPTION = "__new__";

// The inputs page. Uploading a document or reading a link happens on the step before it (ImportStep).
function MainDataStep({
  formData,
  setFormData,
  onNext,
  onBack,
  outcomeType,
}) {
  const handleFieldChange = (name, value) => {
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const [campusList, setCampusList] = useState([]);
  const [tagsList, setTagsList] = useState([]);
  const [departments, setDepartments] = useState({ campusId: null, list: [] });
  const campusId = formData.campus?.id ?? null;
  const departmentsList = String(departments.campusId) === String(campusId) ? departments.list : [];


//loads campus and tags for the dropdowns in the form
  useEffect(() => {
    let cancelled = false;

    const loadData = async () => {
      try {
        const [campusesResponse, tagsResponse] = await Promise.all([
          fetch("/api/campuses"),
          fetch("/api/tags"),
        ]);

        if (!campusesResponse.ok) throw new Error("Failed to fetch campuses");
        if (!tagsResponse.ok) throw new Error("Failed to fetch tags");

        const [campuses, tags] = await Promise.all([
          campusesResponse.json(),
          tagsResponse.json(),
        ]);

        if (cancelled) return;

        setCampusList(campuses);
        setTagsList(tags);
      } catch (error) {
        console.error("Failed to load dropdown data:", error);
      }
    };

    loadData();

    return () => {
      cancelled = true;
    };
  }, []);

  //keeps the department dropdown in step with the chosen campus (also when this step is reopened with a campus already set)
  useEffect(() => {
    if (!campusId) {
      return;
    }

    let cancelled = false;

    fetchDepartments(campusId).then((list) => {
      if (!cancelled) {
        setDepartments({ campusId, list });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [campusId]);

  const applyCampus = (selectedCampus) => {
    const campusName = campusList.find(
      (campus) => String(campus.school_id) === String(selectedCampus),
    )?.school_name;

    setFormData((prev) => ({
      ...prev,
      campus: { id: selectedCampus, name: campusName },
      // A listed department belongs to the old campus, so it's cleared. A new one (read from the syllabus) is kept:
      // changing the campus usually corrects the school, not the department.
      department: prev.department && prev.department.id == null ? prev.department : null,
    }));
  };

  const handleCampusChange = (event) => applyCampus(event.target.value);


  const config = {
    learningExperience: {
      title: "Learning Experience",
      fields: [
        {
          name: "title",
          label: "Title",
          type: "text",
          placeholder: "ex. CompTIA Security+",
        },
        {
          name: "description",
          label: "Description",
          type: "textarea",
          placeholder: "Add a description of the learning experience",
        },
        {
          name: "LElink",
          label: "URL",
          type: "url",
          placeholder: "https://www.comptia.org/en-us/certifications/security/",
        },
        {
          name: "tags",
          label: "Add Tags",
          type: "multiSelect",
          options: tagsList,
        },
      ],
    },
    cunyCourse: {
      title: "CUNY Course",
      fields: [
        {
          name: "title",
          label: "Title",
          type: "text",
          placeholder: "ex. Intro to CompSci",
        },
        {
          name: "courseCode",
          label: "Course Code",
          type: "text",
          placeholder: "ex. CS101",
        },
        {
          name: "description",
          label: "Description",
          type: "textarea",
          placeholder: "Add a description of the CUNY course",
        },
        {
          name: "tags",
          label: "Add Tags",
          type: "multiSelect",
          options: tagsList,
        },
        {
          name: "campus",
          label: "Choose Campus",
          type: "select",
          handle: handleCampusChange,
          body_name: "school_name",
          body_id: "school_id",
          options: campusList,
        },
        {
          name: "department",
          label: "Choose Department",
          type: "select",
          handle: handleFieldChange,
          body_name: "department_name",
          body_id: "department_id",
          options: departmentsList,
        },
      ],
    },
  };

  const currentConfig = config[outcomeType];
  const importNote = formData?.importNote;

  // Renders the appropriate input field based on the field type
  const renderField = (field) => {
    switch (field.type) {
      case "text":
        return (
          <InputLine
            type="text"
            placeholder={field.placeholder}
            value={formData?.[field.name] ?? ""}
            onChange={(e) => handleFieldChange(field.name, e.target.value)}
          />
        );
      case "url":
        return (
          <InputLine
            type="url"
            placeholder={field.placeholder}
            value={formData?.[field.name] ?? ""}
            onChange={(e) => handleFieldChange(field.name, e.target.value)}
          />
        );

      case "textarea":
        return (
          <textarea
            placeholder={field.placeholder}
            value={formData?.[field.name] ?? ""}
            onChange={(e) => handleFieldChange(field.name, e.target.value)}
            rows={4}
          />
        );
      case "select": {
        //THIS ALSO NEEDS TO BE REVISITED. THERE MUST BE A WAY TO BE ABLE TO USE THE FUNCTIONS FROM THE OBJECT ABOVE. OR SOMETHING IDK. I NEED SLEEP

        const bodyName = field.body_name;
        const bodyId = field.body_id;
        // A department read from the syllabus that isn't in the list yet; it's added when the course is saved.
        const current = formData?.[field.name];
        const newEntry = field.name === "department" && current && current.id == null && current.name ? current : null;

        return (
          <select
            value={newEntry ? NEW_OPTION : (current?.id ?? "")}
            onChange={(event) => {
              const selectedValue = event.target.value;
              if (selectedValue === NEW_OPTION) {
                return;
              }
              const selectedOption = (field.options || []).find(
                (option) => String(option[bodyId]) === String(selectedValue),
              );

              if (field.name === "campus") {
                handleCampusChange(event);
                return;
              }

              const nextValue = selectedOption
                ? {
                    id: selectedOption[bodyId],
                    name: selectedOption[bodyName],
                  }
                : null;

              if (typeof field.handle === "function") {
                field.handle(field.name, nextValue);
              }
            }}
          >
            <option value="">{field.label}</option>
            {newEntry ? <option value={NEW_OPTION}>{newEntry.name} (new)</option> : null}
            {(field.options || []).map((option) => (
              <option key={option[bodyId]} value={option[bodyId]}>
                {option[bodyName]}
              </option>
            ))}
          </select>
        );
      }
      case "multiSelect":
        return (
          //THIS NEEDS TO BE REVISTED. AT LEAST ITS RENDERING BUTTONS FOR NOW. ONCLICK NEEDS TO BE FIXED. TAGS NEED THEIR OWN ONCLICK HANDLER TO ADD THE KEY(CATEGORY) AS A NEW KEY TO THE FORM DATA OBJECT. AND THEN WHEN YOU CLICK ON THE BUTTON, IT SHOWS THE ARRAY OF TAGS THAT IS ASSOCIATED WITH THAT CATEGORY. THEN WHEN YOU CLICK ON THE TAG, IT ADDS THAT TAG TO THE FORM DATA OBJECT AS AN ARRAY OF TAGS.
          <div className="tag-options">
            {Object.keys(field.options).map((key) => (
              <button
                type="button"
                className="btn-secondary tag-chip"
                onClick={(e) => handleFieldChange(field.name, e.target.value)}
                key={key}
                value={key}
              >
                {key}
              </button>
            ))}
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div id="main-data" className="wizard-shell">
      <div className="wizard-header">
        <h3>Let's create a {currentConfig.title}</h3>
        <p className="wizard-subtitle">Add the core record details before we parse outcomes.</p>
      </div>

      {importNote ? (
        <p className="import-note">
          Filled in from{" "}
          {importNote.kind === "link" ? (
            <>
              the link
              {importNote.sources?.length
                ? importNote.sources.map((source, index) => (
                    <span key={source.url}>
                      {index === 0 ? " (" : ", "}
                      <a href={source.url} target="_blank" rel="noreferrer">
                        {source.kind === "pdf" ? "PDF" : "page"} {index + 1}
                      </a>
                      {index === importNote.sources.length - 1 ? ")" : ""}
                    </span>
                  ))
                : null}
            </>
          ) : (
            <strong>{importNote.label}</strong>
          )}
          . Double check the details and make any corrections.
        </p>
      ) : formData?.syllabusFileName ? (
        <p className="import-note">
          Attached: <strong>{formData.syllabusFileName}</strong>
        </p>
      ) : null}

      <div className="wizard-grid">
        {currentConfig.fields.map((field) => (
          <div key={field.name} className="field-group">
            <label htmlFor={field.name}>{field.label}</label>
            {renderField(field)}
          </div>
        ))}
      </div>

      <div className="wizard-actions">
        {onBack ? (
          <button type="button" className="wizard-button secondary" onClick={onBack}>Back</button>
        ) : null}
        <button className="wizard-button" onClick={onNext}>Next</button>
      </div>
    </div>
  );
}

export default MainDataStep;
