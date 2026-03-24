const express = require("express");
const router = express.Router();
const employeeAttendanceController = require("../controllers/employeeAttendanceController");

// @route   POST /api/attendance/sync
// @desc    Sync attendance from company DB to your DB
// @access  Public
router.post("/sync", employeeAttendanceController.syncAttendance);

// @route   POST /api/attendance/your-data
// @desc    Get attendance from your MySQL database only
// @access  Public
router.post("/your-data", employeeAttendanceController.getYourAttendance);

// @route   GET /api/attendance/health
// @desc    Health check endpoint
// @access  Public
router.get("/health", employeeAttendanceController.healthCheck);

module.exports = router;