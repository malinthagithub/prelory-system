const db = require('../config/db');

// Get daily incentive for specific store and date
exports.getDailyIncentive = async (req, res) => {
  try {
    const { store_id, date } = req.params;
    
    const [data] = await db.execute(
      `SELECT * FROM daily_incentive_data 
       WHERE store_id = ? AND date = ?`,
      [store_id, date]
    );
    
    // If no record found, return default 'no'
    const incentiveData = data.length > 0 ? data[0] : {
      date: date,
      store_id: store_id,
      incentive: 'no'
    };
    
    res.json({ 
      success: true, 
      data: incentiveData 
    });
  } catch (error) {
    console.error('Error in getDailyIncentive:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

// Get monthly incentives for a specific store
exports.getMonthlyIncentives = async (req, res) => {
  try {
    const { store_id, year, month } = req.params;
    
    const [data] = await db.execute(
      `SELECT * FROM daily_incentive_data 
       WHERE store_id = ? AND YEAR(date) = ? AND MONTH(date) = ? 
       ORDER BY date`,
      [store_id, year, month]
    );
    
    res.json({ 
      success: true, 
      data: data 
    });
  } catch (error) {
    console.error('Error in getMonthlyIncentives:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

// Get monthly incentives for ALL stores
exports.getAllStoresMonthlyIncentives = async (req, res) => {
  try {
    const { year, month } = req.params;
    
    const [data] = await db.execute(
      `SELECT * FROM daily_incentive_data 
       WHERE YEAR(date) = ? AND MONTH(date) = ? 
       ORDER BY store_id, date`,
      [year, month]
    );
    
    // Group by store_id for better organization
    const groupedData = {};
    data.forEach(record => {
      if (!groupedData[record.store_id]) {
        groupedData[record.store_id] = [];
      }
      groupedData[record.store_id].push(record);
    });
    
    res.json({ 
      success: true, 
      data: data,
      grouped: groupedData
    });
  } catch (error) {
    console.error('Error in getAllStoresMonthlyIncentives:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

// Set daily incentive for specific store and date
exports.setDailyIncentive = async (req, res) => {
  try {
    const { date, store_id, incentive } = req.body;
    
    // Validate input
    if (!date || !store_id || !incentive) {
      return res.status(400).json({
        success: false,
        message: 'Date, store_id and incentive (yes/no) are required'
      });
    }
    
    if (incentive !== 'yes' && incentive !== 'no') {
      return res.status(400).json({
        success: false,
        message: 'Incentive must be "yes" or "no"'
      });
    }
    
    // Validate date format
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid date format. Use YYYY-MM-DD'
      });
    }
    
    const [result] = await db.execute(
      `INSERT INTO daily_incentive_data (date, store_id, incentive) 
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE incentive = VALUES(incentive), updated_at = CURRENT_TIMESTAMP`,
      [date, store_id.toString(), incentive] // Convert store_id to STRING
    );
    
    res.json({ 
      success: true, 
      message: `Incentive set to ${incentive} for store ${store_id} on ${date}`,
      data: { date, store_id, incentive }
    });
  } catch (error) {
    console.error('Error in setDailyIncentive:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

// Bulk update incentives for multiple stores/dates - UPDATED FOR CORRECT UNIQUE KEY
exports.bulkUpdateIncentives = async (req, res) => {
  try {
    const { updates } = req.body;
    
    console.log('=== BULK UPDATE START ===');
    
    if (!Array.isArray(updates)) {
      return res.status(400).json({
        success: false,
        message: 'Updates array is required'
      });
    }
    
    const results = [];
    const errors = [];
    
    for (let i = 0; i < updates.length; i++) {
      const update = updates[i];
      const { date, store_id, incentive } = update;
      
      console.log(`\n🔍 Processing: Store ${store_id}, Date: ${date}`);
      
      // Validation
      if (!store_id || !date || !incentive) {
        errors.push({ ...update, error: 'Missing required fields' });
        continue;
      }
      
      if (incentive !== 'yes' && incentive !== 'no') {
        errors.push({ ...update, error: 'Incentive must be "yes" or "no"' });
        continue;
      }
      
      try {
        // Clean store_id
        const storeIdValue = String(store_id).trim();
        console.log(`  Cleaned store_id: "${storeIdValue}"`);
        
        // Check if UNIQUE constraint is on DATE only (which is wrong!)
        console.log(`  Checking if record exists for ${date}...`);
        
        // First, let's see what's in the database
        const [existingRecords] = await db.execute(
          `SELECT id, store_id, date, incentive 
           FROM daily_incentive_data 
           WHERE date = ?`,
          [date]
        );
        
        console.log(`  Found ${existingRecords.length} records for date ${date}:`);
        existingRecords.forEach(record => {
          console.log(`    - ID: ${record.id}, Store: "${record.store_id}", Incentive: ${record.incentive}`);
        });
        
        // Check if this specific store already has a record for this date
        const [existingForStore] = await db.execute(
          `SELECT id FROM daily_incentive_data 
           WHERE date = ? AND store_id = ?`,
          [date, storeIdValue]
        );
        
        if (existingForStore.length > 0) {
          console.log(`  📌 Record exists for store ${storeIdValue} on ${date}, updating...`);
          
          // UPDATE existing record
          const [updateResult] = await db.execute(
            `UPDATE daily_incentive_data 
             SET incentive = ?, updated_at = NOW()
             WHERE date = ? AND store_id = ?`,
            [incentive, date, storeIdValue]
          );
          
          console.log(`  ✅ UPDATED: ${updateResult.affectedRows} rows affected`);
          results.push(update);
          
        } else {
          console.log(`  📌 No record for store ${storeIdValue} on ${date}, inserting...`);
          
          // Check if we can insert (might fail if unique constraint is wrong)
          try {
            const [insertResult] = await db.execute(
              `INSERT INTO daily_incentive_data (date, store_id, incentive) 
               VALUES (?, ?, ?)`,
              [date, storeIdValue, incentive]
            );
            
            console.log(`  ✅ INSERTED: ID ${insertResult.insertId}`);
            results.push(update);
            
          } catch (insertError) {
            console.log(`  ⚠️ INSERT failed: ${insertError.code} - ${insertError.message}`);
            
            // If error is about duplicate DATE, then UNIQUE constraint is WRONG!
            if (insertError.message.includes("for key 'daily_incentive_data.date'")) {
              console.log(`  ❌ ERROR: UNIQUE constraint is on DATE column only!`);
              console.log(`     This means only ONE record per date is allowed!`);
              console.log(`     This is WRONG - should be UNIQUE(date, store_id)`);
              
              errors.push({ 
                ...update, 
                error: `Database constraint error: Only one store allowed per date`,
                details: 'UNIQUE KEY should be on (date, store_id), not just (date)',
                fix: 'Run: ALTER TABLE daily_incentive_data DROP INDEX date, ADD UNIQUE KEY unique_store_date (date, store_id)'
              });
            } else {
              throw insertError;
            }
          }
        }
        
      } catch (error) {
        console.error(`  ❌ Error:`, error.message);
        errors.push({ 
          ...update, 
          error: error.message,
          code: error.code
        });
      }
    }
    
    console.log('\n=== FINAL RESULT ===');
    console.log(`✅ Success: ${results.length}`);
    console.log(`❌ Failed: ${errors.length}`);
    
    res.json({ 
      success: true, 
      message: `Processed ${results.length} successfully, ${errors.length} failed`,
      results: results,
      errors: errors
    });
    
  } catch (error) {
    console.error('Main error:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

// Delete daily incentive for specific store and date
exports.deleteDailyIncentive = async (req, res) => {
  try {
    const { store_id, date } = req.params;
    
    const [result] = await db.execute(
      'DELETE FROM daily_incentive_data WHERE store_id = ? AND date = ?',
      [store_id, date] // store_id is already string from params
    );
    
    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: 'Incentive data not found for this store and date'
      });
    }
    
    res.json({ 
      success: true, 
      message: `Incentive data deleted for store ${store_id} on ${date}`
    });
  } catch (error) {
    console.error('Error in deleteDailyIncentive:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

// Get incentive summary for a specific store in a month
exports.getStoreIncentiveSummary = async (req, res) => {
  try {
    const { store_id, year, month } = req.params;
    
    const [summary] = await db.execute(
      `SELECT 
        COUNT(*) as total_days,
        SUM(CASE WHEN incentive = 'yes' THEN 1 ELSE 0 END) as incentive_days,
        SUM(CASE WHEN incentive = 'no' THEN 1 ELSE 0 END) as no_incentive_days
       FROM daily_incentive_data 
       WHERE store_id = ? AND YEAR(date) = ? AND MONTH(date) = ?`,
      [store_id, year, month]
    );
    
    res.json({ 
      success: true, 
      data: summary[0] || { total_days: 0, incentive_days: 0, no_incentive_days: 0 }
    });
  } catch (error) {
    console.error('Error in getStoreIncentiveSummary:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

// Get incentive summary for ALL stores in a month
exports.getAllStoresIncentiveSummary = async (req, res) => {
  try {
    const { year, month } = req.params;
    
    const [summary] = await db.execute(
      `SELECT 
        store_id,
        COUNT(*) as total_days,
        SUM(CASE WHEN incentive = 'yes' THEN 1 ELSE 0 END) as incentive_days,
        SUM(CASE WHEN incentive = 'no' THEN 1 ELSE 0 END) as no_incentive_days
       FROM daily_incentive_data 
       WHERE YEAR(date) = ? AND MONTH(date) = ?
       GROUP BY store_id
       ORDER BY store_id`,
      [year, month]
    );
    
    // Calculate totals
    const totals = summary.reduce((acc, store) => {
      acc.total_days += store.total_days;
      acc.incentive_days += store.incentive_days;
      acc.no_incentive_days += store.no_incentive_days;
      return acc;
    }, { total_days: 0, incentive_days: 0, no_incentive_days: 0 });
    
    res.json({ 
      success: true, 
      data: {
        stores: summary,
        totals: totals,
        store_count: summary.length
      }
    });
  } catch (error) {
    console.error('Error in getAllStoresIncentiveSummary:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

// Get all stores with their incentive data for a date range
exports.getStoresIncentiveByDateRange = async (req, res) => {
  try {
    const { start_date, end_date } = req.params;
    
    const [data] = await db.execute(
      `SELECT * FROM daily_incentive_data 
       WHERE date BETWEEN ? AND ?
       ORDER BY store_id, date`,
      [start_date, end_date]
    );
    
    res.json({ 
      success: true, 
      data: data 
    });
  } catch (error) {
    console.error('Error in getStoresIncentiveByDateRange:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};

// NEW: Debug function to check database structure
exports.debugDatabaseStructure = async (req, res) => {
  try {
    // Check table structure
    const [tableInfo] = await db.execute(`SHOW CREATE TABLE daily_incentive_data`);
    
    // Check data types
    const [columns] = await db.execute(`DESCRIBE daily_incentive_data`);
    
    // Check sample data
    const [sampleData] = await db.execute(
      `SELECT store_id, COUNT(*) as count 
       FROM daily_incentive_data 
       GROUP BY store_id 
       ORDER BY store_id 
       LIMIT 10`
    );
    
    res.json({
      success: true,
      table_structure: tableInfo[0] ? tableInfo[0]['Create Table'] : null,
      columns: columns,
      sample_data: sampleData,
      note: "Check if store_id column type matches what you're sending"
    });
    
  } catch (error) {
    console.error('Error in debugDatabaseStructure:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};