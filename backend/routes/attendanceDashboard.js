// routes/attendanceDashboard.js
const express = require('express');
const router = express.Router();
const db = require('../config/db');

// Get attendance summary by store with gender breakdown and store names
router.get('/store-summary', async (req, res) => {
    try {
        const today = new Date().toISOString().split('T')[0]; // Get today's date in YYYY-MM-DD format
        
        const query = `
            SELECT 
                s.store_id,
                s.store_code,
                s.store_name,
                e.gender,
                COUNT(DISTINCT e.employee_id) as total_employees,
                COUNT(DISTINCT CASE 
                    WHEN DATE(a.punch_time) = ? THEN a.employee_id 
                END) as present_today
            FROM employees e
            INNER JOIN stores s ON e.store_id = s.store_id
            LEFT JOIN employee_attendance a ON e.employee_id = a.employee_id 
                AND DATE(a.punch_time) = ?
                AND a.punch_type = 'IN'  -- Assuming 'IN' punch type indicates attendance
            WHERE e.status = 'active'  -- Only active employees
            GROUP BY s.store_id, s.store_code, s.store_name, e.gender
            ORDER BY s.store_code, e.gender
        `;
        
        const [results] = await db.execute(query, [today, today]);
        
        // Transform data to match your desired format
        const storeData = {};
        results.forEach(row => {
            if (!storeData[row.store_id]) {
                storeData[row.store_id] = {
                    store_id: row.store_id,
                    store_code: row.store_code,
                    store_name: row.store_name,
                    male: { total: 0, present: 0 },
                    female: { total: 0, present: 0 }
                };
            }
            
            if (row.gender === 'Male' || row.gender === 'male') {
                storeData[row.store_id].male.total = row.total_employees;
                storeData[row.store_id].male.present = row.present_today;
            } else if (row.gender === 'Female' || row.gender === 'female') {
                storeData[row.store_id].female.total = row.total_employees;
                storeData[row.store_id].female.present = row.present_today;
            }
        });
        
        res.json({
            success: true,
            data: Object.values(storeData),
            date: today
        });
        
    } catch (error) {
        console.error('Error fetching attendance summary:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching attendance data'
        });
    }
});

// Get detailed attendance for a specific store with store name
router.get('/store-details/:storeId', async (req, res) => {
    try {
        const { storeId } = req.params;
        const today = new Date().toISOString().split('T')[0];
        
        // First get store info
        const storeQuery = `SELECT store_id, store_code, store_name FROM stores WHERE store_id = ?`;
        const [storeResults] = await db.execute(storeQuery, [storeId]);
        
        if (storeResults.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Store not found'
            });
        }
        
        const storeInfo = storeResults[0];
        
        // Get employee details
        const employeeQuery = `
            SELECT 
                e.employee_id,
                e.first_name,
                e.last_name,
                e.gender,
                e.category,
                MAX(CASE WHEN DATE(a.punch_time) = ? THEN a.punch_time END) as last_punch,
                COUNT(DISTINCT CASE WHEN DATE(a.punch_time) = ? THEN a.id END) as punch_count
            FROM employees e
            LEFT JOIN employee_attendance a ON e.employee_id = a.employee_id 
                AND DATE(a.punch_time) = ?
            WHERE e.store_id = ? AND e.status = 'active'
            GROUP BY e.employee_id, e.first_name, e.last_name, e.gender, e.category
            ORDER BY e.gender, e.first_name
        `;
        
        const [employeeResults] = await db.execute(employeeQuery, [today, today, today, storeId]);
        
        res.json({
            success: true,
            store_info: storeInfo,
            data: employeeResults,
            date: today
        });
        
    } catch (error) {
        console.error('Error fetching store details:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching store details'
        });
    }
});

// Get all stores for dropdown/filter (optional)
router.get('/stores', async (req, res) => {
    try {
        const query = `SELECT store_id, store_code, store_name FROM stores ORDER BY store_code`;
        const [results] = await db.execute(query);
        
        res.json({
            success: true,
            data: results
        });
        
    } catch (error) {
        console.error('Error fetching stores:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching stores'
        });
    }
});

module.exports = router;