const pool = require('../config/db');

const employeeStoreAssignmentController = {
  // Add new store assignment
  addAssignment: async (req, res) => {
    try {
      const { employee_id, store_id, assignment_date, reason, assigned_by } = req.body;

      // Validate required fields
      if (!employee_id || !store_id || !assignment_date) {
        return res.status(400).json({
          success: false,
          message: 'Employee ID, Store ID, and Assignment Date are required'
        });
      }

      // Check if store exists
      const [storeExists] = await pool.execute(
        'SELECT store_id FROM stores WHERE store_id = ?', 
        [store_id]
      );
      
      if (storeExists.length === 0) {
        // Get available stores to show in error message
        const [availableStores] = await pool.execute('SELECT store_id, store_name FROM stores');
        return res.status(400).json({
          success: false,
          message: `Store ID ${store_id} does not exist`,
          available_stores: availableStores
        });
      }

      // Check if employee exists
      const [employeeExists] = await pool.execute(
        'SELECT employee_id FROM employees WHERE employee_id = ?', 
        [employee_id]
      );
      
      if (employeeExists.length === 0) {
        return res.status(400).json({
          success: false,
          message: `Employee ID ${employee_id} does not exist`
        });
      }

      // Check if assigned_by exists (if provided)
      if (assigned_by) {
        const [assignedByExists] = await pool.execute(
          'SELECT employee_id FROM employees WHERE employee_id = ?', 
          [assigned_by]
        );
        
        if (assignedByExists.length === 0) {
          return res.status(400).json({
            success: false,
            message: `Assigned By ID ${assigned_by} does not exist`
          });
        }
      }

      const query = `
        INSERT INTO employee_store_assignments 
        (employee_id, store_id, assignment_date, reason, assigned_by) 
        VALUES (?, ?, ?, ?, ?)
      `;
      
      const [result] = await pool.execute(query, [
        employee_id, 
        store_id, 
        assignment_date, 
        reason, 
        assigned_by
      ]);

      res.status(201).json({
        success: true,
        message: 'Store assignment added successfully',
        data: {
          assignment_id: result.insertId
        }
      });
    } catch (error) {
      console.error('Error adding store assignment:', error);
      
      // Handle foreign key constraint errors specifically
      if (error.code === 'ER_NO_REFERENCED_ROW_2') {
        return res.status(400).json({
          success: false,
          message: 'Invalid reference: The store or employee does not exist in the database',
          error: 'Please check that the Store ID and Employee ID exist'
        });
      }
      
      res.status(500).json({
        success: false,
        message: 'Internal server error',
        error: error.message
      });
    }
  },

  // Get available stores and employees for reference
  getAvailableData: async (req, res) => {
    try {
      // Get all stores
      const [stores] = await pool.execute('SELECT store_id, store_name, store_code FROM stores ORDER BY store_name');
      
      // Get all employees
      const [employees] = await pool.execute('SELECT employee_id, first_name, last_name FROM employees ORDER BY first_name');
      
      res.json({
        success: true,
        data: {
          stores: stores,
          employees: employees
        }
      });
    } catch (error) {
      console.error('Error fetching available data:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching available data',
        error: error.message
      });
    }
  },

  // Get all assignments for an employee
  getAssignmentsByEmployee: async (req, res) => {
    try {
      const { employeeId } = req.params;

      const query = `
        SELECT esa.*, s.store_name, s.store_code,
               CONCAT(e.first_name, ' ', e.last_name) as assigned_by_name
        FROM employee_store_assignments esa
        JOIN stores s ON esa.store_id = s.store_id
        LEFT JOIN employees e ON esa.assigned_by = e.employee_id
        WHERE esa.employee_id = ?
        ORDER BY esa.assignment_date DESC
      `;
      
      const [rows] = await pool.execute(query, [employeeId]);
      
      res.json({
        success: true,
        data: rows
      });
    } catch (error) {
      console.error('Error fetching employee assignments:', error);
      res.status(500).json({
        success: false,
        message: 'Internal server error',
        error: error.message
      });
    }
  },

  // Get current store assignment (most recent)
  getCurrentAssignment: async (req, res) => {
    try {
      const { employeeId } = req.params;

      const query = `
        SELECT esa.*, s.store_name, s.store_code
        FROM employee_store_assignments esa
        JOIN stores s ON esa.store_id = s.store_id
        WHERE esa.employee_id = ?
        ORDER BY esa.assignment_date DESC, esa.created_at DESC
        LIMIT 1
      `;
      
      const [rows] = await pool.execute(query, [employeeId]);
      
      if (rows.length === 0) {
        return res.status(404).json({
          success: false,
          message: 'No store assignment found for this employee'
        });
      }

      res.json({
        success: true,
        data: rows[0]
      });
    } catch (error) {
      console.error('Error fetching current assignment:', error);
      res.status(500).json({
        success: false,
        message: 'Internal server error',
        error: error.message
      });
    }
  },

  // Get all assignments with employee details
  getAllAssignments: async (req, res) => {
  try {
    const query = `
      SELECT 
        esa.assignment_id,
        esa.assignment_date,
        esa.reason,
        esa.created_at,
        e.employee_id,
        CONCAT(e.first_name, ' ', e.last_name) as employee_name,
        ep.name_with_initials,
        ep.nic_number,
        e.biostar_id,
        s.store_id,
        s.store_name,
        s.store_code,
        CONCAT(a.first_name, ' ', a.last_name) as assigned_by_name
      FROM employee_store_assignments esa
      JOIN employees e ON esa.employee_id = e.employee_id
      LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id
      JOIN stores s ON esa.store_id = s.store_id
      LEFT JOIN employees a ON esa.assigned_by = a.employee_id
      ORDER BY esa.assignment_date DESC, esa.created_at DESC
    `;
    
    const [rows] = await pool.execute(query);
    
    res.json({
      success: true,
      data: rows
    });
  } catch (error) {
    console.error('Error fetching all assignments:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
},
  // Update store assignment
  updateAssignment: async (req, res) => {
    try {
      const { assignmentId } = req.params;
      const { store_id, assignment_date, reason, assigned_by } = req.body;

      // Validate required fields
      if (!store_id || !assignment_date) {
        return res.status(400).json({
          success: false,
          message: 'Store ID and Assignment Date are required'
        });
      }

      // Check if store exists
      const [storeExists] = await pool.execute(
        'SELECT store_id FROM stores WHERE store_id = ?', 
        [store_id]
      );
      
      if (storeExists.length === 0) {
        const [availableStores] = await pool.execute('SELECT store_id, store_name FROM stores');
        return res.status(400).json({
          success: false,
          message: `Store ID ${store_id} does not exist`,
          available_stores: availableStores
        });
      }

      const query = `
        UPDATE employee_store_assignments 
        SET store_id = ?, assignment_date = ?, reason = ?, assigned_by = ?
        WHERE assignment_id = ?
      `;
      
      const [result] = await pool.execute(query, [
        store_id, 
        assignment_date, 
        reason, 
        assigned_by, 
        assignmentId
      ]);

      if (result.affectedRows === 0) {
        return res.status(404).json({
          success: false,
          message: 'Assignment not found'
        });
      }

      res.json({
        success: true,
        message: 'Store assignment updated successfully'
      });
    } catch (error) {
      console.error('Error updating store assignment:', error);
      res.status(500).json({
        success: false,
        message: 'Internal server error',
        error: error.message
      });
    }
  },

  // Delete store assignment
  deleteAssignment: async (req, res) => {
    try {
      const { assignmentId } = req.params;

      const query = `DELETE FROM employee_store_assignments WHERE assignment_id = ?`;
      
      const [result] = await pool.execute(query, [assignmentId]);

      if (result.affectedRows === 0) {
        return res.status(404).json({
          success: false,
          message: 'Assignment not found'
        });
      }

      res.json({
        success: true,
        message: 'Store assignment deleted successfully'
      });
    } catch (error) {
      console.error('Error deleting store assignment:', error);
      res.status(500).json({
        success: false,
        message: 'Internal server error',
        error: error.message
      });
    }
  }
};

module.exports = employeeStoreAssignmentController;