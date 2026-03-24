const express = require("express");
const router = express.Router();
const autoSyncController = require("../controllers/autoSyncController");

// @route   POST /api/auto-sync/date
// @desc    Sync all employees for specific date
// @access  Public
router.post("/date", (req, res) => autoSyncController.syncAllEmployeesForDate(req, res));

// @route   POST /api/auto-sync/date-range
// @desc    Sync all employees for date range
// @access  Public
router.post("/date-range", (req, res) => autoSyncController.syncAllEmployeesForDateRange(req, res));

// @route   POST /api/auto-sync/today
// @desc    Auto sync all employees for today
// @access  Public
router.post("/today", (req, res) => autoSyncController.syncToday(req, res));

// @route   POST /api/auto-sync/yesterday
// @desc    Auto sync all employees for yesterday
// @access  Public
router.post("/yesterday", (req, res) => autoSyncController.syncYesterday(req, res));

// @route   POST /api/auto-sync/last-7-days
// @desc    Auto sync all employees for last 7 days
// @access  Public
router.post("/last-7-days", (req, res) => autoSyncController.syncLast7Days(req, res));

// @route   GET /api/auto-sync/status
// @desc    Get sync status and statistics
// @access  Public
router.get("/status", (req, res) => autoSyncController.getSyncStatus(req, res));

module.exports = router;