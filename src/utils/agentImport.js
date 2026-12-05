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

// Called after a course is saved with a new department, so the next dropdown includes it.
export const forgetDepartments = (campusId) => {
  // The id may have been cached as a number (from the import) or a string (from the dropdown).
  departmentRequests.delete(Number(campusId));
  departmentRequests.delete(String(campusId));
};

// The school list uses the names people commonly say ("City Tech", "Manhattan Community College"), but syllabi often
// use official names or abbreviations. Word matching alone gets some of these wrong: "New York City College of
// Technology" shares only "city" with "City College". Each entry maps the other names a school goes by to its name in
// the list.
const SCHOOL_ALIASES = [
  [/new york city college of technology|\bcity ?tech\b|\bnycct\b/i, "City Tech"],
  [/city college of new york|\bccny\b/i, "City College"],
  [/borough of manhattan|\bbmcc\b/i, "Manhattan Community College"],
  [/\bbcc\b/i, "Bronx Community College"],
  [/\bqcc\b/i, "Queensborough Community College"],
  [/\bkb?cc\b/i, "Kingsborough Community College"],
  [/\bla ?guardia\b|\blagcc\b/i, "LaGuardia Community College"],
  [/\bcsi\b/i, "College of Staten Island"],
  [/school of journalism|\bj-school\b/i, "Newmark Graduate School of Journalism"],
  [/\bcuny sps\b/i, "CUNY School of Professional Studies"],
  [/sophie davis/i, "CUNY School of Medicine"],
];

// Finds the agent's school in the list. "of the City University of New York" is dropped first: its words ("city",
// "york") would otherwise also match City College and York College.
const matchSchool = (campuses, campusName) => {
  const name = String(campusName).replace(/\(?\bcity university of new york\b\)?/gi, " ");
  const alias = SCHOOL_ALIASES.find(([pattern]) => pattern.test(name));
  if (alias) {
    // Only the exact entry: if it isn't in the list yet, a looser match would pick the wrong school.
    return campuses.find((campus) => campus.school_name?.toLowerCase() === alias[1].toLowerCase()) ?? null;
  }
  return matchByName(campuses, (item) => item.school_name, name);
};

// Department names in the list are plain ("Computer Science"), but syllabi say "Department of Biological Sciences" or
// "Computer Systems Technology Department". The extra words are trimmed so a new department matches the list's style,
// and so two syllabi that word it differently end up with the same department.
const tidyDepartmentName = (name) => {
  const tidy = String(name)
    .replace(/\s+/g, " ")
    .replace(/^(the\s+)?(department|dept\.?)\s+(of|for)\s+/i, "")
    .replace(/\s+(department|dept\.?)$/i, "")
    .trim();
  return tidy || String(name).trim();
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
    const campus = matchSchool(await fetchCampuses(), campusName);
    if (campus) {
      updates.campus = { id: campus.school_id, name: campus.school_name };
      const department = matchByName(await fetchDepartments(campus.school_id), (item) => item.department_name, departmentName);
      if (department) {
        updates.department = { id: department.department_id, name: department.department_name };
      } else if (departmentName) {
        // Not in the list yet: shown as "(new)" on the inputs page and added to the list when the course is saved.
        updates.department = { id: null, name: tidyDepartmentName(departmentName) };
      }
    }
  }

  return { updates, outcomesDraft };
};
