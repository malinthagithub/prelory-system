const express = require('express');
const router = express.Router();
const monthlyIncentiveController = require('../controllers/monthlyIncentiveController');

// Get incentive status for specific month and year
router.get('/:year/:month', monthlyIncentiveController.getMonthlyIncentive);

// Set incentive status for month (yes/no)
router.post('/', monthlyIncentiveController.setMonthlyIncentive);

// Get all incentive data for a year
router.get('/year/:year', monthlyIncentiveController.getYearlyIncentive);

// Bulk update incentive for multiple months
router.post('/bulk-update', monthlyIncentiveController.bulkUpdateIncentive);

// Delete incentive data for specific month
router.delete('/:year/:month', monthlyIncentiveController.deleteMonthlyIncentive);

module.exports = router;