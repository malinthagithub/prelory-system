const express = require('express');
const router = express.Router();
const { 
  getDailyWage, 
  getMonthlySalary, 
  getDateRangeSalary,
  getAllDailyWages, 
  getAllMonthlySalaries,
  getAllDateRangeSalaries,
  getSalaryBreakdownByCategory,
  getMonthlySalaryByNIC,
  updateEmployeeTime,
  addEmployeeAdvance,
  getEmployeeAdvances,
  deleteEmployeeAdvance,
  getEmployeeLoanInstallmentsForMonth,
  getAllEmployeesLoanInstallments,
  addEmployeeLoan,
  getEmployeeLoanSummary,
  // ADD THE WAGE HISTORY CONTROLLER FUNCTIONS
  updateEmployeeWageHistory,
  getEmployeeWageHistory
} = require('../controllers/salaryController');

// Add the new controller functions for deductions and benefits
const {
  getEmployeeDeductionsBenefits,
  saveEmployeeDeductionsBenefits
} = require('../controllers/deductionsBenefitsController');

// Debug middleware to log all requests
router.use((req, res, next) => {
  console.log(`Salary API Called: ${req.method} ${req.originalUrl}`);
  console.log('Params:', req.params);
  console.log('Query:', req.query);
  next();
});

// ⚠️⚠️⚠️ CRITICAL: "ALL" ROUTES MUST COME FIRST ⚠️⚠️⚠️

// Calculate daily wages for all employees for a specific date
router.get('/daily/all/:date', getAllDailyWages);

// Calculate monthly salaries for all employees  
router.get('/monthly/all/:month', getAllMonthlySalaries);

// Calculate date range salaries for all employees
router.get('/daterange/all/:startDate/:endDate', getAllDateRangeSalaries);

// Get salary breakdown by category for a month
router.get('/breakdown/category/:month', getSalaryBreakdownByCategory);

// NEW: Deductions and Benefits Routes
router.get('/deductions-benefits/:employeeId/:period', getEmployeeDeductionsBenefits);
router.post('/deductions-benefits/:employeeId/:period', saveEmployeeDeductionsBenefits);

// Calculate daily wage for a specific employee
router.get('/daily/:employeeId/:date', getDailyWage);

// Calculate monthly salary for a specific employee
router.get('/monthly/:employeeId/:month', getMonthlySalary);

// Calculate date range salary for a specific employee
router.get('/daterange/:employeeId/:startDate/:endDate', getDateRangeSalary);
router.get('/monthly-by-nic/:nicNumber/:month', getMonthlySalaryByNIC);

// Add these routes to your salary routes file
const { checkIfPublicHoliday } = require('../services/salaryCalculationService');

// Get all public holidays
router.get('/holidays', async (req, res) => {
  try {
    const pool = require('../config/db');
    const [holidays] = await pool.execute(
      'SELECT * FROM public_holidays ORDER BY holiday_date DESC'
    );
    res.json({ success: true, data: holidays });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get holidays for specific year
router.get('/holidays/:year', async (req, res) => {
  try {
    const { year } = req.params;
    const pool = require('../config/db');
    
    const [holidays] = await pool.execute(
      'SELECT * FROM public_holidays WHERE YEAR(holiday_date) = ? ORDER BY holiday_date',
      [year]
    );
    
    res.json({
      success: true,
      data: holidays
    });
  } catch (error) {
    console.error('Error fetching holidays by year:', error);
    res.status(500).json({
      error: 'Failed to fetch holidays',
      message: error.message
    });
  }
});

// =============================================================================
// WAGE HISTORY MANAGEMENT ROUTES
// =============================================================================

// Update wage history for an employee
router.post('/wage-history/:employeeId', async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { rateId, effectiveDate } = req.body;
    
    if (!rateId) {
      return res.status(400).json({
        error: 'Rate ID is required'
      });
    }
    
    const result = await updateEmployeeWageHistory(
      parseInt(employeeId), 
      parseInt(rateId), 
      effectiveDate
    );
    
    res.json({
      success: true,
      message: 'Wage history updated successfully',
      data: result
    });
  } catch (error) {
    console.error('Error updating wage history:', error);
    res.status(500).json({
      error: 'Failed to update wage history',
      message: error.message
    });
  }
});

// Get wage history for an employee
router.get('/wage-history/:employeeId', async (req, res) => {
  try {
    const { employeeId } = req.params;
    
    const history = await getEmployeeWageHistory(parseInt(employeeId));
    
    res.json({
      success: true,
      data: history
    });
  } catch (error) {
    console.error('Error getting wage history:', error);
    res.status(500).json({
      error: 'Failed to get wage history',
      message: error.message
    });
  }
});

// Bulk update wage history for multiple employees
router.post('/wage-history/bulk-update', async (req, res) => {
  try {
    const { storeId, gender, category, rateId, effectiveDate } = req.body;
    
    if (!rateId) {
      return res.status(400).json({
        error: 'Rate ID is required'
      });
    }

    // Import the bulk update function
    const { bulkUpdateWageHistory } = require('../services/salaryCalculationService');
    
    const result = await bulkUpdateWageHistory(
      storeId, 
      gender, 
      category, 
      parseInt(rateId), 
      effectiveDate
    );
    
    res.json({
      success: true,
      message: 'Bulk wage history update completed',
      data: result
    });
  } catch (error) {
    console.error('Error in bulk wage history update:', error);
    res.status(500).json({
      error: 'Failed to update wage history',
      message: error.message
    });
  }
});

// Add public holiday
router.post('/holidays', async (req, res) => {
  try {
    const { holiday_date, holiday_name } = req.body;
    const pool = require('../config/db');
    
    const [result] = await pool.execute(
      'INSERT INTO public_holidays (holiday_date, holiday_name) VALUES (?, ?)',
      [holiday_date, holiday_name]
    );
    
    res.json({ success: true, data: { id: result.insertId } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete public holiday
router.delete('/holidays/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const pool = require('../config/db');
    
    await pool.execute(
      'DELETE FROM public_holidays WHERE id = ?',
      [id]
    );
    
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
// =============================================================================
// DEBUG ROUTES - Add to your rates routes file
// =============================================================================

// Test bulk update function
router.post('/debug/test-bulk-update', async (req, res) => {
  try {
    const { storeId, gender, category, rateId, effectiveDate } = req.body;
    
    console.log('🔍 DEBUG - Testing bulkUpdateWageHistory');
    console.log('Parameters:', { storeId, gender, category, rateId, effectiveDate });
    
    // Test if function exists
    if (typeof bulkUpdateWageHistory !== 'function') {
      return res.status(500).json({
        error: '❌ bulkUpdateWageHistory function not found'
      });
    }
    
    const result = await bulkUpdateWageHistory(
      storeId, 
      gender, 
      category, 
      parseInt(rateId), 
      effectiveDate
    );
    
    res.json({
      success: true,
      message: 'Bulk update test completed',
      data: result
    });
  } catch (error) {
    console.error('❌ Error in bulk update test:', error);
    res.status(500).json({
      error: 'Bulk update test failed',
      message: error.message,
      stack: error.stack
    });
  }
});

// Debug wage history for an employee
router.get('/debug/wage-history/:employeeId', async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { date } = req.query;
    
    const debugInfo = await debugWageHistory(parseInt(employeeId), date);
    
    res.json({
      success: true,
      data: debugInfo
    });
  } catch (error) {
    console.error('Error in wage history debug:', error);
    res.status(500).json({
      error: 'Debug failed',
      message: error.message
    });
  }
});
// Add to routes/salary.js
router.post('/initialize-october-wages', async (req, res) => {
  try {
    const { initializeOctoberWageHistory } = require('../services/salaryCalculationService');
    
    await initializeOctoberWageHistory();
    
    res.json({
      success: true,
      message: 'October wage history initialization completed'
    });
  } catch (error) {
    console.error('Error initializing October wages:', error);
    res.status(500).json({
      error: 'Failed to initialize October wages',
      message: error.message
    });
  }
});
// Add this route to your routes file (e.g., routes/salary.js)
router.post('/admin/advance', addEmployeeAdvance);
router.get('/advances/:employeeId', getEmployeeAdvances);
router.delete('/admin/advance/:advanceId', deleteEmployeeAdvance);
router.post('/admin/update-employee-time', updateEmployeeTime);

module.exports = router;