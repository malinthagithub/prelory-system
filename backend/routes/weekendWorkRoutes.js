// weekendWorkRoutes.js
const express = require('express');
const router = express.Router();
const pool = require('../config/db');

// Get all employee assignments for a date
router.get('/assignments/:date', async (req, res) => {
  try {
    const { date } = req.params;
    
    const [assignments] = await pool.execute(
      `SELECT wwa.*, e.employee_id, ep.full_name, e.store_id, e.category, e.gender,
              s.store_code, s.store_name
       FROM weekend_work_assignments wwa
       JOIN employees e ON wwa.employee_id = e.employee_id
       JOIN employee_personal ep ON e.personal_id = ep.personal_id
       LEFT JOIN stores s ON e.store_id = s.store_id
       WHERE wwa.date = ?
       ORDER BY ep.full_name`,
      [date]
    );
    
    res.json({
      success: true,
      data: assignments,
      count: assignments.length
    });
  } catch (error) {
    console.error('Error getting assignments:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Get assignments for date range
router.get('/assignments/range/:startDate/:endDate', async (req, res) => {
  try {
    const { startDate, endDate } = req.params;
    
    const [assignments] = await pool.execute(
      `SELECT wwa.*, e.employee_id, ep.full_name, e.store_id, e.category, e.gender,
              s.store_code, s.store_name
       FROM weekend_work_assignments wwa
       JOIN employees e ON wwa.employee_id = e.employee_id
       JOIN employee_personal ep ON e.personal_id = ep.personal_id
       LEFT JOIN stores s ON e.store_id = s.store_id
       WHERE wwa.date BETWEEN ? AND ?
       ORDER BY wwa.date, ep.full_name`,
      [startDate, endDate]
    );
    
    res.json({
      success: true,
      data: assignments,
      count: assignments.length
    });
  } catch (error) {
    console.error('Error getting assignments for range:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Bulk update assignments for a date
router.post('/assignments/bulk-update', async (req, res) => {
  const connection = await pool.getConnection();
  
  try {
    await connection.beginTransaction();
    
    const { date, assignments } = req.body;
    
    console.log('Bulk updating assignments for date:', date);
    console.log('Assignments:', assignments);
    
    // First, delete all existing assignments for this date
    await connection.execute(
      `DELETE FROM weekend_work_assignments WHERE date = ?`,
      [date]
    );
    
    // Then insert new assignments
    if (assignments && assignments.length > 0) {
      for (const assignment of assignments) {
        await connection.execute(
          `INSERT INTO weekend_work_assignments (employee_id, date, eligible_for_wage, created_at)
           VALUES (?, ?, ?, NOW())`,
          [assignment.employee_id, date, assignment.eligible_for_wage || true]
        );
      }
    }
    
    await connection.commit();
    
    res.json({
      success: true,
      message: `Successfully updated ${assignments.length} assignments for ${date}`,
      updatedCount: assignments.length
    });
  } catch (error) {
    await connection.rollback();
    console.error('Error bulk updating assignments:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  } finally {
    connection.release();
  }
});

// Get assignment summary for a month
router.get('/summary/:month', async (req, res) => {
  try {
    const { month } = req.params;
    
    const [summary] = await pool.execute(
      `SELECT 
         wwa.date,
         COUNT(*) as assigned_count,
         GROUP_CONCAT(ep.full_name ORDER BY ep.full_name) as assigned_employees
       FROM weekend_work_assignments wwa
       JOIN employees e ON wwa.employee_id = e.employee_id
       JOIN employee_personal ep ON e.personal_id = ep.personal_id
       WHERE DATE_FORMAT(wwa.date, '%Y-%m') = ?
       GROUP BY wwa.date
       ORDER BY wwa.date`,
      [month]
    );
    
    res.json({
      success: true,
      data: summary,
      count: summary.length
    });
  } catch (error) {
    console.error('Error getting assignment summary:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

module.exports = router;