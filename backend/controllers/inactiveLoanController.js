const db = require('../config/db');

// Get inactive employees with active loans and their guarantors
exports.getInactiveEmployeesWithLoans = async (req, res) => {
  try {
    const [employees] = await db.query(`
      SELECT 
        e.employee_id,
        ep.full_name,
        ep.nic_number,
        s.store_code,
        l.loan_id,
        l.amount AS original_amount,
        l.remaining_balance,
        l.monthly_installment,
        g1.employee_id AS guarantor1_id,
        g1ep.full_name AS guarantor1_name,
        g1ep.nic_number AS guarantor1_nic,
        g2.employee_id AS guarantor2_id,
        g2ep.full_name AS guarantor2_name,
        g2ep.nic_number AS guarantor2_nic
      FROM employees e
      JOIN employee_personal ep ON e.personal_id = ep.personal_id
      JOIN loans l ON e.employee_id = l.employee_id
      LEFT JOIN loan_guarantors g1 ON l.loan_id = g1.loan_id AND g1.guarantor_order = 1
      LEFT JOIN employees eg1 ON g1.employee_id = eg1.employee_id
      LEFT JOIN employee_personal g1ep ON eg1.personal_id = g1ep.personal_id
      LEFT JOIN loan_guarantors g2 ON l.loan_id = g2.loan_id AND g2.guarantor_order = 2
      LEFT JOIN employees eg2 ON g2.employee_id = eg2.employee_id
      LEFT JOIN employee_personal g2ep ON eg2.personal_id = g2ep.personal_id
      LEFT JOIN stores s ON e.store_id = s.store_id
      WHERE e.status = 'Inactive' 
        AND l.status = 'pending'
      ORDER BY e.employee_id;
    `);

    // Always return an array, even if empty
    res.json(employees || []);

  } catch (error) {
    console.error("Error fetching inactive employees with loans:", error);
    // Return empty array on error to prevent frontend crashes
    res.status(500).json([]);
  }
};

// Get active guarantor deductions with month names
exports.getGuarantorDeductions = async (req, res) => {
  try {
    const [deductions] = await db.query(`
      SELECT 
        gld.*,
        gdh.salary_month,
        gdh.salary_year,
        gdh.month_name,
        ep_inactive.full_name as inactive_employee_name,
        ep_guarantor.full_name as guarantor_name,
        ep_guarantor.nic_number as guarantor_nic,
        l.amount as original_loan_amount,
        l.loan_id as original_loan_id
      FROM guarantor_loan_deductions gld
      JOIN employees e_inactive ON gld.inactive_employee_id = e_inactive.employee_id
      JOIN employee_personal ep_inactive ON e_inactive.personal_id = ep_inactive.personal_id
      JOIN employees e_guarantor ON gld.guarantor_employee_id = e_guarantor.employee_id
      JOIN employee_personal ep_guarantor ON e_guarantor.personal_id = ep_guarantor.personal_id
      JOIN loans l ON gld.original_loan_id = l.loan_id
      LEFT JOIN guarantor_deduction_history gdh ON gld.deduction_id = gdh.deduction_id 
        AND gdh.status = 'Pending'
      WHERE gld.status = 'Active'
      ORDER BY gld.original_loan_id, gld.guarantor_employee_id
    `);

    // Always return an array
    res.json(deductions || []);

  } catch (error) {
    console.error("Error fetching guarantor deductions:", error);
    // Return empty array on error
    res.status(500).json([]);
  }
};

// Get deduction history
exports.getDeductionHistory = async (req, res) => {
  try {
    const { deduction_id } = req.params;
    
    const [history] = await db.query(`
      SELECT 
        gdh.*,
        gld.guarantor_employee_id,
        ep.full_name as guarantor_name
      FROM guarantor_deduction_history gdh
      JOIN guarantor_loan_deductions gld ON gdh.deduction_id = gld.deduction_id
      JOIN employees e ON gld.guarantor_employee_id = e.employee_id
      JOIN employee_personal ep ON e.personal_id = ep.personal_id
      WHERE gdh.deduction_id = ?
      ORDER BY gdh.salary_year DESC, 
               FIELD(gdh.month_name, 'January', 'February', 'March', 'April', 'May', 'June', 
                     'July', 'August', 'September', 'October', 'November', 'December') DESC
    `, [deduction_id]);

    // Always return an array
    res.json(history || []);

  } catch (error) {
    console.error("Error fetching deduction history:", error);
    // Return empty array on error
    res.status(500).json([]);
  }
};

// Assign remaining balance to one or both guarantors with custom monthly deduction amounts and specific months
exports.assignToGuarantor = async (req, res) => {
  const { 
    loan_id, 
    inactive_employee_id, 
    guarantor_assignments // Array of assignments: {guarantor_employee_id, assigned_amount, monthly_deduction_amount, month_name, year}
  } = req.body;

  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    // 1. Get loan details
    const [loan] = await connection.query(
      `SELECT remaining_balance FROM loans WHERE loan_id = ? AND status = 'pending'`,
      [loan_id]
    );

    if (loan.length === 0) throw new Error("Loan not found or already processed");
    const totalRemainingBalance = parseFloat(loan[0].remaining_balance);

    // 2. Validate assignments
    if (!guarantor_assignments || !Array.isArray(guarantor_assignments) || guarantor_assignments.length === 0) {
      throw new Error("At least one guarantor assignment is required");
    }

    // Validate month names
    const validMonths = ['January', 'February', 'March', 'April', 'May', 'June', 
                        'July', 'August', 'September', 'October', 'November', 'December'];
    
    let assignedTotal = 0;
    const assignmentResults = [];

    for (const assignment of guarantor_assignments) {
      const { guarantor_employee_id, monthly_deduction_amount, assigned_amount, month_name, year } = assignment;

      if (!guarantor_employee_id || !monthly_deduction_amount || !assigned_amount || !month_name || !year) {
        throw new Error("Missing required fields in guarantor assignment");
      }

      if (!validMonths.includes(month_name)) {
        throw new Error(`Invalid month name: ${month_name}. Must be one of: ${validMonths.join(', ')}`);
      }

      if (monthly_deduction_amount <= 0 || assigned_amount <= 0) throw new Error("Amounts must be > 0");
      if (monthly_deduction_amount > assigned_amount) throw new Error("Monthly deduction cannot exceed assigned amount");

      // Verify guarantor is valid
      const [guarantor] = await connection.query(
        `SELECT * FROM loan_guarantors WHERE loan_id = ? AND employee_id = ?`,
        [loan_id, guarantor_employee_id]
      );
      if (guarantor.length === 0) throw new Error(`Employee ID ${guarantor_employee_id} is not a guarantor`);

      assignedTotal += parseFloat(assigned_amount);
    }

    if (Math.abs(assignedTotal - totalRemainingBalance) > 0.01) {
      throw new Error(`Total assigned (${assignedTotal}) must equal remaining balance (${totalRemainingBalance})`);
    }

    // 3. Close original loan
    await connection.query(
      `UPDATE loans SET status = 'Closed', completed_date = CURDATE() WHERE loan_id = ?`,
      [loan_id]
    );

    // 4. Mark all installments as paid
    await connection.query(
      `UPDATE loan_installments SET status = 'Paid' WHERE loan_id = ? AND status != 'Paid'`,
      [loan_id]
    );

    // 5. Create guarantor deduction and history with month name
    for (const assignment of guarantor_assignments) {
      const { guarantor_employee_id, monthly_deduction_amount, assigned_amount, month_name, year } = assignment;

      const [deduction] = await connection.query(
        `INSERT INTO guarantor_loan_deductions 
          (original_loan_id, inactive_employee_id, guarantor_employee_id, total_amount, monthly_deduction, remaining_balance, start_date, status)
         VALUES (?, ?, ?, ?, ?, ?, CURDATE(), 'Active')`,
        [loan_id, inactive_employee_id, guarantor_employee_id, assigned_amount, monthly_deduction_amount, assigned_amount]
      );

      // Create first payment with specific month name and year
      await connection.query(
        `INSERT INTO guarantor_deduction_history 
          (deduction_id, deduction_date, amount, status, salary_month, salary_year, month_name)
         VALUES (?, CURDATE(), ?, 'Pending', ?, ?, ?)`,
        [deduction.insertId, monthly_deduction_amount, month_name, year, month_name]
      );

      assignmentResults.push({
        guarantor_id: guarantor_employee_id,
        deduction_id: deduction.insertId,
        assigned_amount,
        monthly_deduction: monthly_deduction_amount,
        start_month: month_name,
        year: year
      });
    }

    await connection.commit();
    res.json({ 
      success: true, 
      message: "Loan assigned to guarantors successfully", 
      data: assignmentResults 
    });

  } catch (error) {
    await connection.rollback();
    console.error("Error assigning to guarantor:", error);
    res.status(500).json({ error: error.message });
  } finally {
    connection.release();
  }
};

// Update monthly deduction amount and month for specific guarantor
exports.updateMonthlyDeduction = async (req, res) => {
  const { deduction_id, new_monthly_amount, month_name, year } = req.body;
  const connection = await db.getConnection();
  
  try {
    await connection.beginTransaction();

    // Get current deduction details
    const [deduction] = await connection.query(
      `SELECT * FROM guarantor_loan_deductions WHERE deduction_id = ? AND status = 'Active'`,
      [deduction_id]
    );

    if (deduction.length === 0) {
      throw new Error("Deduction record not found");
    }

    if (new_monthly_amount <= 0) {
      throw new Error("Monthly amount must be greater than 0");
    }

    if (new_monthly_amount > deduction[0].remaining_balance) {
      throw new Error("Monthly deduction cannot be greater than remaining balance");
    }

    // Validate month name if provided
    if (month_name) {
      const validMonths = ['January', 'February', 'March', 'April', 'May', 'June', 
                          'July', 'August', 'September', 'October', 'November', 'December'];
      if (!validMonths.includes(month_name)) {
        throw new Error(`Invalid month name: ${month_name}. Must be one of: ${validMonths.join(', ')}`);
      }
    }

    // Update monthly deduction amount
    await connection.query(
      `UPDATE guarantor_loan_deductions SET monthly_deduction = ? WHERE deduction_id = ?`,
      [new_monthly_amount, deduction_id]
    );

    // Update the pending deduction history with new month if provided
    if (month_name && year) {
      await connection.query(
        `UPDATE guarantor_deduction_history 
         SET salary_month = ?, salary_year = ?, month_name = ?
         WHERE deduction_id = ? AND status = 'Pending'`,
        [month_name, year, month_name, deduction_id]
      );
    }

    await connection.commit();
    
    res.json({ 
      success: true, 
      message: "Monthly deduction amount updated successfully"
    });

  } catch (error) {
    await connection.rollback();
    console.error("Error updating deduction amount:", error);
    res.status(500).json({ error: error.message });
  } finally {
    connection.release();
  }
};

// Add a new monthly payment for a guarantor
exports.addMonthlyPayment = async (req, res) => {
  const { deduction_id, month_name, year, amount } = req.body;
  const connection = await db.getConnection();
  
  try {
    await connection.beginTransaction();

    // Validate month name
    const validMonths = ['January', 'February', 'March', 'April', 'May', 'June', 
                        'July', 'August', 'September', 'October', 'November', 'December'];
    if (!validMonths.includes(month_name)) {
      throw new Error(`Invalid month name: ${month_name}. Must be one of: ${validMonths.join(', ')}`);
    }

    // Check if deduction exists and is active
    const [deduction] = await connection.query(
      `SELECT * FROM guarantor_loan_deductions WHERE deduction_id = ? AND status = 'Active'`,
      [deduction_id]
    );

    if (deduction.length === 0) {
      throw new Error("Deduction record not found or not active");
    }

    // Check if payment already exists for this month/year
    const [existingPayment] = await connection.query(
      `SELECT * FROM guarantor_deduction_history 
       WHERE deduction_id = ? AND salary_month = ? AND salary_year = ?`,
      [deduction_id, month_name, year]
    );

    if (existingPayment.length > 0) {
      throw new Error(`Payment already exists for ${month_name} ${year}`);
    }

    // Add new monthly payment
    await connection.query(
      `INSERT INTO guarantor_deduction_history 
        (deduction_id, deduction_date, amount, status, salary_month, salary_year, month_name)
       VALUES (?, CURDATE(), ?, 'Pending', ?, ?, ?)`,
      [deduction_id, amount, month_name, year, month_name]
    );

    await connection.commit();
    
    res.json({ 
      success: true, 
      message: `Monthly payment for ${month_name} ${year} added successfully`
    });

  } catch (error) {
    await connection.rollback();
    console.error("Error adding monthly payment:", error);
    res.status(500).json({ error: error.message });
  } finally {
    connection.release();
  }
};
// Update deduction status from Pending to Paid


// Bulk update multiple deductions status
exports.bulkUpdateDeductionStatus = async (req, res) => {
  const { deduction_history_ids, status } = req.body; // array of IDs and status
  const connection = await db.getConnection();
  
  try {
    await connection.beginTransaction();

    if (!['Paid', 'Pending'].includes(status)) {
      throw newError("Status must be either 'Paid' or 'Pending'");
    }

    if (!deduction_history_ids || !Array.isArray(deduction_history_ids) || deduction_history_ids.length === 0) {
      throw new Error("No deduction history IDs provided");
    }

    const placeholders = deduction_history_ids.map(() => '?').join(',');
    
    // Get all records to update
    const [records] = await connection.query(
      `SELECT gdh.deduction_history_id, gdh.amount, gdh.deduction_id, gld.remaining_balance
       FROM guarantor_deduction_history gdh
       JOIN guarantor_loan_deductions gld ON gdh.deduction_id = gld.deduction_id
       WHERE gdh.deduction_history_id IN (${placeholders})`,
      deduction_history_ids
    );

    // Update status for all selected records
    await connection.query(
      `UPDATE guarantor_deduction_history SET status = ? 
       WHERE deduction_history_id IN (${placeholders})`,
      [status, ...deduction_history_ids]
    );

    // If marking as Paid, update remaining balances
    if (status === 'Paid') {
      const deductionUpdates = {};
      
      // Calculate new balances for each deduction
      records.forEach(record => {
        if (!deductionUpdates[record.deduction_id]) {
          deductionUpdates[record.deduction_id] = {
            current_balance: parseFloat(record.remaining_balance),
            total_deduction: 0
          };
        }
        deductionUpdates[record.deduction_id].total_deduction += parseFloat(record.amount);
      });

      // Update each deduction's remaining balance
      for (const [deductionId, update] of Object.entries(deductionUpdates)) {
        const newRemainingBalance = update.current_balance - update.total_deduction;
        
        await connection.query(
          `UPDATE guarantor_loan_deductions 
           SET remaining_balance = ? 
           WHERE deduction_id = ?`,
          [newRemainingBalance, deductionId]
        );

        // Mark as completed if balance is zero or less
        if (newRemainingBalance <= 0) {
          await connection.query(
            `UPDATE guarantor_loan_deductions 
             SET status = 'Completed', completed_date = CURDATE() 
             WHERE deduction_id = ?`,
            [deductionId]
          );
        }
      }
    }

    await connection.commit();
    
    res.json({ 
      success: true, 
      message: `${deduction_history_ids.length} deduction(s) status updated to ${status} successfully`
    });

  } catch (error) {
    await connection.rollback();
    console.error("Error bulk updating deduction status:", error);
    res.status(500).json({ error: error.message });
  } finally {
    connection.release();
  }
};

// Update individual deduction status
// Update individual deduction status - FIXED VERSION
exports.updateDeductionStatus = async (req, res) => {
  const { deduction_history_id } = req.params;
  const { status } = req.body;
  const connection = await db.getConnection();
  
  try {
    await connection.beginTransaction();

    console.log('Received request to update status:', { deduction_history_id, status });

    // Validate status
    if (!['Paid', 'Pending'].includes(status)) {
      throw new Error("Status must be either 'Paid' or 'Pending'");
    }

    // Get the deduction history record - USING CORRECT COLUMN NAMES
    const [history] = await connection.query(
      `SELECT gdh.*, gld.remaining_balance, gld.monthly_deduction, gld.deduction_id
       FROM guarantor_deduction_history gdh
       JOIN guarantor_loan_deductions gld ON gdh.deduction_id = gld.deduction_id
       WHERE gdh.history_id = ?`,  // Changed to 'history_id'
      [deduction_history_id]
    );

    if (history.length === 0) {
      throw new Error("Deduction history record not found");
    }

    const record = history[0];
    console.log('Found record:', record);

    // Update the status - USING CORRECT COLUMN NAME
    await connection.query(
      `UPDATE guarantor_deduction_history SET status = ? WHERE history_id = ?`,  // Changed to 'history_id'
      [status, deduction_history_id]
    );

    // If status is being set to 'Paid', update the remaining balance
    if (status === 'Paid' && record.status !== 'Paid') {
      const newRemainingBalance = parseFloat(record.remaining_balance) - parseFloat(record.amount);
      
      await connection.query(
        `UPDATE guarantor_loan_deductions 
         SET remaining_balance = ? 
         WHERE deduction_id = ?`,
        [newRemainingBalance, record.deduction_id]
      );

      // If remaining balance becomes zero or less, mark the deduction as completed
      if (newRemainingBalance <= 0) {
        await connection.query(
          `UPDATE guarantor_loan_deductions 
           SET status = 'Completed', completed_date = CURDATE() 
           WHERE deduction_id = ?`,
          [record.deduction_id]
        );
      }
    }
    // If changing from Paid back to Pending, revert the balance
    else if (status === 'Pending' && record.status === 'Paid') {
      const newRemainingBalance = parseFloat(record.remaining_balance) + parseFloat(record.amount);
      
      await connection.query(
        `UPDATE guarantor_loan_deductions 
         SET remaining_balance = ?, status = 'Active'
         WHERE deduction_id = ?`,
        [newRemainingBalance, record.deduction_id]
      );
    }

    await connection.commit();
    
    console.log('Status update successful');
    res.json({ 
      success: true, 
      message: `Deduction status updated to ${status} successfully`,
      data: {
        history_id: parseInt(deduction_history_id),
        new_status: status,
        amount: record.amount,
        previous_status: record.status
      }
    });

  } catch (error) {
    await connection.rollback();
    console.error("Error updating deduction status:", error);
    res.status(500).json({ error: error.message });
  } finally {
    connection.release();
  }
};