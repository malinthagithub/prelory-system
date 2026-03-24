// routes/overtimeDashboard.js
const express = require('express');
const router = express.Router();
const db = require('../config/db');

// Get overtime payment summary by stores
router.get('/overtime-by-stores', async (req, res) => {
    try {
        const { month } = req.query; // Format: YYYY-MM (e.g., 2025-11)
        const targetMonth = month || new Date().toISOString().slice(0, 7); // Current month if not provided

        // First, get all active stores
        const storesQuery = `
            SELECT DISTINCT s.store_id, s.store_code, s.store_name 
            FROM stores s
            INNER JOIN employees e ON s.store_id = e.store_id
            WHERE e.status = 'active'
            ORDER BY s.store_code
        `;
        
        const [stores] = await db.execute(storesQuery);
        
        // Get employee list with store information
        const employeesQuery = `
            SELECT 
                e.employee_id,
                e.personal_id,
                e.first_name,
                e.last_name,
                e.gender,
                e.category,
                e.store_id,
                s.store_code,
                s.store_name
            FROM employees e
            INNER JOIN stores s ON e.store_id = s.store_id
            WHERE e.status = 'active'
        `;
        
        const [employees] = await db.execute(employeesQuery);
        
        // Fetch salary data for each employee for the target month
        const overtimeData = [];
        
        for (const store of stores) {
            const storeEmployees = employees.filter(emp => emp.store_id === store.store_id);
            let storeTotalOvertime = 0;
            let storeTotalAdditionalOT = 0;
            let storeTotalNetOvertime = 0;
            const employeeOvertime = [];

            for (const employee of storeEmployees) {
                try {
                    // Mock API call - replace with actual API call in your environment
                    const salaryData = await fetchEmployeeSalaryData(employee.employee_id, targetMonth);
                    
                    if (salaryData) {
                        const totalOvertime = (salaryData.totalOvertimePay || 0) + (salaryData.totalAdditionalOTPay || 0);
                        storeTotalOvertime += salaryData.totalOvertimePay || 0;
                        storeTotalAdditionalOT += salaryData.totalAdditionalOTPay || 0;
                        storeTotalNetOvertime += totalOvertime;

                        employeeOvertime.push({
                            employeeId: employee.employee_id,
                            personalId: employee.personal_id,
                            employeeName: `${employee.first_name} ${employee.last_name}`,
                            gender: employee.gender,
                            category: employee.category,
                            overtimePay: salaryData.totalOvertimePay || 0,
                            additionalOTPay: salaryData.totalAdditionalOTPay || 0,
                            totalOvertimePay: totalOvertime
                        });
                    }
                } catch (error) {
                    console.error(`Error fetching data for employee ${employee.employee_id}:`, error);
                }
            }

            // Sort employees by overtime pay (descending)
            employeeOvertime.sort((a, b) => b.totalOvertimePay - a.totalOvertimePay);

            overtimeData.push({
                store_id: store.store_id,
                store_code: store.store_code,
                store_name: store.store_name,
                total_overtime_pay: storeTotalOvertime,
                total_additional_ot_pay: storeTotalAdditionalOT,
                total_net_overtime: storeTotalNetOvertime,
                employee_count: storeEmployees.length,
                employees: employeeOvertime
            });
        }

        // Sort stores by total overtime pay (descending)
        overtimeData.sort((a, b) => b.total_net_overtime - a.total_net_overtime);

        res.json({
            success: true,
            data: overtimeData,
            month: targetMonth,
            summary: {
                total_stores: overtimeData.length,
                grand_total_overtime: overtimeData.reduce((sum, store) => sum + store.total_net_overtime, 0),
                average_overtime_per_store: overtimeData.length > 0 ? 
                    overtimeData.reduce((sum, store) => sum + store.total_net_overtime, 0) / overtimeData.length : 0
            }
        });

    } catch (error) {
        console.error('Error fetching overtime data:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching overtime payment data'
        });
    }
});

// Helper function to fetch employee salary data
async function fetchEmployeeSalaryData(employeeId, month) {
    try {
        // In a real implementation, you would call your existing salary API
        // For now, I'll show both options: direct database query or API call
        
        // Option 1: Direct database query (if salary data is in your database)
        const query = `
            SELECT 
                e.employee_id,
                e.first_name,
                e.last_name,
                e.gender,
                e.category,
                s.store_code,
                s.store_name,
                -- Add your salary calculation logic here based on your business rules
                -- This is a placeholder - replace with your actual salary calculation
                COALESCE(SUM(CASE WHEN ... THEN ... END), 0) as total_overtime_pay,
                COALESCE(SUM(CASE WHEN ... THEN ... END), 0) as total_additional_ot_pay
            FROM employees e
            INNER JOIN stores s ON e.store_id = s.store_id
            -- Add your joins with attendance, overtime tables etc.
            WHERE e.employee_id = ? 
                AND -- Add your date filtering for the specific month
            GROUP BY e.employee_id, e.first_name, e.last_name, e.gender, e.category, s.store_code, s.store_name
        `;
        
        // Option 2: Call your existing API endpoint
        const apiResponse = await fetch(`http://localhost:5000/api/salary/monthly/${employeeId}/${month}`);
        if (apiResponse.ok) {
            const data = await apiResponse.json();
            if (data.success) {
                return data.data;
            }
        }
        
        return null;
        
    } catch (error) {
        console.error(`Error in fetchEmployeeSalaryData for employee ${employeeId}:`, error);
        return null;
    }
}

// Get overtime payment by department/category
router.get('/overtime-by-category', async (req, res) => {
    try {
        const { month } = req.query;
        const targetMonth = month || new Date().toISOString().slice(0, 7);

        const query = `
            SELECT 
                e.category as department,
                COUNT(DISTINCT e.employee_id) as employee_count,
                COALESCE(SUM(s.totalOvertimePay), 0) as total_overtime_pay,
                COALESCE(SUM(s.totalAdditionalOTPay), 0) as total_additional_ot_pay,
                COALESCE(SUM(s.totalOvertimePay + s.totalAdditionalOTPay), 0) as total_net_overtime
            FROM employees e
            LEFT JOIN (
                -- This subquery should be replaced with your actual salary data source
                SELECT employee_id, totalOvertimePay, totalAdditionalOTPay 
                FROM salary_data 
                WHERE month = ?
            ) s ON e.employee_id = s.employee_id
            WHERE e.status = 'active'
            GROUP BY e.category
            ORDER BY total_net_overtime DESC
        `;
        
        const [results] = await db.execute(query, [targetMonth]);
        
        res.json({
            success: true,
            data: results,
            month: targetMonth
        });

    } catch (error) {
        console.error('Error fetching overtime by category:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching overtime by category data'
        });
    }
});

module.exports = router;