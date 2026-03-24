const express = require("express");
const router = express.Router();
const attcontrollers = require("../controllers/attcontrollers");

// @route   GET /api/attendance/new-employees-first-month
// @desc    Get new employees who completed first month with attendance percentage
// @access  Private/Admin
router.get("/new-employees-first-month", attcontrollers.getNewEmployeesFirstMonth);

// @route   GET /api/attendance/employee-report/:employeeId
// @desc    Get detailed attendance report for a specific employee
// @access  Private/Admin
router.get("/employee-report/:employeeId", attcontrollers.getEmployeeAttendanceReport);

// @route   POST /api/attendance/send-notifications
// @desc    Send notifications to admin about new employees' first month attendance
// @access  Private/Admin
router.post("/send-notifications", attcontrollers.sendNewEmployeeNotifications);

// @route   GET /api/attendance/monthly-report
// @desc    Get monthly attendance report for all employees
// @access  Private/Admin
router.get("/monthly-report", attcontrollers.getMonthlyReport);

module.exports = router;