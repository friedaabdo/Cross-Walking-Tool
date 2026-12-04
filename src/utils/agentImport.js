import { agentResultToForm, matchByName } from "./fileHandler";

// Campus and department lists, fetched once and shared by the import step (to match the agent's campus and department
// names) and the inputs page (for its dropdowns).
let campusesRequest = null;
const departmentRequests = new Map();

export const fetchCampuses = () => {
  campusesRequest ??= fetch("/api/campuses")
    .then((res) => (res.ok ? res.json() : []))
    .then((data) => (Array.isArray(data) ? data : []))
    .catch(() => {
      campusesRequest = null;
      return [];
    });
  return campusesRequest;
};

export const fetchDepartments = (campusId) => {
  if (!departmentRequests.has(campusId)) {
    departmentRequests.set(
      campusId,
      fetch(`/api/departments/${campusId}`)
        .then((res) => res.json())
        .then((data) => (Array.isArray(data) ? data : [])),
    );
  }

  return departmentRequests.get(campusId);
};

// Turns an agent result into form values: { updates, outcomesDraft }. updates holds only the fields the agent filled in,
// plus campus and department when their names match the lists. keepLink leaves the URL field out (when the user typed the
// URL that was read).
export const agentResultToUpdates = async (agentResult, { keepLink = false } = {}) => {
  const { fields, campusName, departmentName, outcomesDraft } = agentResultToForm(agentResult);
  const updates = {};

  Object.entries(fields).forEach(([name, value]) => {
    if (value && !(keepLink && name === "LElink")) {
      updates[name] = value;
    }
  });

  if (campusName) {
    const campus = matchByName(await fetchCampuses(), (item) => item.school_name, campusName);
    if (campus) {
      updates.campus = { id: campus.school_id, name: campus.school_name };
      const department = matchByName(await fetchDepartments(campus.school_id), (item) => item.department_name, departmentName);
      if (department) {
        updates.department = { id: department.department_id, name: department.department_name };
      }
    }
  }

  return { updates, outcomesDraft };
};
