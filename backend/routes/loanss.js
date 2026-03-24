// In your Express routes file
const express = require('express');
const router = express.Router();
const { adjustLoanInstallment } = require('../services/loanService');

// Admin endpoint to adjust loan installment
router.post('/admin/adjust-loan', async (req, res) => {
  try {
    const { installmentId, actualAmount, notes } = req.body;
    
    // Validate admin permissions here
    // if (!req.user.isAdmin) { return res.status(403).json({ error: 'Admin access required' }); }
    
    const result = await adjustLoanInstallment(installmentId, actualAmount, notes);
    
    if (result.success) {
      res.json({ message: result.message });
    } else {
      res.status(400).json({ error: result.message });
    }
  } catch (error) {
    console.error('Error in adjust-loan endpoint:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get loan details for employee
router.get('/admin/employee-loans/:employeeId', async (req, res) => {
  try {
    const { employeeId } = req.params;
    
    const [loans] = await pool.execute(
      `SELECT l.*, 
              li.installment_id, li.installment_month, li.scheduled_amount, 
              li.amount_paid, li.status, li.adjusted_amount, li.carried_forward,
              li.admin_notes, li.adjustment_date
       FROM loans l
       LEFT JOIN loan_installments li ON l.loan_id = li.loan_id
       WHERE l.employee_id = ?
       ORDER BY li.installment_month ASC`,
      [employeeId]
    );
    
    res.json(loans);
  } catch (error) {
    console.error('Error fetching employee loans:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;