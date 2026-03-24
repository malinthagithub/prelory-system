const express = require('express');
const router = express.Router();
const inactiveLoanController = require('../controllers/inactiveLoanController');

router.get('/inactive-employees', inactiveLoanController.getInactiveEmployeesWithLoans);
router.post('/assign-guarantor', inactiveLoanController.assignToGuarantor);

// Get active guarantor deductions
router.get('/guarantor-deductions', inactiveLoanController.getGuarantorDeductions);

// Update monthly deduction amount
router.put('/update-deduction-amount', inactiveLoanController.updateMonthlyDeduction);

router.post('/add-monthly-payment', inactiveLoanController.addMonthlyPayment);
router.get('/deduction-history/:deduction_id', inactiveLoanController.getDeductionHistory);
// Update deduction status
router.put('/deduction-status/:deduction_history_id', inactiveLoanController.updateDeductionStatus);
router.put('/deduction-status/bulk', inactiveLoanController.bulkUpdateDeductionStatus);
router.put('/deduction-status/:deduction_history_id', inactiveLoanController.updateDeductionStatus);
module.exports = router;