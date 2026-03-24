const db = require('../config/db');

exports.getMonthlyIncentive = async (req, res) => {
  try {
    const { year, month } = req.params;
    
    const [data] = await db.execute(
      `SELECT * FROM monthly_incentive_data 
       WHERE year = ? AND month = ?`,
      [year, month]
    );
    
    // If no record found, return default 'no'
    const incentiveData = data.length > 0 ? data[0] : {
      year: parseInt(year),
      month: parseInt(month),
      incentive: 'no'
    };
    
    res.json({ 
      success: true, 
      data: incentiveData 
    });
  } catch (error) {
    console.error('Error in getMonthlyIncentive:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

exports.setMonthlyIncentive = async (req, res) => {
  try {
    const { year, month, incentive } = req.body;
    
    // Validate input
    if (!year || !month || !incentive) {
      return res.status(400).json({
        success: false,
        message: 'Year, month, and incentive (yes/no) are required'
      });
    }
    
    if (incentive !== 'yes' && incentive !== 'no') {
      return res.status(400).json({
        success: false,
        message: 'Incentive must be "yes" or "no"'
      });
    }
    
    const [result] = await db.execute(
      `INSERT INTO monthly_incentive_data (year, month, incentive) 
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE incentive = VALUES(incentive)`,
      [year, month, incentive]
    );
    
    res.json({ 
      success: true, 
      message: `Incentive set to ${incentive} for ${month}/${year}`,
      data: { year, month, incentive }
    });
  } catch (error) {
    console.error('Error in setMonthlyIncentive:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

exports.getYearlyIncentive = async (req, res) => {
  try {
    const { year } = req.params;
    
    const [data] = await db.execute(
      `SELECT * FROM monthly_incentive_data 
       WHERE year = ? 
       ORDER BY month`,
      [year]
    );
    
    // Create array for all 12 months, fill with 'no' if not found
    const yearlyData = [];
    for (let month = 1; month <= 12; month++) {
      const monthData = data.find(item => item.month === month);
      yearlyData.push({
        year: parseInt(year),
        month: month,
        incentive: monthData ? monthData.incentive : 'no'
      });
    }
    
    res.json({ 
      success: true, 
      data: yearlyData 
    });
  } catch (error) {
    console.error('Error in getYearlyIncentive:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

exports.bulkUpdateIncentive = async (req, res) => {
  try {
    const { year, updates } = req.body;
    
    if (!year || !Array.isArray(updates)) {
      return res.status(400).json({
        success: false,
        message: 'Year and updates array are required'
      });
    }
    
    for (const update of updates) {
      const { month, incentive } = update;
      
      if (incentive !== 'yes' && incentive !== 'no') {
        continue; // Skip invalid entries
      }
      
      await db.execute(
        `INSERT INTO monthly_incentive_data (year, month, incentive) 
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE incentive = VALUES(incentive)`,
        [year, month, incentive]
      );
    }
    
    res.json({ 
      success: true, 
      message: `Bulk incentive update completed for year ${year}`
    });
  } catch (error) {
    console.error('Error in bulkUpdateIncentive:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

exports.deleteMonthlyIncentive = async (req, res) => {
  try {
    const { year, month } = req.params;
    
    const [result] = await db.execute(
      'DELETE FROM monthly_incentive_data WHERE year = ? AND month = ?',
      [year, month]
    );
    
    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: 'Incentive data not found'
      });
    }
    
    res.json({ 
      success: true, 
      message: `Incentive data deleted for ${month}/${year}`
    });
  } catch (error) {
    console.error('Error in deleteMonthlyIncentive:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};