import { PDFParse } from "pdf-parse";
import { outcomeGroupsToHtml } from "./outcomeText";

const MAX_SYLLABUS_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const PDF_WORKER_URL =
  "https://cdn.jsdelivr.net/npm/pdf-parse@2.4.5/dist/pdf-parse/web/pdf.worker.mjs";

/**
 * Handles file upload validation and conversion to data URL
 * @param {File} file - The file to process
 * @param {number} maxSizeBytes - Maximum allowed file size in bytes
 * @returns {Promise<string>} - Data URL of the file
 * @throws {Error} - If file is too large or fails to read
 */
export const handleFileUpload = async (file, maxSizeBytes = MAX_SYLLABUS_FILE_SIZE_BYTES) => {
  if (!file) return null;

  // Validate file size
  if (file.size > maxSizeBytes) {
    const maxSizeMb = maxSizeBytes / (1024 * 1024);
    throw new Error(`File is too large. Please upload a file smaller than ${maxSizeMb} MB.`);
  }

  // Read file as data URL
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      resolve(dataUrl);
    };

    reader.onerror = () => {
      reject(new Error("Failed to read uploaded file"));
    };

    reader.readAsDataURL(file);
  });
};

export const extractPdfText = async (file) => {
  const isPdf =
    file?.type === "application/pdf" || file?.name?.toLowerCase().endsWith(".pdf");

  if (!file || !isPdf) {
    throw new Error("Please upload a PDF file to extract text.");
  }

  PDFParse.setWorker(PDF_WORKER_URL);

  const parser = new PDFParse({
    data: new Uint8Array(await file.arrayBuffer()),
  });

  try {
    const result = await parser.getText();
    return result.text.trim();
  } finally {
    await parser.destroy();
  }
};

const DOCX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// "pdf" and "docx" can be read; "doc" is the old Word 97-2003 format, which can't be read in the browser.
export const getSyllabusFileKind = (file) => {
  const name = file?.name?.toLowerCase() ?? "";

  if (file?.type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (file?.type === DOCX_MIME_TYPE || name.endsWith(".docx")) return "docx";
  if (file?.type === "application/msword" || name.endsWith(".doc")) return "doc";
  return "other";
};

// mammoth is loaded only when a Word file is uploaded, so it doesn't slow down every page load.
const extractDocxText = async (file) => {
  const mammothModule = await import("mammoth");
  const mammoth = mammothModule.default ?? mammothModule;
  const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return result.value.trim();
};

// Returns the syllabus text from a PDF or .docx file. Throws an error whose message is shown on the page.
export const extractSyllabusText = async (file) => {
  const kind = getSyllabusFileKind(file);

  if (kind === "doc") {
    throw new Error("old .doc Word files can't be read. Save it as .docx or PDF and upload it again");
  }

  if (kind !== "pdf" && kind !== "docx") {
    throw new Error("only PDF and Word (.docx) syllabi can be read");
  }

  const text = kind === "pdf" ? await extractPdfText(file) : await extractDocxText(file);

  if (!text) {
    throw new Error("no text was found in this file. If it's a scanned document, it has no readable text");
  }

  return text;
};

const POLL_EVERY_MS = 2000;
const GIVE_UP_AFTER_MS = 3 * 60 * 1000;
const MAX_FAILED_CHECKS_IN_A_ROW = 3;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Runs slow AI work on the server without one long request (Netlify cuts proxied requests off after 26 seconds):
// starts a job, then checks back every couple of seconds until it is done. Returns the finished job's data.
const runAgentJob = async (requestBody, fallbackError) => {
  const startResponse = await fetch("/api/syllabus/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requestBody),
  });
  const started = await startResponse.json().catch(() => ({}));

  if (!startResponse.ok || !started.jobId) {
    throw new Error(started.error || fallbackError);
  }

  const giveUpAt = Date.now() + GIVE_UP_AFTER_MS;
  let failedChecks = 0;

  while (Date.now() < giveUpAt) {
    await wait(POLL_EVERY_MS);

    let response;
    let job;
    try {
      response = await fetch(`/api/syllabus/jobs/${encodeURIComponent(started.jobId)}`);
      job = await response.json();
    } catch {
      response = null;
    }

    // A dropped connection or a server hiccup: try again a few times before giving up.
    if (!response || (!response.ok && response.status !== 404)) {
      failedChecks += 1;
      if (failedChecks >= MAX_FAILED_CHECKS_IN_A_ROW) {
        throw new Error("Lost contact with the server. Please try again.");
      }
      continue;
    }
    failedChecks = 0;

    if (response.status === 404 || job.status === "error") {
      throw new Error(job.error || fallbackError);
    }
    if (job.status === "done") {
      return job;
    }
  }

  throw new Error("This is taking too long. Please try again in a few minutes.");
};

// Sends the extracted text to a Foundry agent (through our server) and returns the agent's JSON object.
// kind picks the agent: "cunyCourse" (default) for course syllabi, "learningExperience" for certification or training documents.
export const parseSyllabusWithAgent = async (text, kind = "cunyCourse") => {
  const job = await runAgentJob({ text, kind }, "The syllabus agent request failed.");
  return job.result;
};

// Asks the server to read a learning experience's web page or PDF link (plus linked outcome documents) and send the
// text to the learning experience agent. Returns { result, sources }.
export const parseLinkWithAgent = async (url) => {
  const job = await runAgentJob({ url }, "The link couldn't be read.");
  return { result: job.result, sources: job.sources ?? [] };
};

const asText = (value) => String(value ?? "").trim();

// Capitalizes the first letter and drops trailing ";" or "," (syllabi often write outcomes as "understand X;").
const tidyOutcomeText = (value) => {
  const text = asText(value).replace(/[;,\s]+$/, "");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

// Campus and department may come back as a string or an array of strings; the form takes one.
const firstText = (value) => asText(Array.isArray(value) ? value[0] : value);

// outcomes is [{ header, lines }]. A flat list of strings (older agent instructions) is treated as one headerless group.
const toOutcomeGroups = (outcomes) => {
  if (!Array.isArray(outcomes)) return [];

  const groups = outcomes.filter((item) => item && typeof item === "object" && Array.isArray(item.lines));
  if (groups.length) return groups;

  return [{ header: null, lines: outcomes.map((item) => (typeof item === "string" ? item : item?.text)) }];
};

const tidyOutcomeLine = (line) =>
  /^-\s+/.test(line) ? `- ${tidyOutcomeText(line.replace(/^-\s+/, ""))}` : tidyOutcomeText(line);

const outcomesToHtml = (outcomes) =>
  outcomeGroupsToHtml(
    toOutcomeGroups(outcomes).map(({ header, lines }) => ({
      header: asText(header) ? tidyOutcomeText(header) : null,
      lines: lines.map(asText).filter(Boolean).map(tidyOutcomeLine),
    })),
  );

// The syllabus agent returns { formData: { title, courseCode, description, campus, department, outcomes } } and the
// learning experience agent returns { formData: { title, description, link, outcomes } }, with null for anything not found.
// Empty fields are skipped by the form, so each page only receives the fields its agent filled in.
export const agentResultToForm = (result) => {
  const data = result?.formData ?? {};

  return {
    fields: {
      title: asText(data.title),
      courseCode: asText(data.courseCode),
      description: asText(data.description),
      LElink: asText(data.link),
    },
    campusName: firstText(data.campus),
    departmentName: firstText(data.department),
    outcomesDraft: outcomesToHtml(data.outcomes),
  };
};

const NAME_FILLER_WORDS = new Set([
  "cuny", "the", "of", "at", "and", "department", "dept", "division", "school", "college", "university",
]);

const nameWords = (value) =>
  asText(value)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word && !NAME_FILLER_WORDS.has(word));

// Returns the one item whose name matches `target` (ignoring filler like "CUNY" or "Department of"); null when there is no match or it is ambiguous.
export const matchByName = (items, getName, target) => {
  const wanted = nameWords(target);
  if (!wanted.length) return null;

  const candidates = items
    .map((item) => ({ item, words: nameWords(getName(item)) }))
    .filter(({ words }) => words.length);
  const sameWords = candidates.filter(
    ({ words }) => words.length === wanted.length && wanted.every((word) => words.includes(word)),
  );
  if (sameWords.length === 1) return sameWords[0].item;

  const overlapping = candidates.filter(
    ({ words }) => wanted.every((word) => words.includes(word)) || words.every((word) => wanted.includes(word)),
  );
  return overlapping.length === 1 ? overlapping[0].item : null;
};

export { MAX_SYLLABUS_FILE_SIZE_BYTES };
