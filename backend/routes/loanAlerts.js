const express = require('express');
const router = express.Router();
const loanAlertController = require('../controllers/loanAlertController');

// Get employees with low attendance and pending loan installments
router.get('/low-attendance-loan-alerts', loanAlertController.getLowAttendanceLoanAlerts);

// Get monthly loan installment alerts
router.get('/monthly-loan-alerts', loanAlertController.getMonthlyLoanAlerts);

module.exports = router;