import { Router } from "express";
import { DefaultAzureCredential } from "@azure/identity";
import { AIProjectClient } from "@azure/ai-projects";
import { LinkReadError, readLink } from "../linkReader.js";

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

  return { status: 200, body: { result } };
};

router.post("/parse", async (req, res) => {
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";

  if (!text) {
    return res.status(400).json({ error: "text is required" });
  }

  if (text.length > MAX_SYLLABUS_CHARS) {
    return res.status(413).json({ error: "Syllabus text is too long" });
  }

  const { status, body } = await runAgent(text, req.body?.kind);
  return res.status(status).json(body);
});

// Reads the page or PDF at a learning experience's URL (and linked outcome documents), then sends the text to the
// learning experience agent. Returns the agent's result plus the addresses that were read.
router.post("/parse-link", async (req, res) => {
  const url = typeof req.body?.url === "string" ? req.body.url.trim() : "";

  if (!url) {
    return res.status(400).json({ error: "url is required" });
  }

  let page;

  try {
    page = await readLink(url);
  } catch (err) {
    console.warn(`Couldn't read ${url}:`, err.message);
    const message = err instanceof LinkReadError ? err.message : "the website couldn't be reached";
    return res.status(422).json({ error: message });
  }

  // Pages that build their content with JavaScript come back almost empty; there is nothing useful to send.
  const readable = page.text.replace(/^===== Source:.*$/gm, "").replace(/\s+/g, " ").trim();
  if (readable.length < 400) {
    return res.status(422).json({
      error: "this page didn't have readable text (it may load its content with JavaScript). Try saving the page or its study guide as a PDF and uploading it",
      sources: page.sources,
    });
  }

  const { status, body } = await runAgent(page.text, "learningExperience");
  return res.status(status).json({ ...body, sources: page.sources });
});

export default router;
