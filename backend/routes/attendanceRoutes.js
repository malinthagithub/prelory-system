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
  getMonthlySalaryByNIC  // Make sure this is imported
} = require('../controllers/salaryController');

// Existing routes
router.get('/daily/:employeeId/:date', getDailyWage);
router.get('/monthly/:employeeId/:month', getMonthlySalary);
router.get('/range/:employeeId/:startDate/:endDate', getDateRangeSalary);
router.get('/daily-all/:date', getAllDailyWages);
router.get('/monthly-all/:month', getAllMonthlySalaries);
router.get('/range-all/:startDate/:endDate', getAllDateRangeSalaries);
router.get('/breakdown/:month', getSalaryBreakdownByCategory);

// NEW ROUTE: Add this for NIC-based search
router.get('/monthly-by-nic/:nicNumber/:month', getMonthlySalaryByNIC);

module.exports = router;