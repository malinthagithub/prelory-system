const pool = require('../config/db');

// Get employee deductions and benefits for a specific period
const getEmployeeDeductionsBenefits = async (req, res) => {
  try {
    const { employeeId, period } = req.params;
    
    console.log(`Fetching deductions/benefits for employee ${employeeId}, period: ${period}`);
    
    const [results] = await pool.execute(
      'SELECT total_deductions, total_benefits FROM employee_deductions_benefits WHERE employee_id = ? AND period = ?',
      [employeeId, period]
    );
    
    if (results.length > 0) {
      const record = results[0];
      
      res.json({
        success: true,
        data: {
          totalDeductions: record.total_deductions || 0,
          totalBenefits: record.total_benefits || 0
        }
      });
    } else {
      res.json({
        success: true,
        data: { 
          totalDeductions: 0,
          totalBenefits: 0
        }
      });
    }
  } catch (error) {
    console.error('Error fetching deductions and benefits:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

// Save only deduction and benefit amounts
const saveEmployeeDeductionsBenefits = async (req, res) => {
  try {
    const { employeeId, period } = req.params;
    const { totalDeductions, totalBenefits } = req.body;
    
    console.log(`Saving amounts for employee ${employeeId}, period: ${period}`);
    console.log('Deductions:', totalDeductions, 'Benefits:', totalBenefits);
    
    // Make both fields optional - if not provided, default to 0
    const deductionsAmount = totalDeductions !== undefined ? parseFloat(totalDeductions) || 0 : 0;
    const benefitsAmount = totalBenefits !== undefined ? parseFloat(totalBenefits) || 0 : 0;

    const [result] = await pool.execute(
      `INSERT INTO employee_deductions_benefits 
       (employee_id, period, total_deductions, total_benefits, updated_at)
       VALUES (?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE 
       total_deductions = VALUES(total_deductions),
       total_benefits = VALUES(total_benefits),
       updated_at = NOW()`,
      [employeeId, period, deductionsAmount, benefitsAmount]
    );
    
    res.json({ 
      success: true,
      message: 'Deductions and benefits saved successfully',
      data: {
        employeeId,
        period,
        totalDeductions: deductionsAmount,
        totalBenefits: benefitsAmount
      }
    });
    
  } catch (error) {
    console.error('Error saving deductions and benefits:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

module.exports = {
  getEmployeeDeductionsBenefits,
  saveEmployeeDeductionsBenefits
};