const express = require('express');
const router = express.Router();
const storeAttendanceController = require('../controllers/storeAttendanceController');

/**
 * @route GET /api/store-attendance/monthly
 * @description Get store-wise monthly attendance report
 * @access Public
 * @query {number} [month] - Month number (1-12)
 * @query {number} [year] - Year
 * @query {number} [store_id] - Specific store ID
 */
router.get('/monthly', storeAttendanceController.getStoreMonthlyAttendance);

/**
 * @route GET /api/store-attendance/weekly
 * @description Get store-wise weekly attendance report
 * @access Public
 * @query {string} [week_start] - Start date (YYYY-MM-DD)
 * @query {string} [week_end] - End date (YYYY-MM-DD)
 * @query {number} [store_id] - Specific store ID
 */
router.get('/weekly', storeAttendanceController.getStoreWeeklyAttendance);

/**
 * @route GET /api/store-attendance/detailed
 * @description Get detailed store attendance with filters
 * @access Public
 * @query {number} store_id - Store ID (required)
 * @query {string} [period] - 'week' or 'month'
 * @query {string} [category] - Employee category filter
 * @query {string} [work_type] - 'Full Time' or 'Part Time'
 */
router.get('/detailed', storeAttendanceController.getStoreAttendanceDetailed);

/**
 * @route GET /api/store-attendance/comparison
 * @description Get store comparison report
 * @access Public
 * @query {string} [period] - 'week' or 'month'
 */
router.get('/comparison', storeAttendanceController.getStoreComparisonReport);

/**
 * @route GET /api/store-attendance/stores
 * @description Get all stores list
 * @access Public
 */
router.get('/stores', storeAttendanceController.getAllStores);
// In your routes file
router.get('/date-range', storeAttendanceController.getStoreAttendanceByDateRange);
module.exports = router;