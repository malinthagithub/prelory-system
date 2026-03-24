const db = require("../config/db");
const multer = require("multer");
const path = require("path");
const fs = require("fs");

// Configure multer storage
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadPath = path.join(__dirname, '../public/uploads/employees');
    fs.mkdirSync(uploadPath, { recursive: true });
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'photo-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ 
  storage: storage,
  fileFilter: function (req, file, cb) {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed!'), false);
    }
  },
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit
  }
}).single('photo');

// -----------------------------
// Submit employee for approval (PENDING)
// -----------------------------
exports.submitEmployeeForApproval = async (req, res) => {
  const connection = await db.getConnection();

  upload(req, res, async (err) => {
    if (err) {
      console.error("File upload error:", err);
      return res.status(500).json({ error: "File upload failed" });
    }

    try {
      const {
        nic_number, full_name, name_with_initials,
        grama_niladhari_division,
        permanent_address, temporary_address,
        phone, email, date_of_birth, age, civil_status, race, religion,
        travelling_method, gender, store_code, hire_date, category,
        education, experience, health, emergency,
        introducer_nic, referral_source,
        work_type, biostar_id,
        epf_eligible, epf_number
      } = req.body;

      const photoPath = req.file ? `/uploads/employees/${req.file.filename}` : null;

      // Parse JSON data
      const educationData = education ? JSON.parse(education) : [];
      const experienceData = experience ? JSON.parse(experience) : [];
      const healthData = health ? JSON.parse(health) : {};
      const emergencyData = emergency ? JSON.parse(emergency) : [];

      // Check if NIC already exists in approved employees
      const [existingEmployee] = await connection.query(
        `SELECT e.employee_id FROM employees e 
         JOIN employee_personal ep ON e.personal_id = ep.personal_id 
         WHERE ep.nic_number = ?`,
        [nic_number]
      );

      if (existingEmployee.length > 0) {
        if (req.file) fs.unlinkSync(req.file.path);
        return res.status(409).json({ 
          error: "An employee with this NIC already exists" 
        });
      }

      // Check if NIC already has a pending request
      const [existingPending] = await connection.query(
        "SELECT id FROM pending_employees WHERE nic_number = ? AND status = 'pending'",
        [nic_number]
      );

      if (existingPending.length > 0) {
        if (req.file) fs.unlinkSync(req.file.path);
        return res.status(409).json({ 
          error: "A pending request with this NIC already exists" 
        });
      }

      // Validate biostar_id if provided
      let finalBiostarId = biostar_id;
      if (biostar_id) {
        const [existingBiostar] = await connection.query(
          "SELECT employee_id FROM employees WHERE biostar_id = ?",
          [biostar_id]
        );
        if (existingBiostar.length > 0) {
          if (req.file) fs.unlinkSync(req.file.path);
          return res.status(400).json({ error: "BioStar ID already exists. Please use a unique BioStar ID." });
        }
      }

      // Validate store code and get store_id
      const [storeRows] = await connection.query(
        "SELECT store_id FROM stores WHERE store_code = ?",
        [store_code]
      );

      if (storeRows.length === 0) {
        if (req.file) fs.unlinkSync(req.file.path);
        return res.status(400).json({ error: "Invalid store code" });
      }

      const store_id = storeRows[0].store_id;

      // Validate introducer if provided
      let introducer_id = null;
      if (introducer_nic) {
        const [introRows] = await connection.query(
          `SELECT e.employee_id
           FROM employees e
           JOIN employee_personal ep ON e.personal_id = ep.personal_id
           WHERE ep.nic_number = ?`,
          [introducer_nic]
        );
        if (introRows.length > 0) {
          introducer_id = introRows[0].employee_id;
        } else {
          if (req.file) fs.unlinkSync(req.file.path);
          return res.status(400).json({ error: "Introducer NIC not found" });
        }
      }

      // Start transaction
      await connection.beginTransaction();

      // Insert into pending_employees table
      await connection.query(
        `INSERT INTO pending_employees (
          nic_number, full_name, name_with_initials, grama_niladhari_division,
          permanent_address, temporary_address, phone, email, date_of_birth,
          age, civil_status, race, religion, travelling_method, gender,
          work_type, category, store_code, store_id, hire_date, photo_path,
          introducer_nic, introducer_id, referral_source, biostar_id,
          education_data, experience_data, health_data, emergency_data,
          epf_eligible, epf_number, status, submitted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          nic_number, 
          full_name, 
          name_with_initials || null,
          grama_niladhari_division || null,
          permanent_address || null, 
          temporary_address || null, 
          phone || null, 
          email || null,
          date_of_birth || null, 
          age || 0, 
          civil_status || 'Single', 
          race || 'Sinhala',
          religion || 'Buddhist', 
          travelling_method || 'Other', 
          gender,
          work_type || 'JB', 
          category || null, 
          store_code, 
          store_id, 
          hire_date, 
          photoPath,
          introducer_nic || null, 
          introducer_id || null, 
          referral_source || null, 
          finalBiostarId || null,
          JSON.stringify(educationData), 
          JSON.stringify(experienceData),
          JSON.stringify(healthData), 
          JSON.stringify(emergencyData),
          epf_eligible || 'No', 
          epf_number || null, 
          'pending', 
          new Date()
        ]
      );

      await connection.commit();
      
      res.status(201).json({ 
        message: "Employee registration submitted for approval successfully",
        status: "pending"
      });

    } catch (error) {
      await connection.rollback();
      if (req.file) fs.unlinkSync(req.file.path);
      console.error("Error submitting employee for approval:", error);
      res.status(500).json({ error: "Failed to submit employee for approval", details: error.message });
    } finally {
      connection.release();
    }
  });
};

// -----------------------------
// Get all pending employees (for admin)
// -----------------------------
exports.getPendingEmployees = async (req, res) => {
  try {
    const connection = await db.getConnection();
    
    const [pendingEmployees] = await connection.query(
      `SELECT * FROM pending_employees 
       WHERE status = 'pending' 
       ORDER BY submitted_at DESC`
    );
    
    connection.release();
    res.json(pendingEmployees);
  } catch (error) {
    console.error("Error fetching pending employees:", error);
    res.status(500).json({ error: "Failed to fetch pending employees" });
  }
};

// -----------------------------
// Get pending employee by ID
// -----------------------------
exports.getPendingEmployeeById = async (req, res) => {
  try {
    const { id } = req.params;
    const connection = await db.getConnection();
    
    const [pending] = await connection.query(
      "SELECT * FROM pending_employees WHERE id = ?",
      [id]
    );
    
    connection.release();
    
    if (pending.length === 0) {
      return res.status(404).json({ error: "Pending employee not found" });
    }
    
    res.json(pending[0]);
  } catch (error) {
    console.error("Error fetching pending employee:", error);
    res.status(500).json({ error: "Failed to fetch pending employee" });
  }
};

// -----------------------------
// Approve pending employee
// -----------------------------
// -----------------------------
// Approve pending employee - FIXED VERSION
// -----------------------------
exports.approveEmployee = async (req, res) => {
  const connection = await db.getConnection();
  
  try {
    const { id } = req.params;
    const { reviewed_by, review_notes } = req.body;

    console.log("Approving employee with ID:", id);
    console.log("Review notes:", review_notes);

    // Get pending employee data
    const [pendingRows] = await connection.query(
      "SELECT * FROM pending_employees WHERE id = ? AND status = 'pending'",
      [id]
    );

    if (pendingRows.length === 0) {
      connection.release();
      return res.status(404).json({ error: "Pending employee not found or already processed" });
    }

    const pending = pendingRows[0];
    console.log("Found pending employee:", pending.full_name);

    // Start transaction
    await connection.beginTransaction();

    // Insert into employee_personal
    const [personalResult] = await connection.query(
      `INSERT INTO employee_personal
      (nic_number, full_name, name_with_initials, grama_niladhari_division, 
       permanent_address, temporary_address, phone, email, date_of_birth, 
       age, civil_status, race, religion, travelling_method, photo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        pending.nic_number, 
        pending.full_name, 
        pending.name_with_initials,
        pending.grama_niladhari_division, 
        pending.permanent_address,
        pending.temporary_address, 
        pending.phone, 
        pending.email,
        pending.date_of_birth, 
        pending.age, 
        pending.civil_status,
        pending.race, 
        pending.religion, 
        pending.travelling_method,
        pending.photo_path
      ]
    );

    const personal_id = personalResult.insertId;
    console.log("Created employee_personal with ID:", personal_id);

    // Insert into employees
    await connection.query(
      `INSERT INTO employees 
       (personal_id, biostar_id, gender, category, store_id, hire_date, 
        status, introduced_by, referral_source, work_type, epf_eligible, epf_number)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        personal_id, 
        pending.biostar_id, 
        pending.gender, 
        pending.category,
        pending.store_id, 
        pending.hire_date, 
        "Active", 
        pending.introducer_id,
        pending.referral_source, 
        pending.work_type, 
        pending.epf_eligible || 'No',
        pending.epf_number
      ]
    );

    // Parse and insert education data
    try {
      const educationData = pending.education_data ? JSON.parse(pending.education_data) : [];
      console.log("Education data:", educationData.length, "records");
      
      for (let edu of educationData) {
        const [eduResult] = await connection.query(
          `INSERT INTO employee_education (personal_id, category, year, other_qualifications)
           VALUES (?, ?, ?, ?)`,
          [personal_id, edu.category || '', edu.year || '', edu.other_qualifications || '']
        );

        const edu_id = eduResult.insertId;

        if (edu.subjects && Array.isArray(edu.subjects) && edu.subjects.length > 0) {
          for (let subj of edu.subjects) {
            await connection.query(
              `INSERT INTO employee_education_subjects (edu_id, subject_name, grade)
               VALUES (?, ?, ?)`,
              [edu_id, subj.subject_name || '', subj.grade || '']
            );
          }
        }
      }
    } catch (e) {
      console.error("Error parsing education data:", e);
      // Continue with other inserts even if education fails
    }

    // Parse and insert experience data
    try {
      const experienceData = pending.experience_data ? JSON.parse(pending.experience_data) : [];
      console.log("Experience data:", experienceData.length, "records");
      
      for (let exp of experienceData) {
        await connection.query(
          `INSERT INTO employee_experience (personal_id, institution_name, date_of_joining, duration_of_service)
           VALUES (?, ?, ?, ?)`,
          [personal_id, exp.institution_name || '', exp.date_of_joining || null, exp.duration_of_service || '']
        );
      }
    } catch (e) {
      console.error("Error parsing experience data:", e);
    }

    // Parse and insert health data
    try {
      const healthData = pending.health_data ? JSON.parse(pending.health_data) : {};
      console.log("Health data:", healthData);
      
      await connection.query(
        `INSERT INTO employee_health (personal_id, serious_illness, physical_disabilities)
         VALUES (?, ?, ?)`,
        [personal_id, healthData.serious_illness || '', healthData.physical_disabilities || '']
      );
    } catch (e) {
      console.error("Error parsing health data:", e);
    }

    // Parse and insert emergency data
    try {
      const emergencyData = pending.emergency_data ? JSON.parse(pending.emergency_data) : [];
      console.log("Emergency data:", emergencyData.length, "records");
      
      for (let em of emergencyData) {
        await connection.query(
          `INSERT INTO employee_emergency (personal_id, name, custody, address, phone)
           VALUES (?, ?, ?, ?, ?)`,
          [personal_id, em.name || '', em.custody || '', em.address || '', em.phone || '']
        );
      }
    } catch (e) {
      console.error("Error parsing emergency data:", e);
    }

    // Update pending employee status
    await connection.query(
      `UPDATE pending_employees 
       SET status = 'approved', reviewed_by = ?, reviewed_at = ?, review_notes = ?
       WHERE id = ?`,
      [reviewed_by || 'Admin', new Date(), review_notes || null, id]
    );

    await connection.commit();
    console.log("Employee approved successfully with personal_id:", personal_id);
    
    res.json({ 
      message: "Employee approved successfully",
      employee_id: personal_id 
    });

  } catch (error) {
    await connection.rollback();
    console.error("Error approving employee:", error);
    console.error("Error stack:", error.stack);
    res.status(500).json({ 
      error: "Failed to approve employee", 
      details: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  } finally {
    connection.release();
  }
};
// -----------------------------
// Create employee directly (Admin/Proceser only) - bypasses approval
// -----------------------------
exports.createEmployeeDirect = async (req, res) => {
  const connection = await db.getConnection();

  upload(req, res, async (err) => {
    if (err) {
      console.error("File upload error:", err);
      return res.status(500).json({ error: "File upload failed" });
    }

    try {
      const {
        nic_number, full_name, name_with_initials,
        grama_niladhari_division,
        permanent_address, temporary_address,
        phone, email, date_of_birth, age, civil_status, race, religion,
        travelling_method, gender, store_code, hire_date, category, status,
        education, experience, health, emergency,
        introducer_nic, referral_source,
        work_type, biostar_id,
        epf_eligible, epf_number
      } = req.body;

      const photoPath = req.file ? `/uploads/employees/${req.file.filename}` : null;

      // Parse JSON data
      const educationData = education ? JSON.parse(education) : [];
      const experienceData = experience ? JSON.parse(experience) : [];
      const healthData = health ? JSON.parse(health) : {};
      const emergencyData = emergency ? JSON.parse(emergency) : [];

      // Check if NIC already exists
      const [existingEmployee] = await connection.query(
        `SELECT e.employee_id FROM employees e 
         JOIN employee_personal ep ON e.personal_id = ep.personal_id 
         WHERE ep.nic_number = ?`,
        [nic_number]
      );

      if (existingEmployee.length > 0) {
        if (req.file) fs.unlinkSync(req.file.path);
        return res.status(409).json({ 
          error: "An employee with this NIC already exists" 
        });
      }

      // Validate biostar_id if provided
      let finalBiostarId = biostar_id;
      if (biostar_id) {
        const [existingBiostar] = await connection.query(
          "SELECT employee_id FROM employees WHERE biostar_id = ?",
          [biostar_id]
        );
        if (existingBiostar.length > 0) {
          if (req.file) fs.unlinkSync(req.file.path);
          return res.status(400).json({ error: "BioStar ID already exists. Please use a unique BioStar ID." });
        }
      } else {
        // If no biostar_id provided, use NIC number as fallback
        finalBiostarId = nic_number;
        
        const [existingNicAsBiostar] = await connection.query(
          "SELECT employee_id FROM employees WHERE biostar_id = ?",
          [nic_number]
        );
        if (existingNicAsBiostar.length > 0) {
          return res.status(400).json({ error: "NIC number is already used as BioStar ID. Please provide a unique BioStar ID." });
        }
      }

      // Validate store code and get store_id
      const [storeRows] = await connection.query(
        "SELECT store_id FROM stores WHERE store_code = ?",
        [store_code]
      );

      if (storeRows.length === 0) {
        if (req.file) fs.unlinkSync(req.file.path);
        return res.status(400).json({ error: "Invalid store code" });
      }

      const store_id = storeRows[0].store_id;

      // Validate introducer if provided
      let introducer_id = null;
      if (introducer_nic) {
        const [introRows] = await connection.query(
          `SELECT e.employee_id
           FROM employees e
           JOIN employee_personal ep ON e.personal_id = ep.personal_id
           WHERE ep.nic_number = ?`,
          [introducer_nic]
        );
        if (introRows.length > 0) {
          introducer_id = introRows[0].employee_id;
        } else {
          if (req.file) fs.unlinkSync(req.file.path);
          return res.status(400).json({ error: "Introducer NIC not found" });
        }
      }

      // Start transaction
      await connection.beginTransaction();

      // Insert into employee_personal
      const [personalResult] = await connection.query(
        `INSERT INTO employee_personal
        (nic_number, full_name, name_with_initials, grama_niladhari_division, permanent_address, temporary_address,
         phone, email, date_of_birth, age, civil_status, race, religion, travelling_method, photo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          nic_number, full_name, name_with_initials,
          grama_niladhari_division || "",
          permanent_address || "", temporary_address || "",
          phone || "", email || "", date_of_birth || null,
          age || 0, civil_status || 'Single', race || 'Sinhala',
          religion || 'Buddhist', travelling_method || 'Other',
          photoPath
        ]
      );

      const personal_id = personalResult.insertId;

      // Insert into employees
      await connection.query(
        `INSERT INTO employees 
         (personal_id, biostar_id, gender, category, store_id, hire_date, status, introduced_by, referral_source, work_type, epf_eligible, epf_number)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [personal_id, finalBiostarId, gender, category, store_id, hire_date, status || "Active", introducer_id, referral_source || null, work_type || 'JB', epf_eligible || 'No', epf_number || null]
      );

      // Insert Education
      if (educationData && Array.isArray(educationData)) {
        for (let edu of educationData) {
          const [eduResult] = await connection.query(
            `INSERT INTO employee_education (personal_id, category, year, other_qualifications)
             VALUES (?, ?, ?, ?)`,
            [personal_id, edu.category, edu.year, edu.other_qualifications || ""]
          );

          const edu_id = eduResult.insertId;

          if (edu.subjects && Array.isArray(edu.subjects)) {
            for (let subj of edu.subjects) {
              await connection.query(
                `INSERT INTO employee_education_subjects (edu_id, subject_name, grade)
                 VALUES (?, ?, ?)`,
                [edu_id, subj.subject_name, subj.grade]
              );
            }
          }
        }
      }

      // Insert Experience
      if (experienceData && Array.isArray(experienceData)) {
        for (let exp of experienceData) {
          await connection.query(
            `INSERT INTO employee_experience (personal_id, institution_name, date_of_joining, duration_of_service)
             VALUES (?, ?, ?, ?)`,
            [personal_id, exp.institution_name, exp.date_of_joining, exp.duration_of_service]
          );
        }
      }

      // Insert Health
      if (healthData) {
        await connection.query(
          `INSERT INTO employee_health (personal_id, serious_illness, physical_disabilities)
           VALUES (?, ?, ?)`,
          [personal_id, healthData.serious_illness || '', healthData.physical_disabilities || '']
        );
      }

      // Insert Emergency Contacts
      if (emergencyData && Array.isArray(emergencyData)) {
        for (let em of emergencyData) {
          await connection.query(
            `INSERT INTO employee_emergency (personal_id, name, custody, address, phone)
             VALUES (?, ?, ?, ?, ?)`,
            [personal_id, em.name, em.custody, em.address, em.phone]
          );
        }
      }

      await connection.commit();
      res.status(201).json({ 
        message: "Employee created successfully", 
        personal_id,
        biostar_id: finalBiostarId 
      });

    } catch (error) {
      await connection.rollback();
      if (req.file) fs.unlinkSync(req.file.path);
      console.error("Error creating employee directly:", error);
      res.status(500).json({ error: "Failed to create employee", details: error.message });
    } finally {
      connection.release();
    }
  });
};
// -----------------------------
// Reject pending employee
// -----------------------------
exports.rejectEmployee = async (req, res) => {
  const connection = await db.getConnection();
  
  try {
    const { id } = req.params;
    const { reviewed_by, review_notes } = req.body;

    await connection.query(
      `UPDATE pending_employees 
       SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, review_notes = ?
       WHERE id = ? AND status = 'pending'`,
      [reviewed_by || 'Admin', new Date(), review_notes || null, id]
    );

    res.json({ message: "Employee registration rejected" });
  } catch (error) {
    console.error("Error rejecting employee:", error);
    res.status(500).json({ error: "Failed to reject employee" });
  } finally {
    connection.release();
  }
};

// -----------------------------
// Get all employees
// -----------------------------
exports.getAllEmployees = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT e.employee_id, ep.personal_id, ep.full_name, ep.nic_number, ep.phone, ep.email, ep.name_with_initials,
              ep.grama_niladhari_division, ep.photo, ep.age, e.gender, e.hire_date, e.status, e.category, e.work_type, e.biostar_id, e.epf_eligible, e.epf_number, s.store_code
       FROM employees e
       JOIN employee_personal ep ON e.personal_id = ep.personal_id
       LEFT JOIN stores s ON e.store_id = s.store_id`
    );
    res.json(rows);
  } catch (error) {
    console.error("Error fetching employees:", error);
    res.status(500).json({ error: "Failed to fetch employees" });
  }
};

// -----------------------------
// Get employee by ID with all related data
// -----------------------------
exports.getEmployeeById = async (req, res) => {
  const { id } = req.params;
  const connection = await db.getConnection();
  
  try {
    await connection.beginTransaction();
    
    // Get personal info
    const [personalRows] = await connection.query(
      `SELECT * FROM employee_personal WHERE personal_id = ?`,
      [id]
    );
    
    if (personalRows.length === 0) {
      return res.status(404).json({ error: "Employee not found" });
    }
    
    const employee = personalRows[0];
    
    // Get employment info
    const [employmentRows] = await connection.query(
      `SELECT e.*, s.store_code 
       FROM employees e 
       LEFT JOIN stores s ON e.store_id = s.store_id 
       WHERE e.personal_id = ?`,
      [id]
    );
    
    if (employmentRows.length > 0) {
      Object.assign(employee, employmentRows[0]);
    }
    
    // Get education info
    const [educationRows] = await connection.query(
      `SELECT * FROM employee_education WHERE personal_id = ?`,
      [id]
    );
    
    employee.education = educationRows;
    
    // Get experience info
    const [experienceRows] = await connection.query(
      `SELECT * FROM employee_experience WHERE personal_id = ?`,
      [id]
    );
    
    employee.experience = experienceRows;
    
    // Get health info
    const [healthRows] = await connection.query(
      `SELECT * FROM employee_health WHERE personal_id = ?`,
      [id]
    );
    
    if (healthRows.length > 0) {
      employee.health = healthRows[0];
    }
    
    // Get emergency contacts
    const [emergencyRows] = await connection.query(
      `SELECT * FROM employee_emergency WHERE personal_id = ?`,
      [id]
    );
    
    employee.emergency = emergencyRows;
    
    await connection.commit();
    res.json(employee);
    
  } catch (error) {
    await connection.rollback();
    console.error("Error fetching employee:", error);
    res.status(500).json({ error: "Failed to fetch employee" });
  } finally {
    connection.release();
  }
};

// -----------------------------
// Delete employee (cascade)
// -----------------------------
exports.deleteEmployee = async (req, res) => {
  const { id } = req.params;
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    
    // Get photo path before deletion
    const [personalRows] = await connection.query(
      "SELECT photo FROM employee_personal WHERE personal_id = ?",
      [id]
    );
    
    // Delete employee data
    await connection.query(`DELETE FROM employee_personal WHERE personal_id = ?`, [id]);
    
    // Delete photo file if exists
    if (personalRows.length > 0 && personalRows[0].photo) {
      const photoPath = path.join(__dirname, '../public', personalRows[0].photo);
      if (fs.existsSync(photoPath)) {
        fs.unlinkSync(photoPath);
      }
    }
    
    await connection.commit();
    res.json({ message: "Employee and all related data deleted successfully" });
  } catch (error) {
    await connection.rollback();
    console.error("Error deleting employee:", error);
    res.status(500).json({ error: "Failed to delete employee", details: error.message });
  } finally {
    connection.release();
  }
};

// -----------------------------
// Update employee - FIXED VERSION
// -----------------------------
exports.updateEmployee = async (req, res) => {
  const { id } = req.params;
  const connection = await db.getConnection();
  
  try {
    await connection.beginTransaction();
    
    const {
      // Personal info
      full_name, name_with_initials, nic_number,
      grama_niladhari_division,
      phone, email,
      date_of_birth, age, civil_status, race, religion, travelling_method,
      permanent_address, temporary_address,
      
      // Employment info
      gender, category, work_type, status, hire_date, store_code,
      referral_source, introduced_by, biostar_id,
      
      // EPF fields
      epf_eligible, epf_number,
      
      // Arrays
      education, experience, health, emergency
    } = req.body;

    console.log("Updating employee with data:", { 
      personal_id: id, 
      epf_eligible, 
      epf_number,
      biostar_id,
      grama_niladhari_division
    });

    // Validate biostar_id during update
    if (biostar_id) {
      // Check if biostar_id already exists (excluding current employee)
      const [existingBiostar] = await connection.query(
        "SELECT employee_id FROM employees WHERE biostar_id = ? AND personal_id != ?",
        [biostar_id, id]
      );
      if (existingBiostar.length > 0) {
        return res.status(400).json({ error: "BioStar ID already exists. Please use a unique BioStar ID." });
      }
    }

    // Format dates for MySQL
    const formatDateForMySQL = (dateString) => {
      if (!dateString) return null;
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
        return dateString;
      }
      if (dateString.includes('T')) {
        return dateString.split('T')[0];
      }
      return null;
    };

    const formattedDateOfBirth = formatDateForMySQL(date_of_birth);
    const formattedHireDate = formatDateForMySQL(hire_date);

    // Update employee_personal
    await connection.query(
      `UPDATE employee_personal SET 
        full_name = ?, name_with_initials = ?, nic_number = ?, 
        grama_niladhari_division = ?, phone = ?, email = ?,
        date_of_birth = ?, age = ?, civil_status = ?, race = ?, religion = ?, 
        travelling_method = ?, permanent_address = ?, temporary_address = ?
       WHERE personal_id = ?`,
      [
        full_name, name_with_initials, nic_number,
        grama_niladhari_division || "", phone, email,
        formattedDateOfBirth, age, civil_status, race, religion, travelling_method,
        permanent_address, temporary_address, id
      ]
    );

    // Get store_id from store_code
    let store_id = null;
    if (store_code) {
      const [storeRows] = await connection.query(
        "SELECT store_id FROM stores WHERE store_code = ?",
        [store_code]
      );
      if (storeRows.length > 0) {
        store_id = storeRows[0].store_id;
      }
    }

    // Use provided biostar_id or fallback to nic_number
    const finalBiostarId = biostar_id || nic_number;

    // Update employees table
    await connection.query(
      `UPDATE employees SET 
        gender = ?, category = ?, work_type = ?, status = ?, hire_date = ?,
        store_id = ?, referral_source = ?, introduced_by = ?, biostar_id = ?,
        epf_eligible = ?, epf_number = ?
       WHERE personal_id = ?`,
      [
        gender, category, work_type, status, formattedHireDate,
        store_id, referral_source, introduced_by, finalBiostarId,
        epf_eligible || 'No', epf_number || null, id
      ]
    );

    // Handle education updates
    await connection.query(
      "DELETE FROM employee_education WHERE personal_id = ?",
      [id]
    );
    
    if (education && Array.isArray(education)) {
      for (const edu of education) {
        await connection.query(
          `INSERT INTO employee_education 
           (personal_id, category, year, other_qualifications)
           VALUES (?, ?, ?, ?)`,
          [id, edu.category, edu.year, edu.other_qualifications || '']
        );
        
        // Handle subjects if they exist
        if (edu.subjects && Array.isArray(edu.subjects)) {
          const [eduResult] = await connection.query(
            "SELECT LAST_INSERT_ID() as edu_id"
          );
          const edu_id = eduResult[0].edu_id;
          
          for (const subj of edu.subjects) {
            await connection.query(
              `INSERT INTO employee_education_subjects (edu_id, subject_name, grade)
               VALUES (?, ?, ?)`,
              [edu_id, subj.subject_name, subj.grade]
            );
          }
        }
      }
    }

    // Handle experience updates
    await connection.query(
      "DELETE FROM employee_experience WHERE personal_id = ?",
      [id]
    );
    
    if (experience && Array.isArray(experience)) {
      for (const exp of experience) {
        const formattedJoiningDate = formatDateForMySQL(exp.date_of_joining);
        await connection.query(
          `INSERT INTO employee_experience 
           (personal_id, institution_name, date_of_joining, duration_of_service)
           VALUES (?, ?, ?, ?)`,
          [id, exp.institution_name, formattedJoiningDate, exp.duration_of_service || '']
        );
      }
    }

    // Handle health updates
    await connection.query(
      "DELETE FROM employee_health WHERE personal_id = ?",
      [id]
    );
    
    if (health && (health.serious_illness || health.physical_disabilities)) {
      await connection.query(
        `INSERT INTO employee_health 
         (personal_id, serious_illness, physical_disabilities)
         VALUES (?, ?, ?)`,
        [id, health.serious_illness || '', health.physical_disabilities || '']
      );
    }

    // Handle emergency contacts updates
    await connection.query(
      "DELETE FROM employee_emergency WHERE personal_id = ?",
      [id]
    );
    
    if (emergency && Array.isArray(emergency)) {
      for (const contact of emergency) {
        if (contact.name || contact.phone) {
          await connection.query(
            `INSERT INTO employee_emergency 
             (personal_id, name, custody, phone, address)
             VALUES (?, ?, ?, ?, ?)`,
            [id, contact.name || '', contact.custody || '', contact.phone || '', contact.address || '']
          );
        }
      }
    }

    await connection.commit();
    
    const responseData = {
      message: "Employee updated successfully", 
      biostar_id: finalBiostarId,
      grama_niladhari_division: grama_niladhari_division || ""
    };

    if (epf_eligible !== undefined) {
      responseData.epf_eligible = epf_eligible;
    }
    if (epf_number !== undefined) {
      responseData.epf_number = epf_number;
    }

    res.json(responseData);

  } catch (error) {
    await connection.rollback();
    console.error("Error updating employee:", error);
    res.status(500).json({ 
      error: "Failed to update employee",
      details: error.message 
    });
  } finally {
    connection.release();
  }
};

// -----------------------------
// Update EPF status only
// -----------------------------
exports.updateEPFStatus = async (req, res) => {
  const { id } = req.params; // This should be personal_id
  const { epf_eligible, epf_number } = req.body;

  console.log("EPF Update Request:", { 
    personal_id: id, 
    epf_eligible, 
    epf_number 
  });

  try {
    const [result] = await db.query(
      `UPDATE employees SET 
        epf_eligible = ?, epf_number = ?
       WHERE personal_id = ?`,
      [epf_eligible || 'No', epf_number || null, id]
    );

    console.log("EPF update result:", result);

    if (result.affectedRows === 0) {
      return res.status(404).json({ 
        error: "Employee not found with the provided personal_id" 
      });
    }

    res.json({ 
      success: true,
      message: "EPF status updated successfully",
      epf_eligible,
      epf_number 
    });
  } catch (error) {
    console.error("Error updating EPF status:", error);
    res.status(500).json({ 
      error: "Failed to update EPF status",
      details: error.message 
    });
  }
};

// -----------------------------
// Get employees by EPF eligibility
// -----------------------------
exports.getEmployeesByEPFEligibility = async (req, res) => {
  const { epf_eligible } = req.params;

  try {
    const [rows] = await db.query(
      `SELECT e.employee_id, ep.personal_id, ep.full_name, ep.nic_number, ep.phone, ep.email,
              ep.grama_niladhari_division, ep.photo, e.gender, e.hire_date, e.status, e.category, e.work_type, e.biostar_id, 
              e.epf_eligible, e.epf_number, s.store_code
       FROM employees e
       JOIN employee_personal ep ON e.personal_id = ep.personal_id
       LEFT JOIN stores s ON e.store_id = s.store_id
       WHERE e.epf_eligible = ? AND e.status = 'Active'
       ORDER BY ep.full_name ASC`,
      [epf_eligible]
    );
    res.json(rows);
  } catch (error) {
    console.error("Error fetching employees by EPF eligibility:", error);
    res.status(500).json({ error: "Failed to fetch employees" });
  }
};

// -----------------------------
// Get EPF report
// -----------------------------
exports.getEPFReport = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT 
        COUNT(*) as total_employees,
        SUM(CASE WHEN epf_eligible = 'Yes' THEN 1 ELSE 0 END) as epf_eligible_count,
        SUM(CASE WHEN epf_eligible = 'No' THEN 1 ELSE 0 END) as epf_not_eligible_count,
        SUM(CASE WHEN epf_number IS NOT NULL THEN 1 ELSE 0 END) as epf_number_assigned_count
       FROM employees 
       WHERE status = 'Active'`
    );

    const [details] = await db.query(
      `SELECT e.employee_id, ep.full_name, ep.nic_number, ep.grama_niladhari_division, e.epf_eligible, e.epf_number, 
              s.store_code, e.hire_date
       FROM employees e
       JOIN employee_personal ep ON e.personal_id = ep.personal_id
       LEFT JOIN stores s ON e.store_id = s.store_id
       WHERE e.status = 'Active'
       ORDER BY e.epf_eligible DESC, ep.full_name ASC`
    );

    res.json({
      summary: rows[0],
      details: details
    });
  } catch (error) {
    console.error("Error generating EPF report:", error);
    res.status(500).json({ error: "Failed to generate EPF report" });
  }
};

// -----------------------------
// Update employee photo only
// -----------------------------
exports.updateEmployeePhoto = async (req, res) => {
  const { id } = req.params; // personal_id

  upload(req, res, async (err) => {
    if (err) {
      console.error("File upload error:", err);
      return res.status(500).json({ error: err.message });
    }

    if (!req.file) {
      return res.status(400).json({ error: "No photo file provided" });
    }

    const connection = await db.getConnection();
    
    try {
      await connection.beginTransaction();

      // Get current photo path to delete old file
      const [currentRows] = await connection.query(
        "SELECT photo FROM employee_personal WHERE personal_id = ?",
        [id]
      );

      if (currentRows.length === 0) {
        fs.unlinkSync(req.file.path);
        return res.status(404).json({ error: "Employee not found" });
      }

      let currentPhoto = currentRows[0].photo;

      if (currentPhoto && Buffer.isBuffer(currentPhoto)) {
        currentPhoto = currentPhoto.toString('utf8');
      }

      if (currentPhoto && typeof currentPhoto === 'string') {
        const oldPhotoPath = path.join(__dirname, '../public', currentPhoto);
        if (fs.existsSync(oldPhotoPath)) {
          fs.unlinkSync(oldPhotoPath);
        }
      }

      const photoPath = `/uploads/employees/${req.file.filename}`;
      
      await connection.query(
        "UPDATE employee_personal SET photo = ? WHERE personal_id = ?",
        [photoPath, id]
      );

      await connection.commit();
      
      res.json({ 
        message: "Employee photo updated successfully", 
        photoPath: photoPath,
        filename: req.file.filename
      });

    } catch (error) {
      await connection.rollback();
      if (req.file) fs.unlinkSync(req.file.path);
      console.error("Error updating employee photo:", error);
      res.status(500).json({ error: "Failed to update employee photo", details: error.message });
    } finally {
      connection.release();
    }
  });
};

// -----------------------------
// Delete employee photo only
// -----------------------------
exports.deleteEmployeePhoto = async (req, res) => {
  const { id } = req.params; // personal_id

  const connection = await db.getConnection();
  
  try {
    await connection.beginTransaction();

    const [currentRows] = await connection.query(
      "SELECT photo FROM employee_personal WHERE personal_id = ?",
      [id]
    );

    if (currentRows.length === 0) {
      return res.status(404).json({ error: "Employee not found" });
    }

    const currentPhoto = currentRows[0].photo;

    if (!currentPhoto) {
      return res.status(400).json({ error: "Employee has no photo to delete" });
    }

    const photoPath = path.join(__dirname, '../public', currentPhoto);
    if (fs.existsSync(photoPath)) {
      fs.unlinkSync(photoPath);
    }

    await connection.query(
      "UPDATE employee_personal SET photo = NULL WHERE personal_id = ?",
      [id]
    );

    await connection.commit();
    
    res.json({ message: "Employee photo deleted successfully" });

  } catch (error) {
    await connection.rollback();
    console.error("Error deleting employee photo:", error);
    res.status(500).json({ error: "Failed to delete employee photo", details: error.message });
  } finally {
    connection.release();
  }
};

// -----------------------------
// Get employee photo
// -----------------------------
exports.getEmployeePhoto = async (req, res) => {
  const { id } = req.params; // personal_id

  try {
    const [rows] = await db.query(
      "SELECT photo FROM employee_personal WHERE personal_id = ?",
      [id]
    );

    if (rows.length === 0 || !rows[0].photo) {
      return res.status(404).json({ error: "Employee photo not found" });
    }

    const photoPath = path.join(__dirname, '../public', rows[0].photo);
    
    if (!fs.existsSync(photoPath)) {
      return res.status(404).json({ error: "Photo file not found" });
    }

    res.sendFile(photoPath);

  } catch (error) {
    console.error("Error fetching employee photo:", error);
    res.status(500).json({ error: "Failed to fetch employee photo" });
  }
};

// -----------------------------
// Get employee photo info (path only)
// -----------------------------
exports.getEmployeePhotoInfo = async (req, res) => {
  const { id } = req.params; // personal_id

  try {
    const [rows] = await db.query(
      "SELECT photo FROM employee_personal WHERE personal_id = ?",
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: "Employee not found" });
    }

    const photoInfo = {
      hasPhoto: !!rows[0].photo,
      photoPath: rows[0].photo
    };

    res.json(photoInfo);

  } catch (error) {
    console.error("Error fetching employee photo info:", error);
    res.status(500).json({ error: "Failed to fetch employee photo info" });
  }
};

// -----------------------------
// Check biostar_id availability
// -----------------------------
exports.checkBiostarId = async (req, res) => {
  const { biostar_id } = req.params;
  const { exclude_employee_id } = req.query;
  
  try {
    let query = "SELECT employee_id FROM employees WHERE biostar_id = ?";
    let params = [biostar_id];
    
    if (exclude_employee_id) {
      query += " AND employee_id != ?";
      params.push(exclude_employee_id);
    }
    
    const [rows] = await db.query(query, params);
    
    res.json({ 
      available: rows.length === 0,
      exists: rows.length > 0 
    });
  } catch (error) {
    console.error("Error checking biostar_id:", error);
    res.status(500).json({ error: "Failed to check BioStar ID" });
  }
};

// -----------------------------
// Get all stores
// -----------------------------
exports.getAllStores = async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT store_id, store_code, store_name FROM stores ORDER BY store_name ASC"
    );
    res.json(rows);
  } catch (error) {
    console.error("Error fetching stores:", error);
    res.status(500).json({ error: "Failed to fetch stores" });
  }
};

// -----------------------------
// Search by NIC
// -----------------------------
exports.searchEmployeesByNIC = async (req, res) => {
  const { nic } = req.query;
  if (!nic) return res.status(400).json({ error: "NIC parameter is required" });

  try {
    const [rows] = await db.query(
      `SELECT e.employee_id, ep.personal_id, ep.full_name, ep.nic_number, ep.phone, ep.email,
              ep.grama_niladhari_division, ep.photo, ep.age, e.gender, e.hire_date, e.status, e.category, e.work_type, e.biostar_id, e.epf_eligible, e.epf_number, s.store_code
       FROM employees e
       JOIN employee_personal ep ON e.personal_id = ep.personal_id
       LEFT JOIN stores s ON e.store_id = s.store_id
       WHERE ep.nic_number LIKE ?`,
      [`%${nic}%`]
    );
    res.json(rows);
  } catch (error) {
    console.error("Error searching employees:", error);
    res.status(500).json({ error: "Failed to search employees" });
  }
};

// -----------------------------
// Filter employees
// -----------------------------
exports.filterEmployees = async (req, res) => {
  const { category, store_code, status, work_type, epf_eligible, grama_niladhari_division } = req.query;
  try {
    let query = `
      SELECT e.employee_id, ep.personal_id, ep.full_name, ep.nic_number, ep.phone, ep.email,
             ep.grama_niladhari_division, ep.photo, ep.age, e.gender, e.hire_date, e.status, e.category, e.work_type, e.biostar_id, e.epf_eligible, e.epf_number, s.store_code
      FROM employees e
      JOIN employee_personal ep ON e.personal_id = ep.personal_id
      LEFT JOIN stores s ON e.store_id = s.store_id
      WHERE 1=1
    `;
    const params = [];

    if (category) { query += " AND e.category = ?"; params.push(category); }
    if (store_code) { query += " AND s.store_code = ?"; params.push(store_code); }
    if (status) { query += " AND e.status = ?"; params.push(status); }
    if (work_type) { query += " AND e.work_type = ?"; params.push(work_type); }
    if (epf_eligible) { query += " AND e.epf_eligible = ?"; params.push(epf_eligible); }
    if (grama_niladhari_division) { query += " AND ep.grama_niladhari_division LIKE ?"; params.push(`%${grama_niladhari_division}%`); }

    const [rows] = await db.query(query, params);
    res.json(rows);
  } catch (error) {
    console.error("Error filtering employees:", error);
    res.status(500).json({ error: "Failed to filter employees" });
  }
};

// -----------------------------
// Search employee by NIC (single result)
// -----------------------------
exports.searchEmployeeByNIC = async (req, res) => {
  const { nic } = req.params;
  
  try {
    const [rows] = await db.query(`
      SELECT e.employee_id, ep.full_name, ep.grama_niladhari_division, e.category, e.gender, e.work_type, e.biostar_id, e.epf_eligible, e.epf_number, s.store_code
      FROM employees e
      JOIN employee_personal ep ON e.personal_id = ep.personal_id
      JOIN stores s ON e.store_id = s.store_id
      WHERE ep.nic_number = ? AND e.status = 'Active'
    `, [nic]);
    
    if (rows.length > 0) {
      res.json(rows[0]);
    } else {
      res.status(404).json({ error: 'Employee not found' });
    }
  } catch (error) {
    console.error('Error searching employee:', error);
    res.status(500).json({ error: error.message });
  }
};

// -----------------------------
// Get all grama niladhari divisions (for dropdown)
// -----------------------------
exports.getAllGramaNiladhariDivisions = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT DISTINCT grama_niladhari_division 
       FROM employee_personal 
       WHERE grama_niladhari_division IS NOT NULL 
       AND grama_niladhari_division != ''
       ORDER BY grama_niladhari_division ASC`
    );
    const divisions = rows.map(row => row.grama_niladhari_division);
    res.json(divisions);
  } catch (error) {
    console.error("Error fetching grama niladhari divisions:", error);
    res.status(500).json({ error: "Failed to fetch grama niladhari divisions" });
  }
};

// -----------------------------
// Get employees by grama niladhari division
// -----------------------------
exports.getEmployeesByGramaNiladhariDivision = async (req, res) => {
  const { division } = req.params;
  
  try {
    const [rows] = await db.query(
      `SELECT e.employee_id, ep.personal_id, ep.full_name, ep.nic_number, ep.phone, ep.email,
              ep.grama_niladhari_division, ep.photo, ep.age, e.gender, e.hire_date, e.status, e.category, e.work_type, e.biostar_id, e.epf_eligible, e.epf_number, s.store_code
       FROM employees e
       JOIN employee_personal ep ON e.personal_id = ep.personal_id
       LEFT JOIN stores s ON e.store_id = s.store_id
       WHERE ep.grama_niladhari_division = ? AND e.status = 'Active'
       ORDER BY ep.full_name ASC`,
      [division]
    );
    res.json(rows);
  } catch (error) {
    console.error("Error fetching employees by grama niladhari division:", error);
    res.status(500).json({ error: "Failed to fetch employees" });
  }
};