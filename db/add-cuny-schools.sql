-- Adds the CUNY colleges and schools that aren't in CUNY_School yet. CUNY lists 26
-- (https://www.cuny.edu/about/colleges/); the database had 10 senior colleges.
-- Names are the ones people commonly use; src/utils/agentImport.js maps official names and abbreviations found on
-- syllabi (like "New York City College of Technology" or "BMCC") to these.
-- Run on both the laptop and the VM database. Safe to run more than once.

USE cross_walking_tool;

-- 1. School and department codes become optional: the app never uses them, and new rows are added without one.
--    Existing codes are kept.
ALTER TABLE CUNY_School MODIFY school_code VARCHAR(50) NULL;
ALTER TABLE Department MODIFY department_code VARCHAR(50) NULL;

-- 2. Add each missing school (only when no school with that name exists).
INSERT INTO CUNY_School (school_name)
SELECT new_school.school_name
FROM (
  -- Senior college missing from the list
  SELECT 'City Tech' AS school_name
  -- Community colleges
  UNION ALL SELECT 'Manhattan Community College'
  UNION ALL SELECT 'Bronx Community College'
  UNION ALL SELECT 'Guttman Community College'
  UNION ALL SELECT 'Hostos Community College'
  UNION ALL SELECT 'Kingsborough Community College'
  UNION ALL SELECT 'LaGuardia Community College'
  UNION ALL SELECT 'Queensborough Community College'
  -- Graduate, professional and honors schools
  UNION ALL SELECT 'CUNY Graduate Center'
  UNION ALL SELECT 'Newmark Graduate School of Journalism'
  UNION ALL SELECT 'CUNY Law'
  UNION ALL SELECT 'CUNY School of Medicine'
  UNION ALL SELECT 'CUNY School of Professional Studies'
  UNION ALL SELECT 'CUNY School of Public Health'
  UNION ALL SELECT 'CUNY School of Labor and Urban Studies'
  UNION ALL SELECT 'Macaulay Honors College'
) AS new_school
WHERE NOT EXISTS (
  SELECT 1 FROM CUNY_School existing WHERE existing.school_name = new_school.school_name
);

-- 3. Check: 26 schools.
SELECT school_id, school_name, school_code FROM CUNY_School ORDER BY school_name;
