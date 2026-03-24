const CalendarService = require('../services/CalendarService');

exports.getHolidays = async (req, res) => {
  try {
    const year = req.params.year || new Date().getFullYear();
    const holidays = await CalendarService.getHolidays(parseInt(year));
    res.json({ success: true, data: holidays });
  } catch (error) {
    console.error('Error in getHolidays:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.syncHolidays = async (req, res) => {
  try {
    const { year } = req.body;
    const targetYear = year || new Date().getFullYear();
    
    // Refresh holidays (this will delete existing and fetch new ones)
    const holidays = await CalendarService.refreshHolidays(parseInt(targetYear));
    
    res.json({ 
      success: true, 
      message: `Synced ${holidays.length} holidays for ${targetYear}`, 
      data: holidays 
    });
  } catch (error) {
    console.error('Error in syncHolidays:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.checkWorkingDay = async (req, res) => {
  try {
    const { date } = req.params;
    
    // Validate date format
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ 
        success: false, 
        message: 'Invalid date format. Use YYYY-MM-DD' 
      });
    }
    
    const isWorking = await CalendarService.isWorkingDay(date);
    res.json({ success: true, data: { date, isWorking } });
  } catch (error) {
    console.error('Error in checkWorkingDay:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getWorkingDays = async (req, res) => {
  try {
    const { month, year } = req.query;
    const db = require('../config/db');
    
    const targetYear = year || new Date().getFullYear();
    const targetMonth = month || new Date().getMonth() + 1;
    
    const [standardDays] = await db.execute('SELECT * FROM working_day_settings');
    const [overrides] = await db.execute(
      'SELECT * FROM working_day_overrides WHERE YEAR(override_date) = ? AND MONTH(override_date) = ?',
      [targetYear, targetMonth]
    );

    res.json({ success: true, data: { standardDays, overrides } });
  } catch (error) {
    console.error('Error in getWorkingDays:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getCalendarView = async (req, res) => {
  try {
    const { year, month } = req.params;
    
    const targetYear = parseInt(year);
    const targetMonth = parseInt(month);
    
    // Validate input
    if (isNaN(targetYear) || isNaN(targetMonth) || targetMonth < 1 || targetMonth > 12) {
      return res.status(400).json({ 
        success: false, 
        message: 'Invalid year or month' 
      });
    }
    
    // Ensure we have holidays for this year
    await CalendarService.getHolidays(targetYear);
    
    const calendarData = await CalendarService.getCalendarView(targetYear, targetMonth);
    res.json({ success: true, data: calendarData });
  } catch (error) {
    console.error('Error in getCalendarView:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.addOverride = async (req, res) => {
  try {
    const { date, isWorking, reason } = req.body;
    
    // Validate input
    if (!date || typeof isWorking !== 'boolean') {
      return res.status(400).json({ 
        success: false, 
        message: 'Date and isWorking (boolean) are required' 
      });
    }
    
    const db = require('../config/db');
    
    await db.execute(
      'INSERT INTO working_day_overrides (override_date, is_working, reason) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE is_working = VALUES(is_working), reason = VALUES(reason)',
      [date, isWorking ? 1 : 0, reason || '']
    );

    res.json({ success: true, message: 'Override added successfully' });
  } catch (error) {
    console.error('Error in addOverride:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateOverride = async (req, res) => {
  try {
    const { date } = req.params;
    const { isWorking, reason } = req.body;
    
    if (typeof isWorking !== 'boolean') {
      return res.status(400).json({ 
        success: false, 
        message: 'isWorking must be a boolean' 
      });
    }
    
    const db = require('../config/db');
    
    const [result] = await db.execute(
      'UPDATE working_day_overrides SET is_working = ?, reason = ? WHERE override_date = ?',
      [isWorking ? 1 : 0, reason || '', date]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ 
        success: false, 
        message: 'Override not found' 
      });
    }

    res.json({ success: true, message: 'Override updated successfully' });
  } catch (error) {
    console.error('Error in updateOverride:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.deleteOverride = async (req, res) => {
  try {
    const { date } = req.params;
    const db = require('../config/db');
    
    const [result] = await db.execute(
      'DELETE FROM working_day_overrides WHERE override_date = ?', 
      [date]
    );
    
    if (result.affectedRows === 0) {
      return res.status(404).json({ 
        success: false, 
        message: 'Override not found' 
      });
    }
    
    res.json({ success: true, message: 'Override deleted successfully' });
  } catch (error) {
    console.error('Error in deleteOverride:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateWorkingDay = async (req, res) => {
  try {
    const { dayName } = req.params;
    const { isWorking } = req.body;
    
    if (typeof isWorking !== 'boolean') {
      return res.status(400).json({ 
        success: false, 
        message: 'isWorking must be a boolean' 
      });
    }
    
    const validDays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    if (!validDays.includes(dayName.toLowerCase())) {
      return res.status(400).json({ 
        success: false, 
        message: 'Invalid day name' 
      });
    }
    
    const db = require('../config/db');
    
    const [result] = await db.execute(
      'UPDATE working_day_settings SET is_working = ? WHERE day_name = ?',
      [isWorking ? 1 : 0, dayName.toLowerCase()]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ 
        success: false, 
        message: 'Day setting not found' 
      });
    }

    res.json({ success: true, message: 'Working day updated successfully' });
  } catch (error) {
    console.error('Error in updateWorkingDay:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// Add new endpoint to get holiday details
exports.getHolidayDetails = async (req, res) => {
  try {
    const { date } = req.params;
    const db = require('../config/db');
    
    const [holidays] = await db.execute(
      'SELECT * FROM sl_public_holidays WHERE date = ?',
      [date]
    );
    
    if (holidays.length === 0) {
      return res.status(404).json({ 
        success: false, 
        message: 'Holiday not found' 
      });
    }
    
    res.json({ success: true, data: holidays[0] });
  } catch (error) {
    console.error('Error in getHolidayDetails:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};