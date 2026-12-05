import { Router } from "express";
import { pool, query } from "../db.js";

const router = Router();

// Works out which department a course is saved under: { id, name }, or null for none.
// departmentId is a department picked from the list. newDepartment ({ name, schoolId }) is one read from a syllabus that
// wasn't in the list: it's added to that school's departments, unless a department with the same name (ignoring capitals
// and extra spaces) is already there, for example because the same syllabus was saved before.
// Runs on the course's own connection, so if saving the course fails, the new department is undone with it.
const resolveDepartment = async (connection, departmentId, newDepartment) => {
  if (departmentId) {
    return { id: departmentId, name: null };
  }

  const name = String(newDepartment?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 255);
  const schoolId = Number(newDepartment?.schoolId);
  if (!name || !Number.isInteger(schoolId) || schoolId <= 0) {
    return null;
  }

  const [existing] = await connection.execute(
    `SELECT department_id, department_name FROM Department
     WHERE school_id = ? AND LOWER(TRIM(department_name)) = LOWER(?)
     LIMIT 1`,
    [schoolId, name]
  );
  if (existing.length) {
    return { id: existing[0].department_id, name: existing[0].department_name };
  }

  const [inserted] = await connection.execute(
    `INSERT INTO Department (school_id, department_name) VALUES (?, ?)`,
    [schoolId, name]
  );
  console.log(`Added department "${name}" to school ${schoolId}.`);
  return { id: Number(inserted.insertId), name };
};

router.get("/", async (_req, res) => {
  try {
    const result = await query(
      `SELECT course_id AS courseId, department_id, user_id, title, description, syllabus_file_names AS syllabus_file_name, syllabus_file_url, last_edited AS created_at, last_edited AS updated_at
       FROM CUNY_Course
       ORDER BY last_edited DESC`
    );

    res.json(result.rows);
  } catch {
    res.status(500).json({ error: "Failed to fetch CUNY courses" });
  }
});

// GET: CUNY course by ID
router.get("/:courseId", async (req, res) => {
  try {
    const { courseId } = req.params;
    const result = await query(
      `SELECT c.course_id AS courseId, c.course_code AS courseCode, c.department_id, d.department_name, d.school_id, s.school_name, c.user_id, c.title, c.description, c.syllabus_file_names AS syllabus_file_name, c.syllabus_file_url, c.last_edited AS created_at, c.last_edited AS updated_at
       FROM CUNY_Course c
       LEFT JOIN Department d ON d.department_id = c.department_id
       LEFT JOIN CUNY_School s ON s.school_id = d.school_id
       WHERE c.course_id = ?`,
      [courseId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "CUNY course not found" });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch CUNY course" });
  }
});

router.post("/", async (req, res) => {
  const {
    title,
    description = "",
    syllabusFileName = "",
    syllabusFileUrl = "",
    departmentId = null,
    newDepartment = null,
    userId = null,
    courseCode = "",
    experienceId = null,
  } = req.body ?? {};

  if (!title || !String(title).trim()) {
    return res.status(400).json({ error: "title is required" });
  }

  if (!String(courseCode ?? "").trim()) {
    return res.status(400).json({ error: "courseCode is required" });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const department = await resolveDepartment(connection, departmentId, newDepartment);

    const [courseResult] = await connection.execute(
      `INSERT INTO CUNY_Course (department_id, user_id, course_code, title, description, syllabus_file_names, syllabus_file_url)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        department?.id ?? null,
        userId,
        String(courseCode ?? "").trim() || "",
        String(title).trim(),
        String(description),
        String(syllabusFileName),
        String(syllabusFileUrl),
      ]
    );

    const courseId = Number(courseResult.insertId);
    let matchId = null;

    // The match is created here, in the same transaction as the course, so the client never has to create it.
    if (experienceId) {
      const [matchResult] = await connection.execute(
        `INSERT INTO Matches (course_id, experience_id) VALUES (?, ?)`,
        [courseId, Number(experienceId)]
      );
      matchId = Number(matchResult.insertId);
    }

    await connection.commit();

    return res.status(201).json({
      courseId,
      matchId,
      department_id: department?.id ?? null,
      department_name: department?.name ?? null,
      user_id: userId,
      course_code: String(courseCode ?? "").trim() || "",
      title: String(title).trim(),
      description: String(description),
      syllabus_file_name: String(syllabusFileName),
      syllabus_file_url: String(syllabusFileUrl),
    });
  } catch (err) {
    await connection.rollback();
    console.error("Failed to create CUNY course:", err);
    return res.status(500).json({ error: "Failed to create CUNY course" });
  } finally {
    connection.release();
  }
});

router.put("/:courseId", async (req, res) => {
  const courseId = req.params?.courseId;
  const {
    title = "",
    description = "",
    syllabusFileName = "",
    syllabusFileUrl = "",
    departmentId = null,
    newDepartment = null,
    userId = null,
    courseCode = "",
  } = req.body ?? {};

  if (!courseId) {
    return res.status(400).json({ error: "course id is required" });
  }

  if (!String(courseCode ?? "").trim()) {
    return res.status(400).json({ error: "courseCode is required" });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const department = await resolveDepartment(connection, departmentId, newDepartment);

    await connection.execute(
      `UPDATE CUNY_Course
       SET department_id = ?, user_id = ?, course_code = ?, title = ?, description = ?, syllabus_file_names = ?, syllabus_file_url = ?
       WHERE course_id = ?`,
      [
        department?.id ?? null,
        userId,
        String(courseCode).trim(),
        String(title).trim(),
        String(description),
        String(syllabusFileName),
        String(syllabusFileUrl),
        courseId,
      ]
    );

    await connection.commit();

    return res.json({
      courseId: Number(courseId),
      department_id: department?.id ?? null,
      department_name: department?.name ?? null,
      user_id: userId,
      course_code: String(courseCode).trim(),
      title: String(title).trim(),
      description: String(description),
      syllabus_file_name: String(syllabusFileName),
      syllabus_file_url: String(syllabusFileUrl),
      message: "CUNY course updated successfully",
    });
  } catch (err) {
    await connection.rollback();
    console.error("Failed to update CUNY course:", err);
    return res.status(500).json({ error: "Failed to update CUNY course" });
  } finally {
    connection.release();
  }
});

export default router;
