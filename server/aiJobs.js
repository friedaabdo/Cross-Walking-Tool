import { randomUUID } from "node:crypto";

// Background jobs for slow AI work (reading a syllabus, certification document, or link).
//
// Netlify cuts off any proxied request after 26 seconds, and the AI agent can take longer than that. So instead of
// one long request, the website starts a job (and gets its id back at once), then asks every few seconds whether it
// is done. Every request is answered immediately; the slow work happens here in the background.
//
// Jobs live in this process's memory: a restart of the API loses them, and the website then shows an error so the
// user can try again. Finished jobs are removed after a few minutes.

const KEEP_FINISHED_MS = 10 * 60 * 1000; // a finished job's result can be fetched for 10 minutes
const MAX_JOB_AGE_MS = 15 * 60 * 1000; // no job is kept longer than this, finished or not
const MAX_JOBS = 200; // protects the server's memory if something floods it with jobs

const jobs = new Map();

const removeOldJobs = () => {
  const now = Date.now();
  for (const [id, job] of jobs) {
    const finishedLongAgo = job.finishedAt && now - job.finishedAt > KEEP_FINISHED_MS;
    if (finishedLongAgo || now - job.createdAt > MAX_JOB_AGE_MS) {
      jobs.delete(id);
    }
  }
};

setInterval(removeOldJobs, 60 * 1000).unref();

export class TooManyJobsError extends Error {}

// Starts work in the background and returns the job id at once.
// work() must resolve to { status, body }, the same shape the routes send as their response.
export const startJob = (work) => {
  removeOldJobs();
  if (jobs.size >= MAX_JOBS) {
    throw new TooManyJobsError("the server is busy; please try again in a minute");
  }

  const id = randomUUID();
  const job = { status: "working", createdAt: Date.now() };
  jobs.set(id, job);

  Promise.resolve()
    .then(work)
    .then(({ status, body }) => {
      if (status >= 200 && status < 300) {
        Object.assign(job, { status: "done", body });
      } else {
        Object.assign(job, { status: "error", error: body?.error || "The request failed" });
      }
    })
    .catch((err) => {
      console.error("AI job failed:", err);
      Object.assign(job, { status: "error", error: "Something went wrong while reading the document" });
    })
    .finally(() => {
      job.finishedAt = Date.now();
    });

  return id;
};

// What the website sees when it checks on a job: { status: "working" }, { status: "done", ...result },
// or { status: "error", error }. null if the id is unknown (wrong, expired, or lost in a restart).
export const getJob = (id) => {
  const job = jobs.get(id);
  if (!job) {
    return null;
  }
  if (job.status === "done") {
    return { status: "done", ...job.body };
  }
  if (job.status === "error") {
    return { status: "error", error: job.error };
  }
  return { status: "working" };
};
