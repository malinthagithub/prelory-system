// routes/additionalOTRoutes.js
const express = require('express');
const router = express.Router();
const additionalOTController = require('../controllers/additionalOTController');

// POST /additional-ot - Create new additional OT record
router.post('/', additionalOTController.createAdditionalOT);

// GET /additional-ot - Get all records
router.get('/', additionalOTController.getAllAdditionalOT);

// Other routes...
router.get('/monthly-summary', additionalOTController.getMonthlySummary);
router.get('/employee/:employeeId', additionalOTController.getEmployeeAdditionalOT);
router.put('/:id', additionalOTController.updateAdditionalOT);
router.delete('/:id', additionalOTController.deleteAdditionalOT);
router.post('/bulk-update', additionalOTController.bulkUpdateAdditionalOT);

module.exports = router;