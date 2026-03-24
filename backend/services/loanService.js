/**
 * Admin adjustment for loan installment
 * @param {number} installmentId - The ID of the installment to adjust
 * @param {number} actualAmount - The amount actually paid
 * @param {string} notes - Admin notes for the adjustment
 */
async function adjustLoanInstallment(installmentId, actualAmount, notes = '') {
  try {
    // Get current installment details
    const [installmentRows] = await pool.execute(
      `SELECT * FROM loan_installments WHERE installment_id = ?`,
      [installmentId]
    );
    
    if (installmentRows.length === 0) {
      throw new Error('Installment not found');
    }
    
    const installment = installmentRows[0];
    const scheduledAmount = parseFloat(installment.scheduled_amount);
    const loanId = installment.loan_id;
    
    // Calculate the difference
    const difference = actualAmount - scheduledAmount;
    
    if (difference === 0) {
      // No adjustment needed
      await pool.execute(
        `UPDATE loan_installments 
         SET amount_paid = ?, status = 'paid', updated_at = NOW()
         WHERE installment_id = ?`,
        [actualAmount, installmentId]
      );
      return { success: true, message: 'Payment recorded without adjustment' };
    }
    
    if (difference > 0) {
      // Overpayment - apply to next installment
      await handleOverpayment(installmentId, loanId, actualAmount, difference, notes);
    } else {
      // Underpayment - add to next installment
      await handleUnderpayment(installmentId, loanId, actualAmount, Math.abs(difference), notes);
    }
    
    return { success: true, message: 'Adjustment processed successfully' };
  } catch (error) {
    console.error('Error adjusting loan installment:', error);
    return { success: false, message: error.message };
  }
}

/**
 * Handle overpayment - apply excess to next installment
 */
async function handleOverpayment(installmentId, loanId, actualAmount, overpaymentAmount, notes) {
  // Mark current installment as paid
  await pool.execute(
    `UPDATE loan_installments 
     SET amount_paid = ?, status = 'paid', 
         adjusted_amount = ?, admin_notes = ?, adjustment_date = NOW()
     WHERE installment_id = ?`,
    [actualAmount, overpaymentAmount, notes, installmentId]
  );
  
  // Get next installment
  const [nextInstallmentRows] = await pool.execute(
    `SELECT * FROM loan_installments 
     WHERE loan_id = ? AND status != 'paid'
     ORDER BY installment_month ASC
     LIMIT 1`,
    [loanId]
  );
  
  if (nextInstallmentRows.length > 0) {
    const nextInstallment = nextInstallmentRows[0];
    const newScheduledAmount = parseFloat(nextInstallment.scheduled_amount) - overpaymentAmount;
    
    // Update next installment with reduced amount
    await pool.execute(
      `UPDATE loan_installments 
       SET scheduled_amount = ?, carried_forward = ?,
           admin_notes = CONCAT(IFNULL(admin_notes, ''), '; Adjusted based on overpayment from previous installment')
       WHERE installment_id = ?`,
      [newScheduledAmount, overpaymentAmount, nextInstallment.installment_id]
    );
  } else {
    // No future installments, update loan to mark as overpaid
    await pool.execute(
      `UPDATE loans 
       SET remaining_balance = remaining_balance - ?,
           status = 'overpaid'
       WHERE loan_id = ?`,
      [overpaymentAmount, loanId]
    );
  }
}

/**
 * Handle underpayment - add deficit to next installment
 */
async function handleUnderpayment(installmentId, loanId, actualAmount, underpaymentAmount, notes) {
  // Record partial payment for current installment
  await pool.execute(
    `UPDATE loan_installments 
     SET amount_paid = ?, status = 'partially_paid',
         adjusted_amount = ?, admin_notes = ?, adjustment_date = NOW()
     WHERE installment_id = ?`,
    [actualAmount, -underpaymentAmount, notes, installmentId]
  );
  
  // Get next installment
  const [nextInstallmentRows] = await pool.execute(
    `SELECT * FROM loan_installments 
     WHERE loan_id = ? AND status != 'paid'
     ORDER BY installment_month ASC
     LIMIT 1`,
    [loanId]
  );
  
  if (nextInstallmentRows.length > 0) {
    const nextInstallment = nextInstallmentRows[0];
    const newScheduledAmount = parseFloat(nextInstallment.scheduled_amount) + underpaymentAmount;
    
    // Update next installment with increased amount
    await pool.execute(
      `UPDATE loan_installments 
       SET scheduled_amount = ?, carried_forward = ?,
           admin_notes = CONCAT(IFNULL(admin_notes, ''), '; Adjusted based on underpayment from previous installment')
       WHERE installment_id = ?`,
      [newScheduledAmount, -underpaymentAmount, nextInstallment.installment_id]
    );
  }
}