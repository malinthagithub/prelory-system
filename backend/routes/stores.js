const express = require('express');
const router = express.Router();
const db = require('../config/db');
// Get all stores
router.get('/', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM stores ORDER BY store_id');
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
// Create a new store
router.post('/', async (req, res) => {
  const { store_code, store_name } = req.body;
  try {
    const [result] = await db.query(
      'INSERT INTO stores (store_code, store_name) VALUES (?, ?)',
      [store_code, store_name]
    );
    res.status(201).json({ store_id: result.insertId, store_code, store_name });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
// Update a store
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { store_code, store_name } = req.body;
  try {
    await db.query(
      'UPDATE stores SET store_code = ?, store_name = ? WHERE store_id = ?',
      [store_code, store_name, id]
    );
    res.json({ message: 'Store updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
// Delete a store
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await db.query('DELETE FROM stores WHERE store_id = ?', [id]);
    res.json({ message: 'Store deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
// GET /api/stores - Get all stores
router.get('/', async (req, res) => {
  try {
    const query = `
      SELECT store_id, store_code, store_name, location, status 
      FROM stores 
      WHERE status = 'active' 
      ORDER BY store_name
    `;
    
    const [stores] = await db.execute(query);
    
    res.json({
      success: true,
      data: stores
    });
  } catch (error) {
    console.error('Error fetching stores:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch stores'
    });
  }
});
router.get('/store/:storeId', async (req, res) => {
  try {
    const { storeId } = req.params;

    const query = `
      SELECT 
        e.employee_id,
        ep.full_name AS employee_name,
        ep.nic_number,
        e.employee_id AS employee_code,
        e.category AS designation,
        ep.phone AS contact_number,
        ep.email
      FROM employees e
      JOIN employee_personal ep ON e.personal_id = ep.personal_id
      WHERE e.store_id = ? AND e.status = 'Active'
      ORDER BY ep.full_name
    `;

    const [employees] = await db.execute(query, [storeId]);

    res.json({
      success: true,
      data: employees
    });
  } catch (error) {
    console.error('Error fetching employees by store:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch employees'
    });
  }
});


module.exports = router;
