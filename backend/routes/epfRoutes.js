const express = require('express');
const router = express.Router();
const epfController = require('../controllers/epfController');

// EPF Settings Routes
router.post('/set-daily-wage-all', epfController.setEPFDailyWageForAll);

// EPF Data Routes
router.get('/table-data/:month', epfController.getEPFTableData);
router.get('/calculate-all/:month', epfController.calculateEPFForAll);

// Test and Debug Routes
router.get('/test-salary/:employeeId/:month', epfController.testSalaryAPI);
router.get('/debug-employees', epfController.debugEmployeeIDs);
router.get('/check-employee-68', epfController.checkEmployee68);
router.get('/sync-missing-employees/:month', epfController.syncMissingEmployees);

module.exports = router;