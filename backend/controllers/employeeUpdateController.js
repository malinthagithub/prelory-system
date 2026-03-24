// backend/controllers/employeeUpdateController.js
const db = require("../config/db");

/**
 * Update employee category and store with history tracking
 * - OLD category moves to employee_category_history
 * - NEW category goes to employees table
 */
exports.updateCategoryAndStore = async (req, res) => {
  const { id } = req.params;
  const { category, store_code } = req.body;

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    // Find store_id from store_code
    let store_id = null;
    if (store_code) {
      const [rows] = await connection.query(
        "SELECT store_id FROM stores WHERE store_code = ?",
        [store_code]
      );
      if (rows.length > 0) {
        store_id = rows[0].store_id;
      } else {
        await connection.rollback();
        return res.status(400).json({ error: `Store with code ${store_code} not found` });
      }
    }

    // Get current employee data BEFORE updating
    const [currentEmployee] = await connection.query(
      `SELECT e.employee_id, e.category as current_category, e.store_id, 
              ep.full_name, ep.personal_id
       FROM employees e 
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id
       WHERE e.personal_id = ?`,
      [id]
    );

    if (currentEmployee.length === 0) {
      await connection.rollback();
      return res.status(404).json({ error: "Employee not found" });
    }

    const employeeId = currentEmployee[0].employee_id;
    const oldCategory = currentEmployee[0].current_category; // This is the category currently in employees table
    const currentStoreId = currentEmployee[0].store_id;
    const employeeName = currentEmployee[0].full_name || 'Unknown';
    
    // Get current date for effective_date
    const now = new Date();
    const effectiveDate = now.toISOString().split('T')[0]; // YYYY-MM-DD format
    const effectiveDateTime = now.toISOString().slice(0, 19).replace('T', ' '); // For created_at

    console.log(`📝 Updating employee ${employeeId} (${employeeName})`);
    console.log(`   OLD category (in employees): ${oldCategory}`);
    console.log(`   NEW category: ${category}`);
    console.log(`   Current store: ${currentStoreId}, New store: ${store_id}`);
    console.log(`   Effective date: ${effectiveDate}`);

    // ✅ STEP 1: If category is changing, move OLD category to history
    if (category && category !== oldCategory) {
      console.log(`🔄 Moving OLD category "${oldCategory}" to history table`);
      
      // Make sure the category_history table exists
      await connection.query(`
        CREATE TABLE IF NOT EXISTS employee_category_history (
          id INT PRIMARY KEY AUTO_INCREMENT,
          employee_id INT NOT NULL,
          category VARCHAR(50) NOT NULL,
          effective_date DATE NOT NULL,
          changed_by VARCHAR(100) DEFAULT 'system',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (employee_id) REFERENCES employees(employee_id),
          INDEX idx_employee_category_date (employee_id, effective_date)
        )
      `);

      // ✅ Insert the OLD category into history (the one being replaced)
      const [historyResult] = await connection.query(
        `INSERT INTO employee_category_history 
         (employee_id, category, effective_date, changed_by, created_at) 
         VALUES (?, ?, ?, ?, ?)`,
        [employeeId, oldCategory, effectiveDate, 'admin', effectiveDateTime]
      );
      
      console.log(`✅ OLD category "${oldCategory}" recorded in history with ID: ${historyResult.insertId}`);
      
      // ✅ STEP 2: Update employees table with NEW category
      console.log(`🔄 Updating employees table with NEW category "${category}"`);
      
    } else if (category && category === oldCategory) {
      console.log(`ℹ️ Category unchanged (same value), no history record needed`);
    }

    // ✅ TRACK STORE CHANGE HISTORY (if store is changing)
    // ✅ TRACK STORE CHANGE HISTORY (if store is changing)
if (store_id && store_id !== currentStoreId) {
  console.log(`🔄 Store changing from "${currentStoreId}" to "${store_id}"`);

  // Create store history table if it doesn't exist
  await connection.query(`
    CREATE TABLE IF NOT EXISTS employee_store_history (
      id INT PRIMARY KEY AUTO_INCREMENT,
      employee_id INT NOT NULL,
      store_id INT NOT NULL,
      effective_date DATE NOT NULL,
      changed_by VARCHAR(100) DEFAULT 'system',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (employee_id) REFERENCES employees(employee_id),
      FOREIGN KEY (store_id) REFERENCES stores(store_id),
      INDEX idx_employee_store_date (employee_id, effective_date)
    )
  `);

  // ✅ INSERT OLD STORE (current store before change)
  const [storeHistoryResult] = await connection.query(
    `INSERT INTO employee_store_history 
     (employee_id, store_id, effective_date, changed_by, created_at) 
     VALUES (?, ?, ?, ?, ?)`,
    [employeeId, currentStoreId, effectiveDate, 'admin', effectiveDateTime]
  );

  console.log(`✅ OLD store "${currentStoreId}" recorded in history with ID: ${storeHistoryResult.insertId}`);
}

    // Build update query for employees table
    let updateFields = [];
    let updateValues = [];
    
    if (category) {
      updateFields.push("category = ?");
      updateValues.push(category); // NEW category goes to employees table
    }
    
    if (store_id) {
      updateFields.push("store_id = ?");
      updateValues.push(store_id);
    }
    
    // Only proceed if there's something to update
    if (updateFields.length > 0) {
      updateValues.push(id); // for WHERE personal_id = ?
      
      const updateQuery = `UPDATE employees SET ${updateFields.join(', ')} WHERE personal_id = ?`;
      
      console.log(`📝 Executing update query: ${updateQuery}`);
      console.log(`📝 With values:`, updateValues);
      
      const [updateResult] = await connection.query(updateQuery, updateValues);
      
      console.log(`✅ Employees table updated, affected rows: ${updateResult.affectedRows}`);
      console.log(`✅ NEW category in employees table is now: ${category || 'unchanged'}`);
    } else {
      console.log(`ℹ️ No changes to update`);
    }

    await connection.commit();
    
    // Prepare response message
    const changes = [];
    if (category && category !== oldCategory) {
      changes.push(`category changed from "${oldCategory}" to "${category}" (old category saved to history)`);
    }
    if (store_id && store_id !== currentStoreId) {
      changes.push(`store changed to ${store_code}`);
    }
    
    const message = changes.length > 0 
      ? `Employee updated: ${changes.join(' and ')}` 
      : 'No changes were made (values are the same)';
    
    // ✅ Fetch complete history to return
    const [fullHistory] = await connection.query(
      `SELECT * FROM employee_category_history 
       WHERE employee_id = ? 
       ORDER BY effective_date DESC, created_at DESC`,
      [employeeId]
    );

    res.json({ 
      success: true,
      message: message,
      data: {
        employeeId,
        employeeName,
        currentCategory: category || oldCategory, // What's now in employees table
        previousCategory: oldCategory, // What was in employees table before
        changes: {
          categoryChanged: category && category !== oldCategory,
          storeChanged: store_id && store_id !== currentStoreId,
          oldCategory: oldCategory,
          newCategory: category || oldCategory,
          oldStore: currentStoreId,
          newStore: store_id || currentStoreId,
          storeCode: store_code || null
        },
        effectiveDate: effectiveDate,
        historyCount: fullHistory.length,
        historyRecorded: {
          category: category && category !== oldCategory,
          store: store_id && store_id !== currentStoreId
        }
      }
    });
    
  } catch (error) {
    await connection.rollback();
    console.error("❌ Error updating category/store:", error);
    res.status(500).json({
      success: false,
      error: "Failed to update category/store",
      details: error.message,
    });
  } finally {
    connection.release();
  }
};