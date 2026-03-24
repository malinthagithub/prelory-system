// loanManagementService.js - Fixed implementation
const pool = require('../config/db');

/**
 * Get all loans for an employee with installment details - FIXED VERSION
 */
async function getEmployeeLoans(employeeId) {
  let connection;
  try {
    console.log(`Getting loans for employee ID: ${employeeId}`);
    
    connection = await pool.getConnection();
    
    // First get all loans for the employee (both active and completed)
    const [loans] = await connection.execute(
      `SELECT l.*, 
              e.full_name as employee_name
       FROM loans l
       JOIN employees emp ON l.employee_id = emp.employee_id
       JOIN employee_personal e ON emp.personal_id = e.personal_id
       WHERE l.employee_id = ?
       ORDER BY l.status ASC, l.created_at DESC`,
      [employeeId]
    );

    console.log(`Found ${loans.length} loans for employee ${employeeId}`);

    // Get installment details for each loan
    for (let loan of loans) {
      const [installments] = await connection.execute(
        `SELECT * FROM loan_installments 
         WHERE loan_id = ? 
         ORDER BY installment_month`,
        [loan.loan_id]
      );
      
      console.log(`Found ${installments.length} installments for loan ${loan.loan_id}`);
      loan.installments = installments;
    }

    return loans;
  } catch (error) {
    console.error('Error getting employee loans:', error);
    throw error;
  } finally {
    if (connection) connection.release();
  }
}

/**
 * Get specific loan with all installments - FIXED VERSION
 */
async function getLoanDetails(loanId) {
  let connection;
  try {
    connection = await pool.getConnection();
    
    const [loanRows] = await connection.execute(
      `SELECT l.*, e.full_name, e.nic_number 
       FROM loans l
       JOIN employees emp ON l.employee_id = emp.employee_id
       JOIN employee_personal e ON emp.personal_id = e.personal_id
       WHERE l.loan_id = ?`,
      [loanId]
    );

    if (loanRows.length === 0) {
      throw new Error('Loan not found');
    }

    const loan = loanRows[0];

    const [installments] = await connection.execute(
      `SELECT * FROM loan_installments 
       WHERE loan_id = ? 
       ORDER BY installment_month`,
      [loanId]
    );

    loan.installments = installments;

    return loan;
  } catch (error) {
    console.error('Error getting loan details:', error);
    throw error;
  } finally {
    if (connection) connection.release();
  }
}

/**
 * Admin adjustment for a loan installment - FIXED VERSION
 */
async function adjustLoanInstallment(installmentId, adjustedAmount, adminNotes, carriedForward = 0) {
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    // Get current installment details
    const [installmentRows] = await connection.execute(
      `SELECT * FROM loan_installments WHERE installment_id = ?`,
      [installmentId]
    );

    if (installmentRows.length === 0) {
      throw new Error('Installment not found');
    }

    const installment = installmentRows[0];
    const loanId = installment.loan_id;
    
    // Update the current installment
    await connection.execute(
      `UPDATE loan_installments 
       SET adjusted_amount = ?, carried_forward = ?, admin_notes = ?, 
           adjustment_date = NOW(), status = 'adjusted'
       WHERE installment_id = ?`,
      [adjustedAmount, carriedForward, adminNotes, installmentId]
    );

    // If there's a carried forward amount, adjust the next installment
    if (carriedForward > 0) {
      await adjustNextInstallment(connection, loanId, installment.installment_month, carriedForward);
    }

    await connection.commit();

    return { success: true, message: 'Installment adjusted successfully' };
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('Error adjusting loan installment:', error);
    throw error;
  } finally {
    if (connection) connection.release();
  }
}

/**
 * Adjust the next installment with carried forward amount - FIXED VERSION
 */
async function adjustNextInstallment(connection, loanId, currentInstallmentMonth, carriedForward) {
  try {
    // Find the next installment
    const [nextInstallmentRows] = await connection.execute(
      `SELECT * FROM loan_installments 
       WHERE loan_id = ? AND installment_month > ?
       ORDER BY installment_month ASC 
       LIMIT 1`,
      [loanId, currentInstallmentMonth]
    );

    if (nextInstallmentRows.length > 0) {
      const nextInstallment = nextInstallmentRows[0];
      const newScheduledAmount = parseFloat(nextInstallment.scheduled_amount) + carriedForward;
      
      await connection.execute(
        `UPDATE loan_installments 
         SET scheduled_amount = ?, carried_forward = carried_forward + ?
         WHERE installment_id = ?`,
        [newScheduledAmount, carriedForward, nextInstallment.installment_id]
      );
    }
  } catch (error) {
    console.error('Error adjusting next installment:', error);
    throw error;
  }
}

/**
 * Mark installment as paid with custom amount - FIXED VERSION
 */
async function markInstallmentPaid(installmentId, paidAmount, paymentDate = new Date()) {
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [installmentRows] = await connection.execute(
      `SELECT * FROM loan_installments WHERE installment_id = ?`,
      [installmentId]
    );

    if (installmentRows.length === 0) {
      throw new Error('Installment not found');
    }

    const installment = installmentRows[0];
    const newAmountPaid = parseFloat(installment.amount_paid || 0) + paidAmount;
    const scheduledAmount = parseFloat(installment.scheduled_amount);
    
    let status = 'partially_paid';
    if (newAmountPaid >= scheduledAmount) {
      status = 'paid';
    }

    await connection.execute(
      `UPDATE loan_installments 
       SET amount_paid = ?, status = ?, payment_date = ?
       WHERE installment_id = ?`,
      [newAmountPaid, status, paymentDate, installmentId]
    );

    // Check if all installments are paid to mark loan as completed
    await checkAndCompleteLoan(connection, installment.loan_id);

    await connection.commit();

    return { success: true, message: 'Installment payment recorded' };
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('Error marking installment as paid:', error);
    throw error;
  } finally {
    if (connection) connection.release();
  }
}

/**
 * Check if all installments are paid and mark loan as completed
 */
async function checkAndCompleteLoan(connection, loanId) {
  try {
    const [unpaidInstallments] = await connection.execute(
      `SELECT COUNT(*) as unpaid_count 
       FROM loan_installments 
       WHERE loan_id = ? AND status != 'paid'`,
      [loanId]
    );

    if (unpaidInstallments[0].unpaid_count === 0) {
      await connection.execute(
        `UPDATE loans 
         SET status = 'completed', completed_date = NOW() 
         WHERE loan_id = ?`,
        [loanId]
      );
    }
  } catch (error) {
    console.error('Error checking loan completion:', error);
    throw error;
  }
}

/**
 * Create a new loan for an employee - FIXED VERSION
 */
async function createEmployeeLoan(employeeId, loanData) {
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const {
      loan_type,
      amount,
      total_installments,
      monthly_installment,
      start_date,
      end_date,
      notes
    } = loanData;

    // Insert the loan
    const [result] = await connection.execute(
      `INSERT INTO loans 
       (employee_id, loan_type, amount, total_installments, monthly_installment, start_date, end_date, status, remaining_balance, admin_notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      [employeeId, loan_type, amount, total_installments, monthly_installment, start_date, end_date, amount, notes || '']
    );

    const loanId = result.insertId;

    // Create installments
    await createLoanInstallments(connection, loanId, loanData);

    await connection.commit();

    return { success: true, loanId, message: 'Loan created successfully' };
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('Error creating employee loan:', error);
    throw error;
  } finally {
    if (connection) connection.release();
  }
}

/**
 * Create installments for a loan - FIXED VERSION
 */
async function createLoanInstallments(connection, loanId, loanData) {
  try {
    const {
      amount,
      total_installments,
      monthly_installment,
      start_date
    } = loanData;

    const installments = [];
    const installmentDate = new Date(start_date);
    
    for (let i = 0; i < total_installments; i++) {
      installments.push([
        loanId,
        new Date(installmentDate),
        monthly_installment,
        'pending'
      ]);
      
      // Move to next month
      installmentDate.setMonth(installmentDate.getMonth() + 1);
    }

    // Insert all installments
    if (installments.length > 0) {
      await connection.query(
        `INSERT INTO loan_installments 
         (loan_id, installment_month, scheduled_amount, status)
         VALUES ?`,
        [installments]
      );
    }
  } catch (error) {
    console.error('Error creating loan installments:', error);
    throw error;
  }
}

/**
 * Close a loan (mark as completed) - FIXED VERSION
 */
async function closeLoan(loanId) {
  let connection;
  try {
    connection = await pool.getConnection();
    
    await connection.execute(
      `UPDATE loans SET status = 'completed', completed_date = NOW() 
       WHERE loan_id = ?`,
      [loanId]
    );

    return { success: true, message: 'Loan closed successfully' };
  } catch (error) {
    console.error('Error closing loan:', error);
    throw error;
  } finally {
    if (connection) connection.release();
  }
}

/**
 * Get loan deductions for salary calculation - NEW FUNCTION
 */
async function getLoanDeductionsForSalary(employeeId, month) {
  let connection;
  try {
    connection = await pool.getConnection();
    
    const [deductions] = await connection.execute(
      `SELECT li.installment_id, li.loan_id, li.installment_month, 
              li.scheduled_amount, li.amount_paid, li.status,
              li.adjusted_amount, li.carried_forward,
              l.loan_type
       FROM loan_installments li
       JOIN loans l ON li.loan_id = l.loan_id
       WHERE l.employee_id = ? 
       AND DATE_FORMAT(li.installment_month, '%Y-%m') = ?
       AND li.status IN ('pending', 'partially_paid', 'adjusted')`,
      [employeeId, month]
    );

    return deductions;
  } catch (error) {
    console.error('Error getting loan deductions for salary:', error);
    return [];
  } finally {
    if (connection) connection.release();
  }
}

module.exports = {
  getEmployeeLoans,
  getLoanDetails,
  adjustLoanInstallment,
  markInstallmentPaid,
  createEmployeeLoan,
  closeLoan,
  getLoanDeductionsForSalary
};