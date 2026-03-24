// controllers/additionalOTController.js
const pool = require('../config/db');

/**
 * Get all additional OT records with employee details
 */
const getAllAdditionalOT = async (req, res) => {
  try {
    const { month, employee_id, status, page = 1, limit = 50 } = req.query;

    let query = `
      SELECT 
        eao.*,
        ep.full_name as employee_name,
        ep.nic_number,
        s.store_name,
        s.store_code,
        r.ot_rate,
        (eao.additional_ot_hours * r.ot_rate) as total_pay
      FROM employee_additional_ot eao
      LEFT JOIN employees e ON eao.employee_id = e.employee_id
      LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id
      LEFT JOIN stores s ON e.store_id = s.store_id
      LEFT JOIN rates r ON e.gender = r.gender AND e.category = r.category AND e.store_id = r.store_id
      WHERE 1=1
    `;

    const queryParams = [];

    // Filter by month (YYYY-MM format)
    if (month) {
      query += ' AND DATE_FORMAT(eao.ot_date, "%Y-%m") = ?';
      queryParams.push(month);
    }

    // Filter by employee
    if (employee_id) {
      query += ' AND eao.employee_id = ?';
      queryParams.push(employee_id);
    }

    // Filter by status
    if (status) {
      query += ' AND eao.status = ?';
      queryParams.push(status);
    }

    // Count total records
    const countQuery = `SELECT COUNT(*) as total FROM (${query}) as count_table`;
    const [countResult] = await pool.execute(countQuery, queryParams);
    const total = countResult[0].total;

    // Add pagination and sorting
    query += ' ORDER BY eao.ot_date DESC, eao.created_at DESC LIMIT ? OFFSET ?';
    const offset = (page - 1) * limit;
    queryParams.push(parseInt(limit), offset);

    const [records] = await pool.execute(query, queryParams);

    res.json({
      success: true,
      data: records,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('Error getting additional OT records:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching additional OT records',
      error: error.message
    });
  }
};

/**
 * Get additional OT for specific employee by month
 */
const getEmployeeAdditionalOT = async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { month } = req.query;

    let query = `
      SELECT 
        eao.*,
        ep.full_name as employee_name,
        ep.nic_number,
        s.store_name,
        r.ot_rate,
        (eao.additional_ot_hours * r.ot_rate) as total_pay
      FROM employee_additional_ot eao
      LEFT JOIN employees e ON eao.employee_id = e.employee_id
      LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id
      LEFT JOIN stores s ON e.store_id = s.store_id
      LEFT JOIN rates r ON e.gender = r.gender AND e.category = r.category AND e.store_id = r.store_id
      WHERE eao.employee_id = ?
    `;

    const queryParams = [employeeId];

    if (month) {
      query += ' AND DATE_FORMAT(eao.ot_date, "%Y-%m") = ?';
      queryParams.push(month);
    }

    query += ' ORDER BY eao.ot_date DESC';

    const [records] = await pool.execute(query, queryParams);

    // Calculate monthly summary
    const monthlySummary = {
      total_hours: 0,
      total_pay: 0,
      records_count: records.length
    };

    records.forEach(record => {
      monthlySummary.total_hours += parseFloat(record.additional_ot_hours);
      monthlySummary.total_pay += parseFloat(record.total_pay);
    });

    monthlySummary.total_hours = parseFloat(monthlySummary.total_hours.toFixed(2));
    monthlySummary.total_pay = parseFloat(monthlySummary.total_pay.toFixed(2));

    res.json({
      success: true,
      data: {
        records,
        monthly_summary: monthlySummary
      }
    });
  } catch (error) {
    console.error('Error getting employee additional OT:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching employee additional OT',
      error: error.message
    });
  }
};

/**
 * Get monthly summary for all employees
 */
const getMonthlySummary = async (req, res) => {
  try {
    const { month } = req.query;

    if (!month) {
      return res.status(400).json({
        success: false,
        message: 'Month parameter is required (YYYY-MM)'
      });
    }

    const query = `
      SELECT 
        eao.employee_id,
        ep.full_name as employee_name,
        ep.nic_number,
        s.store_name,
        SUM(eao.additional_ot_hours) as total_hours,
        r.ot_rate,
        SUM(eao.additional_ot_hours * r.ot_rate) as total_pay,
        COUNT(eao.id) as records_count
      FROM employee_additional_ot eao
      LEFT JOIN employees e ON eao.employee_id = e.employee_id
      LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id
      LEFT JOIN stores s ON e.store_id = s.store_id
      LEFT JOIN rates r ON e.gender = r.gender AND e.category = r.category AND e.store_id = r.store_id
      WHERE DATE_FORMAT(eao.ot_date, "%Y-%m") = ? 
        AND eao.status = 'approved'
      GROUP BY eao.employee_id, ep.full_name, ep.nic_number, s.store_name, r.ot_rate
      ORDER BY total_pay DESC
    `;

    const [summary] = await pool.execute(query, [month]);

    // Calculate grand totals
    const grandTotal = {
      total_employees: summary.length,
      total_hours: 0,
      total_pay: 0,
      total_records: 0
    };

    summary.forEach(employee => {
      grandTotal.total_hours += parseFloat(employee.total_hours);
      grandTotal.total_pay += parseFloat(employee.total_pay);
      grandTotal.total_records += parseInt(employee.records_count);
    });

    grandTotal.total_hours = parseFloat(grandTotal.total_hours.toFixed(2));
    grandTotal.total_pay = parseFloat(grandTotal.total_pay.toFixed(2));

    res.json({
      success: true,
      data: {
        month,
        employees: summary,
        grand_total: grandTotal
      }
    });
  } catch (error) {
    console.error('Error getting monthly summary:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching monthly summary',
      error: error.message
    });
  }
};

/**
 * Create new additional OT record
 */
const createAdditionalOT = async (req, res) => {
  const connection = await pool.getConnection();
  
  try {
    await connection.beginTransaction();

    const { 
      employee_id, 
      ot_date, 
      additional_ot_hours, 
      reason, 
      approved_by = 'Admin',
      status = 'approved'
    } = req.body;

    // Validation
    if (!employee_id || !ot_date || !additional_ot_hours) {
      return res.status(400).json({
        success: false,
        message: 'Employee ID, OT date, and OT hours are required'
      });
    }

    // Check if employee exists and get OT rate
    const [employeeRows] = await connection.execute(
      `SELECT e.employee_id, ep.full_name, r.ot_rate 
       FROM employees e
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id
       LEFT JOIN rates r ON e.gender = r.gender AND e.category = r.category AND e.store_id = r.store_id
       WHERE e.employee_id = ?`,
      [employee_id]
    );

    if (employeeRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: 'Employee not found'
      });
    }

    const employee = employeeRows[0];
    const otRate = parseFloat(employee.ot_rate) || 0;

    // Insert additional OT record
    const [result] = await connection.execute(
      `INSERT INTO employee_additional_ot 
       (employee_id, ot_date, additional_ot_hours, reason, approved_by, status) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [employee_id, ot_date, additional_ot_hours, reason, approved_by, status]
    );

    await connection.commit();

    const newRecord = {
      id: result.insertId,
      employee_id,
      employee_name: employee.full_name,
      ot_date,
      additional_ot_hours: parseFloat(additional_ot_hours),
      reason,
      approved_by,
      status,
      ot_rate: otRate,
      total_pay: parseFloat(additional_ot_hours) * otRate,
      created_at: new Date(),
      updated_at: new Date()
    };

    res.status(201).json({
      success: true,
      message: 'Additional OT record created successfully',
      data: newRecord
    });
  } catch (error) {
    await connection.rollback();
    console.error('Error creating additional OT:', error);
    res.status(500).json({
      success: false,
      message: 'Error creating additional OT record',
      error: error.message
    });
  } finally {
    connection.release();
  }
};

/**
 * Update additional OT record
 */
const updateAdditionalOT = async (req, res) => {
  const connection = await pool.getConnection();
  
  try {
    await connection.beginTransaction();

    const { id } = req.params;
    const { 
      ot_date, 
      additional_ot_hours, 
      reason, 
      approved_by, 
      status 
    } = req.body;

    // Check if record exists
    const [currentRecords] = await connection.execute(
      `SELECT eao.*, r.ot_rate 
       FROM employee_additional_ot eao
       LEFT JOIN employees e ON eao.employee_id = e.employee_id
       LEFT JOIN rates r ON e.gender = r.gender AND e.category = r.category AND e.store_id = r.store_id
       WHERE eao.id = ?`,
      [id]
    );

    if (currentRecords.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: 'Additional OT record not found'
      });
    }

    const currentRecord = currentRecords[0];
    const otRate = parseFloat(currentRecord.ot_rate) || 0;

    // Build update query
    const updateFields = [];
    const updateParams = [];

    if (ot_date !== undefined) {
      updateFields.push('ot_date = ?');
      updateParams.push(ot_date);
    }

    if (additional_ot_hours !== undefined) {
      updateFields.push('additional_ot_hours = ?');
      updateParams.push(additional_ot_hours);
    }

    if (reason !== undefined) {
      updateFields.push('reason = ?');
      updateParams.push(reason);
    }

    if (approved_by !== undefined) {
      updateFields.push('approved_by = ?');
      updateParams.push(approved_by);
    }

    if (status !== undefined) {
      updateFields.push('status = ?');
      updateParams.push(status);
    }

    if (updateFields.length === 0) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: 'No fields to update'
      });
    }

    updateFields.push('updated_at = NOW()');
    updateParams.push(id);

    const updateQuery = `
      UPDATE employee_additional_ot 
      SET ${updateFields.join(', ')} 
      WHERE id = ?
    `;

    await connection.execute(updateQuery, updateParams);

    // Get updated record
    const [updatedRecords] = await connection.execute(
      `SELECT 
        eao.*,
        ep.full_name as employee_name,
        ep.nic_number,
        s.store_name,
        r.ot_rate,
        (eao.additional_ot_hours * r.ot_rate) as total_pay
       FROM employee_additional_ot eao
       LEFT JOIN employees e ON eao.employee_id = e.employee_id
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id
       LEFT JOIN stores s ON e.store_id = s.store_id
       LEFT JOIN rates r ON e.gender = r.gender AND e.category = r.category AND e.store_id = r.store_id
       WHERE eao.id = ?`,
      [id]
    );

    await connection.commit();

    res.json({
      success: true,
      message: 'Additional OT record updated successfully',
      data: updatedRecords[0]
    });
  } catch (error) {
    await connection.rollback();
    console.error('Error updating additional OT:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating additional OT record',
      error: error.message
    });
  } finally {
    connection.release();
  }
};

/**
 * Delete additional OT record
 */
const deleteAdditionalOT = async (req, res) => {
  const connection = await pool.getConnection();
  
  try {
    await connection.beginTransaction();

    const { id } = req.params;

    // Check if record exists
    const [records] = await connection.execute(
      'SELECT * FROM employee_additional_ot WHERE id = ?',
      [id]
    );

    if (records.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: 'Additional OT record not found'
      });
    }

    // Delete record
    await connection.execute(
      'DELETE FROM employee_additional_ot WHERE id = ?',
      [id]
    );

    await connection.commit();

    res.json({
      success: true,
      message: 'Additional OT record deleted successfully'
    });
  } catch (error) {
    await connection.rollback();
    console.error('Error deleting additional OT:', error);
    res.status(500).json({
      success: false,
      message: 'Error deleting additional OT record',
      error: error.message
    });
  } finally {
    connection.release();
  }
};

/**
 * Bulk update additional OT records (approve/reject multiple)
 */
const bulkUpdateAdditionalOT = async (req, res) => {
  const connection = await pool.getConnection();
  
  try {
    await connection.beginTransaction();

    const { record_ids, status, approved_by } = req.body;

    if (!record_ids || !status || !approved_by) {
      return res.status(400).json({
        success: false,
        message: 'Record IDs, status, and approved_by are required'
      });
    }

    // Convert record_ids to array if it's a string
    const recordIdsArray = Array.isArray(record_ids) ? record_ids : [record_ids];

    if (recordIdsArray.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No record IDs provided'
      });
    }

    // Create placeholders for SQL query
    const placeholders = recordIdsArray.map(() => '?').join(',');

    const updateQuery = `
      UPDATE employee_additional_ot 
      SET status = ?, approved_by = ?, updated_at = NOW() 
      WHERE id IN (${placeholders})
    `;

    const updateParams = [status, approved_by, ...recordIdsArray];

    const [result] = await connection.execute(updateQuery, updateParams);

    await connection.commit();

    res.json({
      success: true,
      message: `Successfully updated ${result.affectedRows} records`,
      data: {
        updated_count: result.affectedRows
      }
    });
  } catch (error) {
    await connection.rollback();
    console.error('Error in bulk update additional OT:', error);
    res.status(500).json({
      success: false,
      message: 'Error updating additional OT records',
      error: error.message
    });
  } finally {
    connection.release();
  }
};

module.exports = {
  getAllAdditionalOT,
  getEmployeeAdditionalOT,
  getMonthlySummary,
  createAdditionalOT,
  updateAdditionalOT,
  deleteAdditionalOT,
  bulkUpdateAdditionalOT
};