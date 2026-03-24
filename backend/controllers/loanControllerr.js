const db = require('../config/db');

// Check loan eligibility
exports.checkEligibility = async (req, res) => {
  const { employee_id } = req.params;
  
  try {
    // Get the most recent completed loan
    const [lastLoan] = await db.query(
      `SELECT completed_date, end_date FROM loans 
       WHERE employee_id = ? AND status = 'Completed' 
       ORDER BY completed_date DESC LIMIT 1`,
      [employee_id]
    );
    
    let eligible = true;
    let nextEligibleDate = null;
    let lastCompletedDate = null;

    if (lastLoan.length > 0 && (lastLoan[0].completed_date || lastLoan[0].end_date)) {
      const completionDate = lastLoan[0].completed_date || lastLoan[0].end_date;
      lastCompletedDate = completionDate;
      
      // Calculate 3 months from completion date
      const threeMonthsLater = new Date(completionDate);
      threeMonthsLater.setMonth(threeMonthsLater.getMonth() + 3);
      
      // Check if current date is after 3 months from completion
      eligible = new Date() >= threeMonthsLater;
      nextEligibleDate = threeMonthsLater;
    }

    // Also check if employee has any active loans
    const [activeLoans] = await db.query(
      `SELECT COUNT(*) as active_count FROM loans 
       WHERE employee_id = ? AND status IN ('Active', 'Pending')`,
      [employee_id]
    );

    if (activeLoans[0].active_count > 0) {
      eligible = false;
      if (!nextEligibleDate) {
        nextEligibleDate = "After current loan completion";
      }
    }

    res.json({
      eligible,
      last_completed_date: lastCompletedDate,
      next_eligible_date: nextEligibleDate
    });
  } catch (error) {
    console.error("Error checking eligibility:", error);
    res.status(500).json({ error: "Failed to check eligibility" });
  }
};

// Create new loan - FIXED installment month calculation
exports.createLoan = async (req, res) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    const {
      employee_id,
      loan_type,
      amount,
      total_installments,
      monthly_installment,
      start_date,
      guarantor1_id,
      guarantor2_id
    } = req.body;

    // Check eligibility before creating loan
    const [lastLoan] = await connection.query(
      `SELECT completed_date FROM loans 
       WHERE employee_id = ? AND status = 'Completed' 
       ORDER BY completed_date DESC LIMIT 1`,
      [employee_id]
    );

    if (lastLoan.length > 0 && lastLoan[0].completed_date) {
      const threeMonthsLater = new Date(lastLoan[0].completed_date);
      threeMonthsLater.setMonth(threeMonthsLater.getMonth() + 3);
      
      if (new Date() < threeMonthsLater) {
        throw new Error("Employee not eligible for new loan yet. Must wait 3 months after previous loan completion.");
      }
    }

    // Check for active loans
    const [activeLoans] = await connection.query(
      `SELECT COUNT(*) as active_count FROM loans 
       WHERE employee_id = ? AND status IN ('Active', 'Pending')`,
      [employee_id]
    );

    if (activeLoans[0].active_count > 0) {
      throw new Error("Employee already has an active or pending loan");
    }

    // Insert loan
    const [loanResult] = await connection.query(
      `INSERT INTO loans (employee_id, loan_type, amount, total_installments, 
       monthly_installment, start_date, status, remaining_balance) 
       VALUES (?, ?, ?, ?, ?, ?, 'Pending', ?)`,
      [employee_id, loan_type, amount, total_installments, monthly_installment, start_date, amount]
    );

    const loanId = loanResult.insertId;

    // Add guarantors
    await connection.query(
      `INSERT INTO loan_guarantors (loan_id, employee_id, guarantor_order, status) 
       VALUES (?, ?, 1, 'Pending'), (?, ?, 2, 'Pending')`,
      [loanId, guarantor1_id, loanId, guarantor2_id]
    );

    // Create installment records - FIXED date calculation
    const installments = [];
    const startDate = new Date(start_date);
    
    for (let i = 0; i < total_installments; i++) {
      const installmentDate = new Date(startDate);
      installmentDate.setMonth(installmentDate.getMonth() + i);
      
      // Format date as YYYY-MM-DD
      const formattedDate = installmentDate.toISOString().split('T')[0];
      
      installments.push([
        loanId, 
        formattedDate, 
        monthly_installment, 
        'Pending',
        monthly_installment // scheduled_amount
      ]);
    }

    await connection.query(
      `INSERT INTO loan_installments (loan_id, installment_month, amount, status, scheduled_amount) 
       VALUES ?`,
      [installments]
    );

    await connection.commit();
    res.status(201).json({ message: "Loan created successfully", loan_id: loanId });

  } catch (error) {
    await connection.rollback();
    console.error("Error creating loan:", error);
    res.status(500).json({ error: error.message || "Failed to create loan" });
  } finally {
    connection.release();
  }
};

// Get all loans
exports.getAllLoans = async (req, res) => {
  try {
    const [loans] = await db.query(`
      SELECT l.*, ep.full_name, ep.nic_number, s.store_code,
             g1.full_name as guarantor1_name, g2.full_name as guarantor2_name,
             (SELECT COUNT(*) FROM loan_installments li 
              WHERE li.loan_id = l.loan_id AND li.status = 'Paid') as paid_installments
      FROM loans l
      JOIN employees e ON l.employee_id = e.employee_id
      JOIN employee_personal ep ON e.personal_id = ep.personal_id
      LEFT JOIN stores s ON e.store_id = s.store_id
      LEFT JOIN loan_guarantors lg1 ON l.loan_id = lg1.loan_id AND lg1.guarantor_order = 1
      LEFT JOIN employees eg1 ON lg1.employee_id = eg1.employee_id
      LEFT JOIN employee_personal g1 ON eg1.personal_id = g1.personal_id
      LEFT JOIN loan_guarantors lg2 ON l.loan_id = lg2.loan_id AND lg2.guarantor_order = 2
      LEFT JOIN employees eg2 ON lg2.employee_id = eg2.employee_id
      LEFT JOIN employee_personal g2 ON eg2.personal_id = g2.personal_id
      ORDER BY l.created_at DESC
    `);
    res.json(loans);
  } catch (error) {
    console.error("Error fetching loans:", error);
    res.status(500).json({ error: "Failed to fetch loans" });
  }
};

// Get loan by ID with installments
exports.getLoanById = async (req, res) => {
  const { id } = req.params;
  try {
    const [loan] = await db.query(`
      SELECT l.*, ep.full_name, ep.nic_number, s.store_code,
             (SELECT COUNT(*) FROM loan_installments li 
              WHERE li.loan_id = l.loan_id AND li.status = 'Paid') as paid_installments
      FROM loans l
      JOIN employees e ON l.employee_id = e.employee_id
      JOIN employee_personal ep ON e.personal_id = ep.personal_id
      LEFT JOIN stores s ON e.store_id = s.store_id
      WHERE l.loan_id = ?
    `, [id]);

    const [guarantors] = await db.query(`
      SELECT lg.*, ep.full_name, ep.nic_number
      FROM loan_guarantors lg
      JOIN employees e ON lg.employee_id = e.employee_id
      JOIN employee_personal ep ON e.personal_id = ep.personal_id
      WHERE lg.loan_id = ?
      ORDER BY lg.guarantor_order
    `, [id]);

    const [installments] = await db.query(`
      SELECT * FROM loan_installments WHERE loan_id = ? ORDER BY installment_month
    `, [id]);

    if (loan.length === 0) return res.status(404).json({ error: "Loan not found" });

    res.json({ 
      ...loan[0], 
      guarantors, 
      installments: installments || []
    });
  } catch (error) {
    console.error("Error fetching loan:", error);
    res.status(500).json({ error: "Failed to fetch loan" });
  }
};

// Record installment payment with flexible amount handling
exports.recordInstallmentPayment = async (req, res) => {
  const { id } = req.params;
  const { installment_id, payment_date, amount_paid } = req.body;

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    // Get the installment details
    const [installment] = await connection.query(
      `SELECT * FROM loan_installments WHERE installment_id = ? AND loan_id = ?`,
      [installment_id, id]
    );

    if (installment.length === 0) {
      throw new Error("Installment not found");
    }

    const installmentData = installment[0];
    const scheduledAmount = parseFloat(installmentData.scheduled_amount) || parseFloat(installmentData.amount);
    const paidAmount = Math.round(parseFloat(amount_paid) * 100) / 100; // Ensure proper decimal formatting
    
    // Calculate how much of the payment applies to this installment
    const amountApplied = Math.min(paidAmount, scheduledAmount);
    const amountDifference = paidAmount - scheduledAmount;

    // Update the installment - ALWAYS set amount_paid to the actual amount paid
    await connection.query(
      `UPDATE loan_installments 
       SET payment_date = ?, status = 'Paid', amount_paid = ?, scheduled_amount = ?
       WHERE installment_id = ? AND loan_id = ?`,
      [payment_date, paidAmount, scheduledAmount, installment_id, id]
    );

    // Update the loan's remaining balance with the full payment amount
    await connection.query(
      `UPDATE loans SET remaining_balance = remaining_balance - ? WHERE loan_id = ?`,
      [paidAmount, id]
    );

    // Handle overpayment (only if payment exceeds scheduled amount)
    if (amountDifference > 0) {
      await handleOverpayment(connection, id, amountDifference, payment_date);
    }
    // Handle underpayment
    else if (amountDifference < 0) {
      await handleUnderpayment(connection, id, Math.abs(amountDifference));
    }

    // Check if loan is fully paid
    const [loan] = await connection.query(
      `SELECT remaining_balance FROM loans WHERE loan_id = ?`,
      [id]
    );

    if (loan.length > 0 && loan[0].remaining_balance <= 0) {
      await connection.query(
        `UPDATE loans SET status = 'Completed', end_date = CURDATE(), completed_date = CURDATE() 
         WHERE loan_id = ?`,
        [id]
      );

      // Mark remaining installments as paid
      await connection.query(
        `UPDATE loan_installments SET status = 'Paid' 
         WHERE loan_id = ? AND status != 'Paid'`,
        [id]
      );
    }

    await connection.commit();
    res.json({ message: "Installment recorded successfully" });

  } catch (error) {
    await connection.rollback();
    console.error("Error recording installment:", error);
    res.status(500).json({ error: error.message || "Failed to record installment" });
  } finally {
    connection.release();
  }
};

// Handle Overpayment (Fixed to reduce next installment's scheduled amount)
async function handleOverpayment(connection, loanId, overpaymentAmount, paymentDate) {
  try {
    let remainingOverpayment = Math.round(parseFloat(overpaymentAmount) * 100) / 100;

    while (remainingOverpayment > 0) {
      const [nextInstallment] = await connection.query(
        `SELECT * FROM loan_installments
         WHERE loan_id = ? AND status = 'Pending'
         ORDER BY installment_month ASC LIMIT 1`,
        [loanId]
      );

      if (nextInstallment.length === 0) {
        // No pending installment, create a new "Paid" installment for overpayment
        const formattedAmount = Math.round(remainingOverpayment * 100) / 100;
        await connection.query(
          `INSERT INTO loan_installments
           (loan_id, installment_month, scheduled_amount, status, amount_paid, payment_date)
           VALUES (?, CURDATE(), ?, 'Paid', ?, ?)`,
          [loanId, formattedAmount, formattedAmount, paymentDate]
        );
        break;
      }

      const nextData = nextInstallment[0];
      const scheduledAmount = parseFloat(nextData.scheduled_amount) || 0;

      // Reduce the scheduled amount of the next installment
      const newScheduledAmount = Math.max(0, scheduledAmount - remainingOverpayment);
      const amountUsed = scheduledAmount - newScheduledAmount;
      
      if (newScheduledAmount > 0) {
        // Partially reduce the next installment
        await connection.query(
          `UPDATE loan_installments 
           SET scheduled_amount = ?, 
               status = 'Pending'
           WHERE installment_id = ?`,
          [newScheduledAmount, nextData.installment_id]
        );
        remainingOverpayment = Math.round((remainingOverpayment - amountUsed) * 100) / 100;
      } else {
        // Fully pay off the next installment
        await connection.query(
          `UPDATE loan_installments 
           SET scheduled_amount = 0, 
               amount_paid = ?,
               status = 'Paid',
               payment_date = ?
           WHERE installment_id = ?`,
          [scheduledAmount, paymentDate, nextData.installment_id]
        );
        remainingOverpayment = Math.round((remainingOverpayment - scheduledAmount) * 100) / 100;
      }
    }
  } catch (error) {
    console.error('Error in handleOverpayment:', error);
    throw error;
  }
}

// Handle Underpayment (Fixed)
async function handleUnderpayment(connection, loanId, underpaymentAmount) {
  try {
    const underpayment = Math.round(parseFloat(underpaymentAmount) * 100) / 100;

    const [nextInstallment] = await connection.query(
      `SELECT * FROM loan_installments
       WHERE loan_id = ? AND status = 'Pending'
       ORDER BY installment_month ASC LIMIT 1`,
      [loanId]
    );

    if (nextInstallment.length > 0) {
      const nextData = nextInstallment[0];
      const scheduledAmount = parseFloat(nextData.scheduled_amount) || 0;
      const amountAlreadyPaid = parseFloat(nextData.amount_paid) || 0;
      
      // Increase the amount due for the next installment
      const newScheduledAmount = Math.round((scheduledAmount + underpayment) * 100) / 100;

      await connection.query(
        `UPDATE loan_installments SET scheduled_amount = ? WHERE installment_id = ?`,
        [newScheduledAmount, nextData.installment_id]
      );
    } else {
      // No pending installment, create a new one for underpayment
      const nextMonth = new Date();
      nextMonth.setMonth(nextMonth.getMonth() + 1);

      await connection.query(
        `INSERT INTO loan_installments
         (loan_id, installment_month, scheduled_amount, status)
         VALUES (?, ?, ?, 'Pending')`,
        [loanId, nextMonth.toISOString().split('T')[0], underpayment, underpayment]
      );
    }
  } catch (error) {
    console.error('Error in handleUnderpayment:', error);
    throw error;
  }
}

// Update guarantor status
exports.updateGuarantorStatus = async (req, res) => {
  const { id } = req.params;
  const { guarantor_id, status } = req.body;

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    await connection.query(
      `UPDATE loan_guarantors 
       SET status = ?, approved_date = CURDATE() 
       WHERE guarantor_id = ? AND loan_id = ?`,
      [status, guarantor_id, id]
    );

    // Check if all guarantors are approved
    const [guarantors] = await connection.query(
      `SELECT status FROM loan_guarantors WHERE loan_id = ?`,
      [id]
    );

    if (guarantors.every(g => g.status === 'Approved')) {
      await connection.query(
        `UPDATE loans SET status = 'Active' WHERE loan_id = ?`,
        [id]
      );
    }

    await connection.commit();
    res.json({ message: "Guarantor status updated successfully" });

  } catch (error) {
    await connection.rollback();
    console.error("Error updating guarantor:", error);
    res.status(500).json({ error: "Failed to update guarantor" });
  } finally {
    connection.release();
  }
};

// Get employee loan history
exports.getEmployeeLoanHistory = async (req, res) => {
  const { employee_id } = req.params;
  
  try {
    const [loans] = await db.query(`
      SELECT l.*, 
             (SELECT COUNT(*) FROM loan_installments li 
              WHERE li.loan_id = l.loan_id AND li.status = 'Paid') as paid_installments,
             (SELECT COUNT(*) FROM loan_installments li 
              WHERE li.loan_id = l.loan_id) as total_installments
      FROM loans l
      WHERE l.employee_id = ?
      ORDER BY l.created_at DESC
    `, [employee_id]);

    res.json(loans);
  } catch (error) {
    console.error("Error fetching loan history:", error);
    res.status(500).json({ error: "Failed to fetch loan history" });
  }
};

// Get loans for payment management
exports.getLoansForPayment = async (req, res) => {
  try {
    const [loans] = await db.query(`
      SELECT l.*, ep.full_name, ep.nic_number, s.store_code,
             (SELECT COUNT(*) FROM loan_installments li 
              WHERE li.loan_id = l.loan_id AND li.status = 'Paid') as paid_installments,
             (SELECT COUNT(*) FROM loan_installments li 
              WHERE li.loan_id = l.loan_id) as total_installments
      FROM loans l
      JOIN employees e ON l.employee_id = e.employee_id
      JOIN employee_personal ep ON e.personal_id = ep.personal_id
      LEFT JOIN stores s ON e.store_id = s.store_id
      WHERE l.status = 'Active'
      ORDER BY ep.full_name
    `);
    res.json(loans);
  } catch (error) {
    console.error("Error fetching loans for payment:", error);
    res.status(500).json({ error: "Failed to fetch loans for payment" });
  }
};

// Get upcoming installments for a loan
exports.getUpcomingInstallments = async (req, res) => {
  const { id } = req.params;
  
  try {
    const [installments] = await db.query(`
      SELECT * FROM loan_installments 
      WHERE loan_id = ? AND (status = 'Pending' OR status = 'Overdue')
      ORDER BY installment_month
    `, [id]);

    res.json(installments);
  } catch (error) {
    console.error("Error fetching upcoming installments:", error);
    res.status(500).json({ error: "Failed to fetch upcoming installments" });
  }
};

// Get payment history for a loan
exports.getPaymentHistory = async (req, res) => {
  const { id } = req.params;
  
  try {
    const [payments] = await db.query(`
      SELECT * FROM loan_installments 
      WHERE loan_id = ? AND status = 'Paid'
      ORDER BY payment_date DESC
    `, [id]);

    res.json(payments);
  } catch (error) {
    console.error("Error fetching payment history:", error);
    res.status(500).json({ error: "Failed to fetch payment history" });
  }
};

// Get all active loans with payment details for admin
exports.getActiveLoansForAdmin = async (req, res) => {
  try {
    const [loans] = await db.query(`
      SELECT l.*, ep.full_name, ep.nic_number, s.store_code,
             (SELECT COUNT(*) FROM loan_installments li 
              WHERE li.loan_id = l.loan_id AND li.status = 'Paid') as paid_installments,
             (SELECT COUNT(*) FROM loan_installments li 
              WHERE li.loan_id = l.loan_id) as total_installments,
             (SELECT SUM(amount_paid) FROM loan_installments li 
              WHERE li.loan_id = l.loan_id AND li.status = 'Paid') as total_paid,
             l.remaining_balance
      FROM loans l
      JOIN employees e ON l.employee_id = e.employee_id
      JOIN employee_personal ep ON e.personal_id = ep.personal_id
      LEFT JOIN stores s ON e.store_id = s.store_id
      WHERE l.status IN ('Active', 'Pending')
      ORDER BY ep.full_name
    `);
    res.json(loans);
  } catch (error) {
    console.error("Error fetching active loans for admin:", error);
    res.status(500).json({ error: "Failed to fetch active loans" });
  }
};

// Get installments for a specific loan
exports.getLoanInstallments = async (req, res) => {
  const { id } = req.params;
  try {
    const [installments] = await db.query(`
      SELECT * FROM loan_installments WHERE loan_id = ? ORDER BY installment_month
    `, [id]);

    res.json(installments);
  } catch (error) {
    console.error("Error fetching installments:", error);
    res.status(500).json({ error: "Failed to fetch installments" });
  }
};

// Update installment month and balance for a specific loan - FIXED
exports.updateInstallmentMonth = async (req, res) => {
  const { id } = req.params; // loan_id
  const { installment_id, installment_month, amount_paid, status } = req.body;

  if (!installment_id || !id) {
    return res.status(400).json({ error: "installment_id and loan_id are required" });
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    // Get current installment
    const [installment] = await connection.query(
      `SELECT * FROM loan_installments WHERE installment_id = ? AND loan_id = ?`,
      [installment_id, id]
    );

    if (installment.length === 0) throw new Error("Installment not found");

    const installmentData = installment[0];

    // Ensure proper number conversion
    const scheduledAmount = parseFloat(installmentData.scheduled_amount || installmentData.amount) || 0;
    const paidAmount = parseFloat(amount_paid) || 0;

    const amountDifference = paidAmount - scheduledAmount;

    // Format to 2 decimal places
    const numericPaidAmount = Math.round(paidAmount * 100) / 100;

    // Update installment
    await connection.query(
      `UPDATE loan_installments 
       SET installment_month = ?, 
           amount_paid = ?, 
           status = ?, 
           payment_date = CASE WHEN ? = 'Paid' THEN CURDATE() ELSE NULL END
       WHERE installment_id = ? AND loan_id = ?`,
      [installment_month, numericPaidAmount, status, status, installment_id, id]
    );

    if (status === 'Paid') {
      await connection.query(
        `UPDATE loans SET remaining_balance = remaining_balance - ? WHERE loan_id = ?`,
        [numericPaidAmount, id]
      );

      if (amountDifference > 0) {
        await handleOverpayment(connection, id, amountDifference);
      } else if (amountDifference < 0) {
        await handleUnderpayment(connection, id, Math.abs(amountDifference));
      }
    }

    // Check if loan is fully paid
    const [loan] = await connection.query(
      `SELECT remaining_balance FROM loans WHERE loan_id = ?`,
      [id]
    );

    if (loan.length > 0 && loan[0].remaining_balance <= 0) {
      await connection.query(
        `UPDATE loans SET status = 'Completed', end_date = CURDATE(), completed_date = CURDATE() 
         WHERE loan_id = ?`,
        [id]
      );
    }

    await connection.commit();
    res.json({ message: "Installment updated successfully" });

  } catch (error) {
    await connection.rollback();
    console.error("Error updating installment:", error);
    res.status(500).json({ error: error.message || "Failed to update installment" });
  } finally {
    connection.release();
  }
};

// Get all loans for admin management
exports.getAllLoansForAdmin = async (req, res) => {
  try {
    const [loans] = await db.query(`
      SELECT l.*, ep.full_name, ep.nic_number, s.store_code,
             (SELECT COUNT(*) FROM loan_installments li 
              WHERE li.loan_id = l.loan_id AND li.status = 'Paid') as paid_installments,
             (SELECT COUNT(*) FROM loan_installments li 
              WHERE li.loan_id = l.loan_id) as total_installments,
             (SELECT SUM(amount_paid) FROM loan_installments li 
              WHERE li.loan_id = l.loan_id AND li.status = 'Paid') as total_paid,
             l.remaining_balance
      FROM loans l
      JOIN employees e ON l.employee_id = e.employee_id
      JOIN employee_personal ep ON e.personal_id = ep.personal_id
      LEFT JOIN stores s ON e.store_id = s.store_id
      ORDER BY l.created_at DESC
    `);
    res.json(loans);
  } catch (error) {
    console.error("Error fetching loans for admin:", error);
    res.status(500).json({ error: "Failed to fetch loans" });
  }
};

// NEW: Get employee monthly installment amount
exports.getEmployeeMonthlyInstallment = async (req, res) => {
  const { employee_id } = req.params;
  
  try {
    const [activeLoan] = await db.query(`
      SELECT monthly_installment, remaining_balance
      FROM loans 
      WHERE employee_id = ? 
      LIMIT 1
    `, [employee_id]);

    if (activeLoan.length === 0) {
      return res.json({ monthly_installment: 0, remaining_balance: 0 });
    }

    res.json({ 
      monthly_installment: activeLoan[0].monthly_installment,
      remaining_balance: activeLoan[0].remaining_balance
    });
  } catch (error) {
    console.error("Error fetching monthly installment:", error);
    res.status(500).json({ error: "Failed to fetch monthly installment" });
  }
};

// NEW: Make a custom payment (for paying any amount towards the loan)
exports.makeCustomPayment = async (req, res) => {
  const { id } = req.params; // loan_id
  const { payment_date, amount_paid, description } = req.body;

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    // Update the loan's remaining balance
    await connection.query(
      `UPDATE loans SET remaining_balance = remaining_balance - ? WHERE loan_id = ?`,
      [amount_paid, id]
    );

    // Create a custom payment record
    await connection.query(
      `INSERT INTO loan_custom_payments (loan_id, payment_date, amount_paid, description)
       VALUES (?, ?, ?, ?)`,
      [id, payment_date, amount_paid, description || 'Custom payment']
    );

    // Handle overpayment by creating a new installment or adjusting future installments
    if (amount_paid > 0) {
      await handleOverpayment(connection, id, amount_paid);
    }

    // Check if loan is completed
    const [loan] = await connection.query(
      `SELECT remaining_balance FROM loans WHERE loan_id = ?`,
      [id]
    );

    if (loan.length > 0 && loan[0].remaining_balance <= 0) {
      await connection.query(
        `UPDATE loans SET status = 'Completed', end_date = CURDATE(), completed_date = CURDATE() 
         WHERE loan_id = ?`,
        [id]
      );
      
      // Mark any remaining installments as paid
      await connection.query(
        `UPDATE loan_installments SET status = 'Paid' 
         WHERE loan_id = ? AND status != 'Paid'`,
        [id]
      );
    }

    await connection.commit();
    res.json({ message: "Custom payment recorded successfully" });

  } catch (error) {
    await connection.rollback();
    console.error("Error recording custom payment:", error);
    res.status(500).json({ error: error.message || "Failed to record custom payment" });
  } finally {
    connection.release();
  }
};

// NEW: Get custom payments for a loan
exports.getCustomPayments = async (req, res) => {
  const { id } = req.params;
  
  try {
    const [payments] = await db.query(`
      SELECT * FROM loan_custom_payments 
      WHERE loan_id = ? 
      ORDER BY payment_date DESC
    `, [id]);

    res.json(payments);
  } catch (error) {
    console.error("Error fetching custom payments:", error);
    res.status(500).json({ error: "Failed to fetch custom payments" });
  }
};

// NEW: Admin update installment amount (amount_paid only, keeps scheduled_amount intact)
exports.adminUpdateInstallmentAmount = async (req, res) => {
  const { id } = req.params; // loan_id
  const { installment_id, amount_paid, payment_date } = req.body;

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    // Get the installment details
    const [installment] = await connection.query(
      `SELECT * FROM loan_installments WHERE installment_id = ? AND loan_id = ?`,
      [installment_id, id]
    );

    if (installment.length === 0) {
      throw new Error("Installment not found");
    }

    const installmentData = installment[0];
    const scheduledAmount = parseFloat(installmentData.scheduled_amount) || parseFloat(installmentData.amount);
    const paidAmount = Math.round(parseFloat(amount_paid) * 100) / 100;

    // Calculate the difference from the previous payment
    const previousPaidAmount = parseFloat(installmentData.amount_paid) || 0;
    const paymentDifference = paidAmount - previousPaidAmount;

    // Update the installment - only change amount_paid, keep scheduled_amount intact
    await connection.query(
      `UPDATE loan_installments 
       SET payment_date = ?, amount_paid = ?, status = CASE WHEN ? > 0 THEN 'Paid' ELSE status END
       WHERE installment_id = ? AND loan_id = ?`,
      [payment_date, paidAmount, paidAmount, installment_id, id]
    );

    // Update the loan's remaining balance with the difference
    await connection.query(
      `UPDATE loans SET remaining_balance = remaining_balance - ? WHERE loan_id = ?`,
      [paymentDifference, id]
    );

    // Check if loan is fully paid
    const [loan] = await connection.query(
      `SELECT remaining_balance FROM loans WHERE loan_id = ?`,
      [id]
    );

    if (loan.length > 0 && loan[0].remaining_balance <= 0) {
      await connection.query(
        `UPDATE loans SET status = 'Completed', end_date = CURDATE(), completed_date = CURDATE() 
         WHERE loan_id = ?`,
        [id]
      );

      // Mark remaining installments as paid
      await connection.query(
        `UPDATE loan_installments SET status = 'Paid' 
         WHERE loan_id = ? AND status != 'Paid'`,
        [id]
      );
    }

    await connection.commit();
    res.json({ message: "Installment amount updated successfully" });

  } catch (error) {
    await connection.rollback();
    console.error("Error updating installment amount:", error);
    res.status(500).json({ error: error.message || "Failed to update installment amount" });
  } finally {
    connection.release();
  }
};