import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import { query } from "./db.js";
import learningExperiencesRouter from "./routes/learningExperiences.js";
import cunyCoursesRouter from "./routes/cunyCourses.js";
import outcomesRouter from "./routes/outcomes.js";
import matchesRouter from "./routes/matches.js";
import matchDetailsRouter from "./routes/matchDetails.js";
import campusesRouter from "./routes/campuses.js";
import departmentsRouter from "./routes/departments.js";
import tagsRouter from "./routes/tags.js";
import syllabusAgentRouter from "./routes/syllabusAgent.js";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 4000);

app.use(cors());
app.use(express.json({ limit: "10mb" }));

app.get("/api/health", async (_req, res) => {
  try {
    await query("SELECT 1");
    res.json({ ok: true });
  } catch {
    res.status(500).json({ ok: false, error: "Database connection failed" });
  }
});

// Kept as a list so /api/_routes can show each route's full path (Express 5 doesn't keep the mount path on the router).
const apiRouters = [
  ["/api/learning-experiences", learningExperiencesRouter],
  ["/api/cuny-courses", cunyCoursesRouter],
  ["/api/outcomes", outcomesRouter],
  ["/api/matches", matchesRouter],
  ["/api/match-details", matchDetailsRouter],
  ["/api/campuses", campusesRouter],
  ["/api/departments", departmentsRouter],
  ["/api/tags", tagsRouter],
  ["/api/syllabus", syllabusAgentRouter],
];

apiRouters.forEach(([mountPath, router]) => app.use(mountPath, router));

// Debug: GET /api/_routes lists every API route. It only answers requests made on the same machine
// (your laptop, or curl on the VM); requests through Netlify come from elsewhere and get a 404.

const LOCAL_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

const describeRoute = (route, mountPath = "") => ({
  methods: Object.keys(route.methods).map((method) => method.toUpperCase()).join(","),
  path: mountPath + (mountPath && route.path === "/" ? "" : route.path),
});

const listRoutes = () => [
  ...app.router.stack.filter((layer) => layer.route).map((layer) => describeRoute(layer.route)),
  ...apiRouters.flatMap(([mountPath, router]) =>
    router.stack.filter((layer) => layer.route).map((layer) => describeRoute(layer.route, mountPath)),
  ),
];

app.get("/api/_routes", (req, res) => {
  if (!LOCAL_ADDRESSES.has(req.socket.remoteAddress)) {
    return res.status(404).end();
  }

  res.json(listRoutes());
});


app.listen(PORT, () => {
  console.log(`API server listening on http://localhost:${PORT}`);
});
