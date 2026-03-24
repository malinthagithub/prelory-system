// controllers/incentiveController.js
const express = require('express');
const router = express.Router();

// Import the incentive service correctly
const incentiveService = require('../services/incentiveCalculator');

// Helper function to validate date format
function isValidDate(dateString) {
    const regex = /^\d{4}-\d{2}-\d{2}$/;
    if (!regex.test(dateString)) return false;
    const date = new Date(dateString);
    return date instanceof Date && !isNaN(date);
}

// Helper function to validate employee ID
function isValidEmployeeId(employeeId) {
    const id = parseInt(employeeId, 10);
    return !isNaN(id) && id > 0;
}

// Get current base amount from database
async function getCurrentBaseAmount() {
    try {
        const pool = require('../config/db');
        const [currentRows] = await pool.execute(
            `SELECT base_incentive_amount 
             FROM payroll_new_db.incentive_base_config 
             ORDER BY updated_at DESC 
             LIMIT 1`
        );
        return currentRows.length > 0 ? currentRows[0].base_incentive_amount : 4500;
    } catch (error) {
        console.error('Error getting current base amount:', error);
        return 4500;
    }
}

// Get employee hire dates - YOU NEED TO ADD THIS FUNCTION
async function getEmployeeHireDates(employeeIds) {
    try {
        if (!employeeIds || employeeIds.length === 0) {
            console.log('No employee IDs provided for hire date lookup');
            return {};
        }
        
        const pool = require('../config/db');
        console.log(`Fetching hire dates for ${employeeIds.length} employees`);
        
        // Create placeholders for the SQL query
        const placeholders = employeeIds.map(() => '?').join(',');
        
        const [rows] = await pool.execute(
            `SELECT employee_id, hire_date 
             FROM payroll_new_db.employees 
             WHERE employee_id IN (${placeholders})`,
            employeeIds
        );
        
        // Create a map for quick lookup
        const hireDateMap = {};
        rows.forEach(emp => {
            hireDateMap[emp.employee_id] = emp.hire_date;
        });
        
        console.log(`Found hire dates for ${rows.length} employees`);
        return hireDateMap;
    } catch (error) {
        console.error('Error getting employee hire dates:', error);
        return {};
    }
}

/**
 * GET /api/incentive/base-amount
 * Get current base incentive amount and history
 */
router.get('/base-amount', async (req, res) => {
    try {
        const pool = require('../config/db');
        
        // Get current base amount from incentive_base_config table
        const [currentRows] = await pool.execute(
            `SELECT base_incentive_amount, updated_at, updated_by 
             FROM payroll_new_db.incentive_base_config 
             ORDER BY updated_at DESC 
             LIMIT 1`
        );
        
        // Get history from incentive_base_config table
        const [historyRows] = await pool.execute(
            `SELECT ibc.base_incentive_amount, ibc.updated_at, ibc.updated_by, e.employee_name as updatedByName
             FROM payroll_new_db.incentive_base_config ibc
             LEFT JOIN employees e ON ibc.updated_by = e.employee_id
             ORDER BY ibc.updated_at DESC 
             LIMIT 10`
        );
        
        const currentBaseAmount = currentRows.length > 0 ? currentRows[0].base_incentive_amount : 4500;
        
        // Calculate incentive matrix with current base amount
        const incentiveMatrix = {};
        
        Object.keys(incentiveService.INCENTIVE_MATRIX).forEach(lateKey => {
            incentiveMatrix[lateKey] = {};
            Object.keys(incentiveService.INCENTIVE_MATRIX[lateKey]).forEach(absentKey => {
                const percentage = incentiveService.INCENTIVE_MATRIX[lateKey][absentKey].percentage;
                incentiveMatrix[lateKey][absentKey] = {
                    percentage: percentage,
                    amount: (currentBaseAmount * percentage / 100)
                };
            });
        });
        
        res.json({
            success: true,
            data: {
                currentBaseAmount: currentBaseAmount,
                incentiveMatrix: incentiveMatrix,
                history: historyRows
            }
        });
    } catch (error) {
        console.error('Error getting base incentive amount:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * POST /api/incentive/base-amount
 * Update base incentive amount
 */
router.post('/base-amount', async (req, res) => {
    try {
        const { baseIncentiveAmount, updatedBy } = req.body;
        
        if (!baseIncentiveAmount || baseIncentiveAmount <= 0) {
            return res.status(400).json({
                success: false,
                error: 'Valid base incentive amount is required'
            });
        }
        
        const pool = require('../config/db');
        
        // Insert new base amount into incentive_base_config table
        await pool.execute(
            `INSERT INTO payroll_new_db.incentive_base_config (base_incentive_amount, updated_by) 
             VALUES (?, ?)`,
            [baseIncentiveAmount, updatedBy || 1]
        );
        
        // Calculate updated incentive matrix
        const incentiveMatrix = {};
        
        Object.keys(incentiveService.INCENTIVE_MATRIX).forEach(lateKey => {
            incentiveMatrix[lateKey] = {};
            Object.keys(incentiveService.INCENTIVE_MATRIX[lateKey]).forEach(absentKey => {
                const percentage = incentiveService.INCENTIVE_MATRIX[lateKey][absentKey].percentage;
                incentiveMatrix[lateKey][absentKey] = {
                    percentage: percentage,
                    amount: (baseIncentiveAmount * percentage / 100)
                };
            });
        });
        
        res.json({
            success: true,
            data: {
                baseIncentiveAmount: baseIncentiveAmount,
                incentiveMatrix: incentiveMatrix,
                message: 'Base incentive amount updated successfully'
            }
        });
    } catch (error) {
        console.error('Error updating base incentive amount:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * GET /api/incentive/all/month/:month
 * Get incentives for ALL employees for a specific month
 * USES CURRENT BASE AMOUNT FROM DATABASE
 */
router.get('/all/month/:month', async (req, res) => {
    try {
        const { month } = req.params;
        const { debug, empId } = req.query; // Added empId query parameter
        
        console.log(`=== DEBUG: GET /api/incentive/all/month/${month} ===`);
        
        // Validate month format (YYYY-MM)
        if (!/^\d{4}-\d{2}$/.test(month)) {
            console.log('❌ Invalid month format:', month);
            return res.status(400).json({
                success: false,
                error: 'Invalid month format. Use YYYY-MM'
            });
        }
        
        // Get current base amount from database
        const currentBaseAmount = await getCurrentBaseAmount();
        
        console.log(`📊 Getting incentives for ALL employees for month ${month}`);
        console.log(`💰 Using CURRENT base incentive amount: ${currentBaseAmount}`);
        
        // Get all employee IDs
        const allEmployeeIds = await incentiveService.getAllEmployeeIds();
        console.log(`📋 Total employees found: ${allEmployeeIds.length}`);
        
        // Check if employee 91 exists in the list
        if (allEmployeeIds.includes(91)) {
            console.log(`✅ Employee 91 found in employee list`);
        } else {
            console.log(`❌ Employee 91 NOT found in employee list!`);
        }
        
        // ========== ADDED: DEBUG FOR SPECIFIC EMPLOYEE (91) ==========
        console.log('\n🔍 ====== SPECIAL DEBUG FOR EMPLOYEE 91 ======');
        try {
            // Get salary data for employee 91 directly
            const salaryResponse = await axios.get(`http://localhost:5000/api/salary/monthly/91/${month}`);
            console.log('💰 Salary API response for employee 91:');
            console.log('- Status:', salaryResponse.data.success);
            console.log('- Present Days:', salaryResponse.data.data?.presentDays);
            console.log('- Weekday Present Days:', salaryResponse.data.data?.weekdayBreakdown?.presentDays);
            console.log('- Absent Days:', salaryResponse.data.data?.absentDays);
            console.log('- Total Working Days:', salaryResponse.data.data?.totalWorkingDays);
            
            // Get detailed attendance for employee 91
            const startDate = `${month}-01`;
            const lastDay = new Date(parseInt(month.split('-')[0]), parseInt(month.split('-')[1]), 0).getDate();
            const endDate = `${month}-${lastDay.toString().padStart(2, '0')}`;
            
            console.log(`\n📅 Getting attendance for date range: ${startDate} to ${endDate}`);
            
            // Use the incentive service to calculate attendance
            const attendanceData = await incentiveService.calculateActualAttendance(91, startDate, endDate);
            console.log('🎯 Incentive service attendance calculation:');
            console.log('- Present Days (incentive calc):', attendanceData.presentDays);
            console.log('- Absent Days (incentive calc):', attendanceData.totalAbsentDays);
            console.log('- Late Days:', attendanceData.lateDays);
            console.log('- Total Weekdays:', attendanceData.totalWeekdays);
            
            // Get daily incentives for the month
            const dailyIncentives = await incentiveService.getDailyIncentivesForMonth(month);
            console.log(`\n📊 Daily incentives count: ${dailyIncentives.length}`);
            
            // Calculate working days for store 57B
            const workingDaysData = await incentiveService.calculateTotalWorkingDays(
                startDate,
                endDate,
                dailyIncentives,
                "57B" // Hardcoded for employee 91
            );
            console.log('📈 Working days calculation for store 57B:');
            console.log('- Total Working Days:', workingDaysData.totalWorkingDays);
            console.log('- Weekdays:', workingDaysData.weekdays);
            console.log('- Extra Incentive Days:', workingDaysData.extraIncentiveDays);
            console.log('- Holidays:', workingDaysData.holidays);
            
            // Manually check attendance for Feb 10, 2026
            console.log('\n🔍 Checking specific date: 2026-02-10');
            const pool = require('../config/db');
            const attendanceSql = `
                SELECT 
                    DATE(punch_time) as attendance_date,
                    MIN(TIME(punch_time)) as first_punch,
                    MAX(TIME(punch_time)) as last_punch,
                    GROUP_CONCAT(TIME(punch_time) ORDER BY punch_time) as all_punch_times,
                    GROUP_CONCAT(punch_type ORDER BY punch_time) as all_punch_types
                FROM employee_attendance 
                WHERE employee_id = 91 
                AND DATE(punch_time) = '2026-02-10'
                GROUP BY DATE(punch_time)
            `;
            
            const [attendanceRows] = await pool.execute(attendanceSql);
            console.log('📅 Database attendance for Feb 10:');
            if (attendanceRows.length > 0) {
                const row = attendanceRows[0];
                console.log('- First punch:', row.first_punch);
                console.log('- Last punch:', row.last_punch);
                console.log('- All punches:', row.all_punch_times);
                console.log('- Punch types:', row.all_punch_types);
                
                // Calculate working hours manually
                const workingHours = incentiveService.calculateDailyWorkingHours(row);
                console.log('- Calculated working hours:', workingHours);
            } else {
                console.log('- No attendance records found in database');
            }
            
        } catch (debugError) {
            console.log('❌ Error during debugging:', debugError.message);
        }
        console.log('========================================\n');
        // ========== END OF DEBUG SECTION ==========
        
        // Get incentives for all employees with CURRENT base amount
        const incentives = await incentiveService.getMultipleEmployeeIncentives(
            allEmployeeIds,
            month,
            currentBaseAmount
        );
        
        // ========== ADDED: SPECIFIC CHECK FOR EMPLOYEE 91 ==========
        console.log('\n🎯 CHECKING FINAL RESULT FOR EMPLOYEE 91');
        const emp91Result = incentives.find(emp => emp.employeeId === 91);
        if (emp91Result) {
            console.log('📊 Employee 91 final incentive result:');
            console.log('- Present Days:', emp91Result.presentDays);
            console.log('- Absent Days:', emp91Result.absentDays);
            console.log('- Late Days:', emp91Result.lateDays);
            console.log('- Eligible:', emp91Result.eligible);
            console.log('- Reason:', emp91Result.reason);
            console.log('- Details:', emp91Result.details);
            
            if (emp91Result.error) {
                console.log('- ERROR:', emp91Result.error);
            }
        } else {
            console.log('❌ Employee 91 not found in incentives results!');
        }
        console.log('========================================\n');
        
        // ========== ADDED: GET HIRE DATES AND ADD TO RESPONSE ==========
        // Get hire dates for all employees
        const hireDateMap = await getEmployeeHireDates(allEmployeeIds);
        
        // Add hireDate to each employee's incentive data
        incentives.forEach(emp => {
            if (!emp.error && hireDateMap[emp.employeeId]) {
                emp.hireDate = hireDateMap[emp.employeeId];
            }
        });
        // ========== END OF ADDED CODE ==========
        
        // Calculate summary
        const successfulCalculations = incentives.filter(emp => !emp.error);
        const failedCalculations = incentives.filter(emp => emp.error);
        const eligibleEmployees = successfulCalculations.filter(emp => emp.eligible);
        
        const summary = {
            month: month,
            totalEmployees: incentives.length,
            successfulCalculations: successfulCalculations.length,
            failedCalculations: failedCalculations.length,
            eligibleEmployees: eligibleEmployees.length,
            ineligibleEmployees: successfulCalculations.length - eligibleEmployees.length,
            totalIncentiveAmount: eligibleEmployees.reduce((sum, emp) => sum + (emp.incentiveAmount || 0), 0),
            averageIncentive: eligibleEmployees.length > 0 ? 
                (eligibleEmployees.reduce((sum, emp) => sum + (emp.incentiveAmount || 0), 0) / eligibleEmployees.length).toFixed(2) : 0,
            baseIncentiveUsed: currentBaseAmount,
            baseAmountSource: 'database_current'
        };
        
        // Debug logging
        console.log('=== 🔍 ALL EMPLOYEES MONTH DEBUG ===');
        console.log('Month:', month);
        console.log('Base Amount Used:', currentBaseAmount);
        console.log('Hire dates fetched for:', Object.keys(hireDateMap).length, 'employees');
        console.log('Summary:', summary);
        
        // Add debug info to response if debug=true
        const responseData = {
            success: true,
            data: incentives,
            summary: summary,
            baseIncentiveUsed: currentBaseAmount
        };
        
        if (debug === 'true') {
            responseData.debug = {
                employee91Debug: emp91Result,
                month: month,
                timestamp: new Date().toISOString()
            };
        }
        
        res.json(responseData);
    } catch (error) {
        console.error('❌ Error getting monthly incentives for all employees:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});


/**
 * GET /api/incentive/all/range/:startDate/:endDate
 * Get incentives for ALL employees within a date range
 * USES CURRENT BASE AMOUNT FROM DATABASE
 */
router.get('/all/range/:startDate/:endDate', async (req, res) => {
    try {
        const { startDate, endDate } = req.params;
        const { debug } = req.query;
        
        console.log(`=== DEBUG: GET /api/incentive/all/range/${startDate}/${endDate} ===`);
        
        // Validate date format
        if (!isValidDate(startDate) || !isValidDate(endDate)) {
            console.log('❌ Invalid date format:', { startDate, endDate });
            return res.status(400).json({
                success: false,
                error: 'Invalid date format. Use YYYY-MM-DD'
            });
        }
        
        // Validate date range
        if (new Date(startDate) > new Date(endDate)) {
            console.log('❌ Invalid date range: startDate after endDate');
            return res.status(400).json({
                success: false,
                error: 'Start date cannot be after end date'
            });
        }
        
        // Get current base amount from database
        const currentBaseAmount = await getCurrentBaseAmount();
        
        console.log(`📊 Getting incentives for ALL employees from ${startDate} to ${endDate}`);
        console.log(`💰 Using CURRENT base incentive amount: ${currentBaseAmount}`);
        
        const incentives = await incentiveService.getAllEmployeesIncentivesForDateRange(
            startDate,
            endDate,
            currentBaseAmount
        );
        
        // ========== ADDED: GET HIRE DATES AND ADD TO RESPONSE ==========
        // Get employee IDs from incentives
        const employeeIds = incentives
            .filter(emp => !emp.error)
            .map(emp => emp.employeeId);
        
        // Get hire dates for all employees
        const hireDateMap = await getEmployeeHireDates(employeeIds);
        
        // Add hireDate to each employee's incentive data
        incentives.forEach(emp => {
            if (!emp.error && hireDateMap[emp.employeeId]) {
                emp.hireDate = hireDateMap[emp.employeeId];
            }
        });
        // ========== END OF ADDED CODE ==========
        
        // Calculate summary statistics
        const successfulCalculations = incentives.filter(emp => !emp.error);
        const failedCalculations = incentives.filter(emp => emp.error);
        const eligibleEmployees = successfulCalculations.filter(emp => emp.eligible);
        
        const summary = {
            dateRange: { startDate, endDate },
            totalEmployees: incentives.length,
            successfulCalculations: successfulCalculations.length,
            failedCalculations: failedCalculations.length,
            eligibleEmployees: eligibleEmployees.length,
            ineligibleEmployees: successfulCalculations.length - eligibleEmployees.length,
            totalIncentiveAmount: eligibleEmployees.reduce((sum, emp) => sum + (emp.incentiveAmount || 0), 0),
            averageIncentive: eligibleEmployees.length > 0 ? 
                (eligibleEmployees.reduce((sum, emp) => sum + (emp.incentiveAmount || 0), 0) / eligibleEmployees.length).toFixed(2) : 0,
            baseIncentiveUsed: currentBaseAmount,
            baseAmountSource: 'database_current'
        };
        
        res.json({
            success: true,
            data: incentives,
            summary: summary,
            baseIncentiveUsed: currentBaseAmount,
            errors: failedCalculations.map(emp => ({
                employeeId: emp.employeeId,
                error: emp.error
            }))
        });
    } catch (error) {
        console.error('❌ Error getting incentives for all employees:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// ... keep your other existing endpoints (they remain the same)

module.exports = router;