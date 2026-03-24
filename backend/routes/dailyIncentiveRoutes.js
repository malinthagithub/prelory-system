const express = require('express');
const router = express.Router();
const dailyIncentiveController = require('../controllers/dailyIncentiveController');

// Get incentive status for specific store and date
router.get('/:store_id/:date', dailyIncentiveController.getDailyIncentive);

// Get all incentives for a specific store and month
router.get('/store/:store_id/month/:year/:month', dailyIncentiveController.getMonthlyIncentives);

// Get all incentives for ALL stores in a month
router.get('/month/:year/:month', dailyIncentiveController.getAllStoresMonthlyIncentives);

// Set incentive status for specific store and date
router.post('/', dailyIncentiveController.setDailyIncentive);

// Bulk update incentives for multiple stores/dates
router.post('/bulk-update', dailyIncentiveController.bulkUpdateIncentives);

// Delete incentive data for specific store and date
router.delete('/:store_id/:date', dailyIncentiveController.deleteDailyIncentive);

// Get incentive summary for a specific store in a month
router.get('/summary/store/:store_id/:year/:month', dailyIncentiveController.getStoreIncentiveSummary);
// Add this to your routes
router.get('/debug/structure', dailyIncentiveController.debugDatabaseStructure);
// Get incentive summary for ALL stores in a month
router.get('/summary/all/:year/:month', dailyIncentiveController.getAllStoresIncentiveSummary);

// Get incentive data for all stores in a date range
router.get('/range/:start_date/:end_date', dailyIncentiveController.getStoresIncentiveByDateRange);

module.exports = router;