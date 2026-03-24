// services/CalendarService.js
const axios = require('axios');
const db = require('../config/db');

class CalendarService {
  constructor() {
    this.apis = {
      calendarific: {
        url: 'https://calendarific.com/api/v2/holidays',
        apiKey: process.env.CALENDARIFIC_API_KEY
      },
      abstractapi: {
        url: 'https://holidays.abstractapi.com/v1/',
        apiKey: process.env.ABSTRACT_API_KEY
      }
    };
  }

  async getHolidays(year, country = 'LK') {
    try {
      // First check if we have holidays in database for this year
      const [existingHolidays] = await db.execute(
        'SELECT * FROM sl_public_holidays WHERE YEAR(date) = ? ORDER BY date',
        [year]
      );

      // If we have holidays for this year, return them
      if (existingHolidays && existingHolidays.length > 0) {
        return existingHolidays.map(holiday => ({
          date: holiday.date,
          name: holiday.holiday_name,
          description: holiday.description,
          type: 'National',
          is_public: true
        }));
      }

      // If no holidays in database, fetch from APIs
      let holidays = [];
      
      if (process.env.CALENDARIFIC_API_KEY) {
        try {
          holidays = await this.fetchFromCalendarific(year, country);
        } catch (error) {
          console.warn('Calendarific failed:', error.message);
        }
      }
      
      if (holidays.length === 0 && process.env.ABSTRACT_API_KEY) {
        try {
          holidays = await this.fetchFromAbstractAPI(year, country);
        } catch (error) {
          console.warn('AbstractAPI failed:', error.message);
        }
      }
      
      if (holidays.length === 0) {
        holidays = this.getFallbackHolidays(year);
      }
      
      await this.saveHolidaysToDB(holidays);
      return holidays;
    } catch (error) {
      console.error('Error getting holidays:', error.message);
      return this.getFallbackHolidays(year);
    }
  }

  async fetchFromCalendarific(year, country) {
    const response = await axios.get(this.apis.calendarific.url, {
      params: {
        api_key: this.apis.calendarific.apiKey,
        country,
        year,
        type: 'national'
      },
      timeout: 10000
    });

    if (!response.data.response?.holidays) {
      throw new Error('Invalid response from Calendarific');
    }

    return response.data.response.holidays.map(holiday => ({
      date: holiday.date.iso,
      name: holiday.name,
      description: holiday.description,
      type: Array.isArray(holiday.type) ? holiday.type.join(', ') : 'National',
      is_public: true
    }));
  }

  async fetchFromAbstractAPI(year, country) {
    const response = await axios.get(this.apis.abstractapi.url, {
      params: {
        api_key: this.apis.abstractapi.apiKey,
        country,
        year,
        month: null
      },
      timeout: 10000
    });

    if (!Array.isArray(response.data)) {
      throw new Error('Invalid response from AbstractAPI');
    }

    return response.data.map(holiday => ({
      date: holiday.date,
      name: holiday.name,
      description: holiday.name,
      type: 'National',
      is_public: true
    }));
  }

  async saveHolidaysToDB(holidays) {
    try {
      for (const holiday of holidays) {
        await db.execute(
          `INSERT INTO sl_public_holidays 
           (date, holiday_name, description, is_working) 
           VALUES (?, ?, ?, ?) 
           ON DUPLICATE KEY UPDATE 
           holiday_name = VALUES(holiday_name), 
           description = VALUES(description),
           is_working = VALUES(is_working)`,
          [holiday.date, holiday.name, holiday.description || holiday.name, false]
        );
      }
      console.log(`Saved ${holidays.length} holidays to database`);
    } catch (error) {
      console.error('Error saving holidays to DB:', error);
    }
  }

  getFallbackHolidays(year) {
    const fixedHolidays = [
      { date: `${year}-01-14`, name: 'Tamil Thai Pongal Day', description: 'Tamil Thai Pongal Day', type: 'National', is_public: true },
      { date: `${year}-02-04`, name: 'National Day', description: 'Independence Day of Sri Lanka', type: 'National', is_public: true },
      { date: `${year}-05-01`, name: 'May Day', description: 'International Workers Day', type: 'National', is_public: true },
      { date: `${year}-12-25`, name: 'Christmas Day', description: 'Christmas Day', type: 'National', is_public: true }
    ];
    
    const movingHolidays = this.calculateMovingHolidays(year);
    return [...fixedHolidays, ...movingHolidays];
  }

  calculateMovingHolidays(year) {
    const holidays = [];
    
    // Sinhala and Tamil New Year
    holidays.push({ 
      date: `${year}-04-13`, 
      name: 'Sinhala and Tamil New Year', 
      description: 'New Year Day 1',
      type: 'National', 
      is_public: true 
    });
    
    holidays.push({ 
      date: `${year}-04-14`, 
      name: 'Sinhala and Tamil New Year', 
      description: 'New Year Day 2',
      type: 'National', 
      is_public: true 
    });
    
    // Vesak Poya Day (approximate dates - should be calculated based on lunar calendar)
    if (year == 2024) {
      holidays.push({ date: '2024-05-23', name: 'Vesak Poya Day', description: 'Buddha Day', type: 'Religious', is_public: true });
    } else if (year == 2025) {
      holidays.push({ date: '2025-05-12', name: 'Vesak Poya Day', description: 'Buddha Day', type: 'Religious', is_public: true });
    } else if (year == 2026) {
      holidays.push({ date: '2026-05-31', name: 'Vesak Poya Day', description: 'Buddha Day', type: 'Religious', is_public: true });
    }
    
    return holidays;
  }

  async getCalendarView(year, month) {
    try {
      const daysInMonth = new Date(year, month, 0).getDate();
      const calendarData = [];
      
      // Get holidays for this month with better date formatting
      const [holidays] = await db.execute(
        `SELECT DATE_FORMAT(date, '%Y-%m-%d') as date, holiday_name as name, description 
         FROM sl_public_holidays 
         WHERE YEAR(date) = ? AND MONTH(date) = ?`,
        [year, month]
      );
      
      console.log(`Found ${holidays.length} holidays for ${year}-${month}:`, holidays);
      
      const [overrides] = await db.execute(
        `SELECT DATE_FORMAT(override_date, '%Y-%m-%d') as date, is_working, reason 
         FROM working_day_overrides 
         WHERE YEAR(override_date) = ? AND MONTH(override_date) = ?`,
        [year, month]
      );
      
      const [standardDays] = await db.execute('SELECT * FROM working_day_settings');
      const standardDaysObj = {};
      standardDays.forEach(day => {
        standardDaysObj[day.day_name.toLowerCase()] = day.is_working;
      });
      
      for (let day = 1; day <= daysInMonth; day++) {
        const date = new Date(year, month - 1, day);
        const dateString = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const dayName = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][date.getDay()];
        
        // Find holiday for this date
        const holiday = holidays.find(h => {
          const holidayDate = h.date;
          return holidayDate === dateString;
        });
        
        const override = overrides.find(o => o.date === dateString);
        
        // Determine if it's a working day
        let isWorking = standardDaysObj[dayName] === 1;
        
        if (override) {
          isWorking = override.is_working === 1;
        } else if (holiday) {
          isWorking = false; // Holidays are non-working days
        }
        
        const dayData = {
          date: dateString,
          day: day,
          dayName: dayName,
          isWorking: isWorking,
          isHoliday: !!holiday,
          holidayName: holiday ? holiday.name : null,
          holidayDescription: holiday ? holiday.description : null,
          hasOverride: !!override,
          overrideReason: override ? override.reason : null
        };
        
        calendarData.push(dayData);
      }
      
      console.log(`Generated calendar data for ${year}-${month}:`, calendarData.filter(d => d.isHoliday));
      return calendarData;
    } catch (error) {
      console.error('Error getting calendar view:', error);
      throw error;
    }
  }

  async isWorkingDay(date) {
    try {
      // Check for overrides first
      const [overrideRows] = await db.execute(
        'SELECT is_working FROM working_day_overrides WHERE override_date = ?',
        [date]
      );
      
      if (overrideRows.length > 0) {
        return overrideRows[0].is_working === 1;
      }
      
      // Check for holidays
      const [holidayRows] = await db.execute(
        'SELECT date FROM sl_public_holidays WHERE date = ?',
        [date]
      );
      
      if (holidayRows.length > 0) {
        return false; // Holiday = non-working day
      }
      
      // Check standard working day settings
      const dayOfWeek = new Date(date).getDay();
      const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
      const dayName = dayNames[dayOfWeek];
      
      const [dayRows] = await db.execute(
        'SELECT is_working FROM working_day_settings WHERE day_name = ?',
        [dayName]
      );
      
      if (dayRows.length > 0) {
        return dayRows[0].is_working === 1;
      }
      
      // Default: weekdays are working days, weekends are not
      return dayOfWeek >= 1 && dayOfWeek <= 5;
    } catch (error) {
      console.error('Error checking working day status:', error);
      return false;
    }
  }

  // Add method to manually refresh holidays
  async refreshHolidays(year) {
    try {
      // Delete existing holidays for the year
      await db.execute('DELETE FROM sl_public_holidays WHERE YEAR(date) = ?', [year]);
      
      // Fetch fresh data
      const holidays = await this.getHolidays(year);
      return holidays;
    } catch (error) {
      console.error('Error refreshing holidays:', error);
      throw error;
    }
  }
}

module.exports = new CalendarService();