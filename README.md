# Cross-Walking Tool

The Cross-Walking Tool helps users compare CUNY course learning outcomes with
learning experiences. Users can create and edit courses and learning
experiences, extract outcomes from syllabus PDFs, match equivalent outcomes,
and export a crosswalk as a PDF.

## Technology stack

### Frontend

- **React 19** for the user interface.
- **Vite** for development, bundling, hot module replacement, and preview
  builds.
- **React Router** for page navigation and lazy-loaded routes.
- **Axios** and the browser `fetch` API for API requests.
- **@dnd-kit/react** for dragging outcomes into crosswalk rows.
- **Quill** for rich-text outcome editing.
- **pdf-parse** for extracting text from uploaded PDF syllabi.
- **jsPDF** and **jspdf-autotable** for crosswalk PDF exports.
- **Font Awesome** (`@fortawesome/*`) for interface icons.
- Plain CSS for component and page styling.

### Backend

- **Node.js** with native ES modules.
- **Express 5** for the REST API.
- **MySQL** accessed through **mysql2** connection pooling.
- **CORS** for cross-origin API requests.
- **dotenv** for loading local environment variables.
- **Azure AI Foundry** through `@azure/ai-projects`.
- **Azure DefaultAzureCredential** through `@azure/identity` for Azure
  authentication.

### Development tools

- **ESLint 9** with React hooks and React refresh plugins.
- **Nodemon** for automatically restarting the API during development.
- **Babel React Compiler** enabled through the Vite React plugin.
- **React type packages** (`@types/react` and `@types/react-dom`) and
  **globals** for lint configuration.

## Requirements

Install the following before starting:

- Node.js (an active LTS release is recommended)
- npm
- MySQL 8 or a compatible MySQL server
- Azure CLI, if syllabus-agent parsing is needed

## Local setup

### 1. Install dependencies

From the project directory:

```powershell
npm install
```

### 2. Create and initialize the database

Create the application database and tables using [`db/schema.sql`](db/schema.sql).
For example, from a MySQL client:

```sql
SOURCE C:/path/to/Cross-Walking-Tool/db/schema.sql;
```

The schema creates a database named `cross_walking_tool`.

### 3. Configure environment variables

Create a `.env` file in the project root. Do not commit this file.

```dotenv
DATABASE_URL=mysql://USER:PASSWORD@HOST:3306/cross_walking_tool
PORT=4000

# Required for automatic syllabus parsing with Azure AI Foundry
FOUNDRY_PROJECT_ENDPOINT=https://YOUR-PROJECT-REGION.services.ai.azure.com/api/projects/YOUR-PROJECT
FOUNDRY_AGENT_NAME=YOUR_AGENT_NAME
```

`PORT` defaults to `4000` if it is omitted. The API will not start without
`DATABASE_URL`. The Foundry variables are only required when using automatic
syllabus parsing; the rest of the application can run without them.

For local Azure authentication, sign in with the Azure CLI:

```powershell
az login
```

The API uses `DefaultAzureCredential`, so it must be started from an
environment where the signed-in Azure identity is available.

## Start the application

The frontend and API run as separate processes. Open two terminals in the
project directory.

### Terminal 1: start the API

```powershell
npm run api
```

The API listens at `http://localhost:4000`. Verify the API and database
connection with:

```powershell
Invoke-RestMethod http://localhost:4000/api/health
```

### Terminal 2: start the frontend

```powershell
npm run dev
```

Open the URL printed by Vite, normally
`http://localhost:5173`. Vite proxies requests beginning with `/api` to the
API at `http://localhost:4000`.

## Available npm scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server. |
| `npm run api` | Start the API with Nodemon. |
| `npm run api:prod` | Start the API with Node without file watching. |
| `npm run build` | Create a production frontend build in `dist/`. |
| `npm run preview` | Preview the production frontend build locally. |
| `npm run lint` | Run ESLint across the project. |

## Application structure

```text
src/                  React application, pages, components, hooks, and utilities
server/               Express API server and route handlers
db/schema.sql         MySQL database schema
public/               Static frontend assets and deployment redirects
vite.config.js        Vite configuration and /api development proxy
```

## API routes

The API is mounted under `/api` and currently provides:

- `/api/health` - Check API and database connectivity.
- `/api/learning-experiences` - Create, read, and update learning experiences.
- `/api/cuny-courses` - Create, read, and update CUNY courses.
- `/api/outcomes` - Manage course and learning-experience outcomes.
- `/api/matches` - Manage outcome/course matches.
- `/api/match-details` - Read and replace match details.
- `/api/campuses` - Read campus data.
- `/api/departments` - Read department data.
- `/api/tags` - Read tag data.
- `/api/syllabus/parse` - Send extracted syllabus text to the Azure AI Foundry
  agent and return structured outcomes.

## Production checks

Before deploying, run:

```powershell
npm run lint
npm run build
```

For a production API process, use:

```powershell
npm run api:prod
```

See [`VM-CHEATSHEET.md`](VM-CHEATSHEET.md) for the project's VM deployment,
Azure sign-in, restart, and troubleshooting instructions.
