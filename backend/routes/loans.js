const express = require('express');
const router = express.Router();

// TEST ROUTE - Simple function to verify route is working
router.put('/:loan_id/close-inactive', (req, res) => {
  console.log('✅ PUT /close-inactive route called!');
  console.log('Loan ID:', req.params.loan_id);
  console.log('Body:', req.body);
  
  res.json({
    success: true,
    message: 'Close inactive loan route is working!',
    loan_id: req.params.loan_id,
    data_received: req.body
  });
});

// TEST ROUTE - Simple function to verify route is working
router.post('/:loan_id/guarantors', (req, res) => {
  console.log('✅ POST /guarantors route called!');
  console.log('Loan ID:', req.params.loan_id);
  console.log('Body:', req.body);
  
  res.json({
    success: true,
    message: 'Add guarantor route is working!',
    loan_id: req.params.loan_id,
    data_received: req.body
  });
});

// Export the router
module.exports = router;