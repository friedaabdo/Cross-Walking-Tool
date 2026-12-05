import { Router } from "express";
import { DefaultAzureCredential } from "@azure/identity";
import { AIProjectClient } from "@azure/ai-projects";
import { LinkReadError, readLink } from "../linkReader.js";
import { getJob, startJob, TooManyJobsError } from "../aiJobs.js";

const router = Router();

const MAX_SYLLABUS_CHARS = 200_000;

let openaiClient = null;

// Created on first request because dotenv.config() runs after the route modules are imported.
const getOpenAIClient = () => {
  openaiClient ??= new AIProjectClient(
    process.env.FOUNDRY_PROJECT_ENDPOINT,
    new DefaultAzureCredential(),
  ).getOpenAIClient();
  return openaiClient;
};

// Agents often wrap JSON in a ```json fence or add a sentence around it.
export const extractJson = (text) => {
  const candidates = [text.trim()];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fenced) candidates.push(fenced[1].trim());

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start !== -1 && end > start) candidates.push(text.slice(start, end + 1));

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // try the next candidate
    }
  }

  return null;
};

// Sends document text to the right agent and returns { status, body } for the response.
// A CUNY course syllabus goes to the syllabus agent; a certification or training document ("learningExperience") goes to its own agent.
const runAgent = async (text, kind) => {
  const agentSetting = kind === "learningExperience" ? "FOUNDRY_LE_AGENT_NAME" : "FOUNDRY_AGENT_NAME";
  const agentName = process.env[agentSetting];

  if (!process.env.FOUNDRY_PROJECT_ENDPOINT || !agentName) {
    console.error(`Set FOUNDRY_PROJECT_ENDPOINT and ${agentSetting} in .env, then restart the API.`);
    return {
      status: 503,
      body: { error: `the document agent isn't configured on the server (FOUNDRY_PROJECT_ENDPOINT / ${agentSetting})` },
    };
  }

  let outputText;

  try {
    const response = await getOpenAIClient().responses.create(
      { input: text },
      { body: { agent_reference: { name: agentName, type: "agent_reference" } } },
    );
    outputText = response.output_text ?? "";
  } catch (err) {
    console.error("Foundry agent call failed:", err);
    const signInProblem = /Credential|Authentication/i.test(`${err?.name} ${err?.cause?.name}`);

    if (signInProblem) {
      // The steps go in the server log for whoever runs the API; the page only tells the user who to ask.
      console.error(
        "Azure sign-in missing or expired. As the user that runs this API, run `az login` " +
          "(on the VM: `az login --use-device-code`). No restart is needed afterwards, unless the Azure CLI " +
          "was only just installed: then restart the API from a new terminal so it can find `az`.",
      );
    }

    return {
      status: 502,
      body: {
        error: signInProblem
          ? "The server isn't signed in to Azure. Please let the site admin know"
          : "Failed to reach the syllabus agent",
      },
    };
  }

  const result = extractJson(outputText);

  if (!result) {
    console.error("Syllabus agent did not return JSON:", outputText);
    return { status: 502, body: { error: "The syllabus agent did not return valid JSON" } };
  }

  return { status: 200, body: { result: dropMalformedOutcomeLines(result) } };
};

// The website expects every outcome line to be text. Agents occasionally slip (for example by putting a whole group
// inside a group's lines), which would show up as garbage on the review step, so anything that isn't text is dropped
// here, and groups left with no lines are removed.
const dropMalformedOutcomeLines = (result) => {
  const outcomes = result?.formData?.outcomes;
  if (!Array.isArray(outcomes)) {
    return result;
  }

  let dropped = 0;
  const cleaned = outcomes
    .filter((group) => group && typeof group === "object")
    .map((group) => {
      const lines = Array.isArray(group.lines) ? group.lines : [];
      const textLines = lines.filter((line) => typeof line === "string" && line.trim());
      dropped += lines.length - textLines.length;
      return { ...group, lines: textLines };
    })
    .filter((group) => group.lines.length > 0);

  if (dropped) {
    console.warn(`Agent result had ${dropped} outcome line(s) that weren't text; they were dropped.`);
  }

  return { ...result, formData: { ...result.formData, outcomes: cleaned } };
};

// Checks a text request. Returns an error response, or null if it's fine.
const checkText = (text) => {
  if (!text) {
    return { status: 400, body: { error: "text is required" } };
  }
  if (text.length > MAX_SYLLABUS_CHARS) {
    return { status: 413, body: { error: "Syllabus text is too long" } };
  }
  return null;
};

// Reads the page or PDF at a learning experience's URL (and linked outcome documents), then sends the text to the
// learning experience agent. Resolves to { status, body }; body has the agent's result plus the addresses read.
const parseLink = async (url) => {
  let page;

  try {
    page = await readLink(url);
  } catch (err) {
    console.warn(`Couldn't read ${url}:`, err.message);
    const message = err instanceof LinkReadError ? err.message : "the website couldn't be reached";
    return { status: 422, body: { error: message } };
  }

  // Pages that build their content with JavaScript come back almost empty; there is nothing useful to send.
  const readable = page.text.replace(/^===== Source:.*$/gm, "").replace(/\s+/g, " ").trim();
  if (readable.length < 400) {
    return {
      status: 422,
      body: {
        error: "this page didn't have readable text (it may load its content with JavaScript). Try saving the page or its study guide as a PDF and uploading it",
        sources: page.sources,
      },
    };
  }

  const { status, body } = await runAgent(page.text, "learningExperience");
  return { status, body: { ...body, sources: page.sources } };
};

const readTextBody = (req) => (typeof req.body?.text === "string" ? req.body.text.trim() : "");
const readUrlBody = (req) => (typeof req.body?.url === "string" ? req.body.url.trim() : "");

// One-request versions. They can take longer than Netlify's 26-second limit, so the website uses the jobs below;
// these stay for local testing and scripts.
router.post("/parse", async (req, res) => {
  const text = readTextBody(req);
  const problem = checkText(text);
  if (problem) {
    return res.status(problem.status).json(problem.body);
  }

  const { status, body } = await runAgent(text, req.body?.kind);
  return res.status(status).json(body);
});

router.post("/parse-link", async (req, res) => {
  const url = readUrlBody(req);
  if (!url) {
    return res.status(400).json({ error: "url is required" });
  }

  const { status, body } = await parseLink(url);
  return res.status(status).json(body);
});

// Start-then-check-back versions (see server/aiJobs.js). POST starts the work and answers at once with a job id;
// the website then calls GET every few seconds until the job is done.
// Body: { text, kind } to read document text, or { url } to read a link.
router.post("/jobs", (req, res) => {
  const url = readUrlBody(req);
  let work;

  if (url) {
    work = () => parseLink(url);
  } else {
    const text = readTextBody(req);
    const problem = checkText(text);
    if (problem) {
      return res.status(problem.status).json(problem.body);
    }
    const kind = req.body?.kind;
    work = () => runAgent(text, kind);
  }

  try {
    return res.status(202).json({ jobId: startJob(work) });
  } catch (err) {
    if (err instanceof TooManyJobsError) {
      return res.status(503).json({ error: err.message });
    }
    throw err;
  }
});

router.get("/jobs/:id", (req, res) => {
  const job = getJob(req.params.id);
  if (!job) {
    return res.status(404).json({ error: "This request was lost, probably because the server restarted. Please try again" });
  }
  return res.json(job);
});

export default router;
