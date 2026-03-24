// routes/loanRoutes.js
const express = require('express');
const router = express.Router();
const loanManagementService = require('../services/loanManagementService');

// Get all loans for an employee - FIXED RESPONSE FORMAT
router.get('/employee/:employeeId', async (req, res) => {
  try {
    console.log(`API: Getting loans for employee ${req.params.employeeId}`);
    const loans = await loanManagementService.getEmployeeLoans(req.params.employeeId);
    console.log(`API: Found ${loans.length} loans`);
    
    // Return with success property that frontend expects
    res.json({ 
      success: true, 
      data: loans,
      message: loans.length > 0 ? 'Loans found' : 'No loans found'
    });
  } catch (error) {
    console.error('API Error getting employee loans:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message,
      data: [] 
    });
  }
});

// Get loan details - FIXED RESPONSE FORMAT
router.get('/:loanId', async (req, res) => {
  try {
    const loan = await loanManagementService.getLoanDetails(req.params.loanId);
    res.json({ 
      success: true, 
      data: loan 
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Adjust loan installment - FIXED RESPONSE FORMAT
router.put('/installment/:installmentId/adjust', async (req, res) => {
  try {
    const { adjustedAmount, adminNotes, carriedForward } = req.body;
    const result = await loanManagementService.adjustLoanInstallment(
      req.params.installmentId, 
      adjustedAmount, 
      adminNotes, 
      carriedForward
    );
    res.json({ 
      success: true, 
      data: result 
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Mark installment as paid - FIXED RESPONSE FORMAT
router.put('/installment/:installmentId/pay', async (req, res) => {
  try {
    const { paidAmount, paymentDate } = req.body;
    const result = await loanManagementService.markInstallmentPaid(
      req.params.installmentId, 
      paidAmount, 
      paymentDate
    );
    res.json({ 
      success: true, 
      data: result 
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Create new loan - FIXED RESPONSE FORMAT
router.post('/', async (req, res) => {
  try {
    const { employeeId, ...loanData } = req.body;
    const result = await loanManagementService.createEmployeeLoan(employeeId, loanData);
    res.json({ 
      success: true, 
      data: result 
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Close loan - FIXED RESPONSE FORMAT
router.put('/:loanId/close', async (req, res) => {
  try {
    const result = await loanManagementService.closeLoan(req.params.loanId);
    res.json({ 
      success: true, 
      data: result 
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Debug endpoint to check employee loans
router.get('/debug/employee/:employeeId', async (req, res) => {
  try {
    const [employee] = await pool.execute(
      'SELECT * FROM employees WHERE employee_id = ?',
      [req.params.employeeId]
    );
    
    const [loans] = await pool.execute(
      'SELECT * FROM loans WHERE employee_id = ?',
      [req.params.employeeId]
    );
    
    res.json({
      success: true,
      data: {
        employeeExists: employee.length > 0,
        employee: employee[0] || null,
        loansCount: loans.length,
        loans: loans
      }
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

module.exports = router;