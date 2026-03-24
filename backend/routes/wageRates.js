const express = require('express');
const router = express.Router();
const db = require('../config/db');

// Import the wage history functions
const { updateEmployeeWageHistory, bulkUpdateWageHistory } = require('../services/salaryCalculationService');

// Get rates (optionally by store_id and year)
router.get('/', async (req, res) => {
  const { store_id, year } = req.query;
  let query = 'SELECT * FROM rates WHERE 1=1';
  let params = [];
  
  if (store_id) {
    query += ' AND store_id = ?';
    params.push(store_id);
  }
  
  if (year) {
    query += ' AND year = ?';
    params.push(year);
  }
  
  try {
    const [rows] = await db.query(query, params);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create a new rate
router.post('/', async (req, res) => {
  const { store_id, gender, category, work_type, daily_wage, ot_rate, year } = req.body;
  
  // Validate work_type
  if (work_type && !['JB', 'cantrct'].includes(work_type)) {
    return res.status(400).json({ error: 'work_type must be either "JB" or "cantrct"' });
  }
  
  // Default year to current year if not provided
  const rateYear = year || new Date().getFullYear();
  
  try {
    // Check if the combination already exists for this year
    const [existing] = await db.query(
      'SELECT * FROM rates WHERE store_id = ? AND gender = ? AND category = ? AND work_type = ? AND year = ?',
      [store_id, gender, category, work_type || 'JB', rateYear]
    );
    
    if (existing.length > 0) {
      return res.status(400).json({ error: `Rate for this combination already exists for year ${rateYear}` });
    }
    
    const [result] = await db.query(
      'INSERT INTO rates (store_id, gender, category, work_type, daily_wage, ot_rate, year) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [store_id, gender, category, work_type || 'JB', daily_wage, ot_rate, rateYear]
    );
    
    const newRateId = result.insertId;
    
    // ✅ AUTOMATICALLY UPDATE WAGE HISTORY FOR AFFECTED EMPLOYEES
    try {
      const bulkUpdateResult = await bulkUpdateWageHistory(
        store_id, 
        gender, 
        category, 
        newRateId,
        new Date().toISOString().split('T')[0], // Effective from today
        rateYear  // Pass year to bulk update
      );
      
      console.log(`✅ Auto-created wage history for ${bulkUpdateResult.updated} employees for year ${rateYear}`);
    } catch (historyError) {
      console.error('⚠️ Could not auto-create wage history:', historyError.message);
      // Don't fail the request if history update fails
    }
    
    res.status(201).json({
      rate_id: newRateId,
      store_id,
      gender,
      category,
      work_type: work_type || 'JB',
      daily_wage,
      ot_rate,
      year: rateYear
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update a rate
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { store_id, gender, category, work_type, daily_wage, ot_rate, year } = req.body;
  
  console.log('🔄 Updating rate ID:', id, 'New daily wage:', daily_wage, 'Year:', year);
  
  try {
    // Get the OLD rate values before updating
    const [oldRate] = await db.query(
      'SELECT * FROM rates WHERE rate_id = ?',
      [id]
    );
    
    if (oldRate.length === 0) {
      return res.status(404).json({ error: 'Rate not found' });
    }
    
    const oldData = oldRate[0];
    const rateYear = year || oldData.year;
    
    // Update the rate
    await db.query(
      'UPDATE rates SET store_id = ?, gender = ?, category = ?, work_type = ?, daily_wage = ?, ot_rate = ?, year = ? WHERE rate_id = ?',
      [store_id, gender, category, work_type || 'JB', daily_wage, ot_rate, rateYear, id]
    );
    
    // ✅ AUTO-TRACK RATE CHANGE IN HISTORY
    if (parseFloat(oldData.daily_wage) !== parseFloat(daily_wage) || 
        parseFloat(oldData.ot_rate) !== parseFloat(ot_rate)) {
      
      // Use 1st of next month as effective date
      const now = new Date();
      const effectiveDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
      
      // Insert into rate change history with year
      await db.query(
        `INSERT INTO rate_change_history 
         (rate_id, store_id, gender, category, daily_wage, ot_rate, work_type, effective_date, year)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, store_id, gender, category, daily_wage, ot_rate, work_type || 'JB', effectiveDate, rateYear]
      );
      
      console.log(`✅ Auto-tracked rate change in history for year ${rateYear}:`);
      console.log(`   - Old: ${oldData.daily_wage} -> New: ${daily_wage}`);
      console.log(`   - Effective: ${effectiveDate}`);
    }
    
    res.json({ 
      message: 'Rate updated successfully',
      historyTracked: true,
      year: rateYear
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete a rate
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try { 
    await db.query('DELETE FROM rates WHERE rate_id = ?', [id]);
    res.json({ message: 'Rate deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get unique categories
router.get('/categories', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT DISTINCT category FROM rates ORDER BY category');
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get unique work types (only JB and cantrct)
router.get('/work-types', async (req, res) => {
  try {
    // Return only the allowed work types
    res.json([{work_type: 'JB'}, {work_type: 'cantrct'}]);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// =============================================================================
// WAGE HISTORY MANAGEMENT ROUTES
// =============================================================================

// Get wage history for all employees with a specific rate
router.get('/:rateId/wage-history', async (req, res) => {
  try {
    const { rateId } = req.params;
    
    const [history] = await db.query(
      `SELECT ewh.*, e.employee_id, ep.full_name, s.store_name
       FROM employee_wage_history ewh
       JOIN employees e ON ewh.employee_id = e.employee_id
       JOIN employee_personal ep ON e.personal_id = ep.personal_id
       JOIN stores s ON e.store_id = s.store_id
       WHERE ewh.rate_id = ?
       ORDER BY ewh.effective_date DESC, ep.full_name`,
      [rateId]
    );
    
    res.json({
      success: true,
      data: history
    });
  } catch (error) {
    console.error('Error getting wage history for rate:', error);
    res.status(500).json({
      error: 'Failed to get wage history',
      message: error.message
    });
  }
});

// Get wage history for a specific rate with year filter
router.get('/:rateId/wage-history/by-year', async (req, res) => {
  try {
    const { rateId } = req.params;
    const { year } = req.query;
    
    let query = `
      SELECT ewh.*, e.employee_id, ep.full_name, s.store_name
      FROM employee_wage_history ewh
      JOIN employees e ON ewh.employee_id = e.employee_id
      JOIN employee_personal ep ON e.personal_id = ep.personal_id
      JOIN stores s ON e.store_id = s.store_id
      WHERE ewh.rate_id = ?
    `;
    const params = [rateId];
    
    if (year) {
      query += ` AND YEAR(ewh.effective_date) = ?`;
      params.push(year);
    }
    
    query += ` ORDER BY ewh.effective_date DESC, ep.full_name`;
    
    const [history] = await db.query(query, params);
    
    res.json({
      success: true,
      data: history
    });
  } catch (error) {
    console.error('Error getting wage history for rate by year:', error);
    res.status(500).json({
      error: 'Failed to get wage history',
      message: error.message
    });
  }
});

// Manual wage history update for specific employees
router.post('/:rateId/update-wage-history', async (req, res) => {
  try {
    const { rateId } = req.params;
    const { employeeIds, effectiveDate, year } = req.body;
    
    if (!employeeIds || !Array.isArray(employeeIds) || employeeIds.length === 0) {
      return res.status(400).json({
        error: 'Employee IDs array is required'
      });
    }
    
    const results = [];
    // Default to 1st of current month
    const now = new Date();
    const defaultEffectiveDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const effectiveDateToUse = effectiveDate || defaultEffectiveDate;
    const rateYear = year || now.getFullYear();
    
    console.log(`📅 Using effective date: ${effectiveDateToUse} for year: ${rateYear}`);
    
    for (const employeeId of employeeIds) {
      try {
        const result = await updateEmployeeWageHistory(
          parseInt(employeeId),
          parseInt(rateId),
          effectiveDateToUse,
          rateYear  // Pass year to update function
        );
        results.push({
          employeeId,
          status: 'success',
          data: result
        });
      } catch (error) {
        results.push({
          employeeId,
          status: 'error',
          error: error.message
        });
      }
    }
    
    res.json({
      success: true,
      message: `Wage history updated for ${results.filter(r => r.status === 'success').length} employees for year ${rateYear}`,
      data: results,
      year: rateYear
    });
  } catch (error) {
    console.error('Error in manual wage history update:', error);
    res.status(500).json({
      error: 'Failed to update wage history',
      message: error.message
    });
  }
});

// Get available years for rates
router.get('/years/available', async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT DISTINCT year FROM rates ORDER BY year DESC'
    );
    
    const years = rows.map(row => row.year);
    
    // Always include current year even if no rates exist
    const currentYear = new Date().getFullYear();
    if (!years.includes(currentYear)) {
      years.push(currentYear);
    }
    
    // Sort years descending
    years.sort((a, b) => b - a);
    
    res.json({
      success: true,
      years: years
    });
  } catch (error) {
    console.error('Error getting available years:', error);
    res.status(500).json({
      error: 'Failed to get available years',
      message: error.message
    });
  }
});

// Copy rates from one year to another
router.post('/copy-year', async (req, res) => {
  const { fromYear, toYear, store_id } = req.body;
  
  if (!fromYear || !toYear) {
    return res.status(400).json({ error: 'fromYear and toYear are required' });
  }
  
  const connection = await db.getConnection();
  
  try {
    await connection.beginTransaction();
    
    // Get rates from source year
    let query = 'SELECT * FROM rates WHERE year = ?';
    const params = [fromYear];
    
    if (store_id) {
      query += ' AND store_id = ?';
      params.push(store_id);
    }
    
    const [sourceRates] = await connection.query(query, params);
    
    if (sourceRates.length === 0) {
      await connection.rollback();
      return res.status(404).json({ error: `No rates found for year ${fromYear}` });
    }
    
    let copiedCount = 0;
    let skippedCount = 0;
    
    // Copy each rate to target year
    for (const rate of sourceRates) {
      // Check if rate already exists in target year
      const [existing] = await connection.query(
        'SELECT * FROM rates WHERE store_id = ? AND gender = ? AND category = ? AND work_type = ? AND year = ?',
        [rate.store_id, rate.gender, rate.category, rate.work_type, toYear]
      );
      
      if (existing.length === 0) {
        await connection.query(
          'INSERT INTO rates (store_id, gender, category, work_type, daily_wage, ot_rate, year) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [rate.store_id, rate.gender, rate.category, rate.work_type, rate.daily_wage, rate.ot_rate, toYear]
        );
        copiedCount++;
      } else {
        skippedCount++;
      }
    }
    
    await connection.commit();
    
    res.json({
      success: true,
      message: `Copied ${copiedCount} rates from ${fromYear} to ${toYear}, ${skippedCount} rates already existed`,
      copied: copiedCount,
      skipped: skippedCount,
      fromYear,
      toYear
    });
    
  } catch (error) {
    await connection.rollback();
    console.error('Error copying rates:', error);
    res.status(500).json({ error: error.message });
  } finally {
    connection.release();
  }
});

module.exports = router;