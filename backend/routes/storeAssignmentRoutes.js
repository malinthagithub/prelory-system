const express = require('express');
const router = express.Router();
const storeAssignmentController = require('../controllers/storeAssignmentController');

// Single GET API to get employees who worked at specific store on specific date
router.get('/store/:storeId/work-date/:workDate', storeAssignmentController.getStoreEmployeesByDate);

module.exports = router;