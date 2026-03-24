const db = require('../config/db');

class AttendanceService {
  // Save attendance records to database
  async saveAttendanceRecords(attendanceData) {
    try {
      const { date, employees } = attendanceData;
      let savedCount = 0;
      let skippedCount = 0;
      
      console.log(`💾 Processing ${employees.length} employees for date: ${date}`);
      
      // Process each employee's punches
      for (const employee of employees) {
        const { user_id, user_name, punches } = employee;
        
        // First, check if employee exists in database with this BioStar ID
        const dbEmployeeId = await this.getEmployeeIdByBiostarId(user_id);
        
        if (!dbEmployeeId) {
          console.log(`⏩ Skipping employee ${user_name} (BioStar ID: ${user_id}) - not found in database`);
          skippedCount += punches.length;
          continue;
        }
        
        // Process each punch with proper IN/OUT determination
        const punchResults = await this.processEmployeePunches(dbEmployeeId, user_name, punches, date);
        
        savedCount += punchResults.saved;
        skippedCount += punchResults.skipped;
      }
      
      console.log(`✅ Successfully saved ${savedCount} punches, skipped ${skippedCount}`);
      return { saved: savedCount, skipped: skippedCount };
    } catch (error) {
      console.error('❌ Error saving attendance records:', error);
      throw error;
    }
  }

  // Process all punches for a single employee with proper IN/OUT determination
  async processEmployeePunches(employeeId, employeeName, punches, date) {
    let savedCount = 0;
    let skippedCount = 0;
    
    // Sort punches by time
    const sortedPunches = punches.sort((a, b) => {
      const timeA = this.convertTimeToMinutes(a.time);
      const timeB = this.convertTimeToMinutes(b.time);
      return timeA - timeB;
    });
    
    // Determine IN/OUT sequence
    const processedPunches = this.determineInOutSequence(sortedPunches);
    
    // Save each punch
    for (const punch of processedPunches) {
      const { time, device, type } = punch;
      
      // Convert time string to MySQL datetime format
      const punchDateTime = this.convertToDateTime(date, time);
      
      // Insert into database
      const result = await this.savePunchRecord(employeeId, employeeName, punchDateTime, device, type);
      
      if (result) {
        savedCount++;
      } else {
        skippedCount++;
      }
    }
    
    return { saved: savedCount, skipped: skippedCount };
  }

  // Determine IN/OUT sequence based on punch times
  determineInOutSequence(punches) {
    const processedPunches = [];
    let expectedNextPunch = 'IN'; // Start with IN
    
    for (const punch of punches) {
      // If we have previous punches, determine type based on sequence
      if (processedPunches.length > 0) {
        const lastPunch = processedPunches[processedPunches.length - 1];
        const lastPunchTime = this.convertTimeToMinutes(lastPunch.time);
        const currentPunchTime = this.convertTimeToMinutes(punch.time);
        
        // If less than 5 minutes between punches, it's probably a correction - skip
        if (currentPunchTime - lastPunchTime < 5) {
          console.log(`⏩ Skipping likely duplicate/correction punch: ${punch.time}`);
          continue;
        }
        
        // If more than 4 hours since last punch, assume new session starting with IN
        if (currentPunchTime - lastPunchTime > 240) { // 4 hours in minutes
          expectedNextPunch = 'IN';
        }
      }
      
      // Assign the expected punch type
      processedPunches.push({
        ...punch,
        type: expectedNextPunch
      });
      
      // Toggle expected next punch type
      expectedNextPunch = expectedNextPunch === 'IN' ? 'OUT' : 'IN';
    }
    
    return processedPunches;
  }

  // Convert time string to minutes since midnight for comparison
  convertTimeToMinutes(timeStr) {
    try {
      const [time, period] = timeStr.split(' ');
      const [hours, minutes] = time.split(':');
      
      let hour = parseInt(hours);
      if (period === 'PM' && hour !== 12) {
        hour += 12;
      } else if (period === 'AM' && hour === 12) {
        hour = 0;
      }
      
      return hour * 60 + parseInt(minutes);
    } catch (error) {
      console.error('Error converting time to minutes:', error);
      return 0;
    }
  }

  // Convert date and time to MySQL datetime format
  convertToDateTime(date, timeStr) {
    try {
      // Parse the time (format: "hh:mm:ss AM/PM")
      const [time, period] = timeStr.split(' ');
      const [hours, minutes, seconds] = time.split(':');
      
      let hour = parseInt(hours);
      if (period === 'PM' && hour !== 12) {
        hour += 12;
      } else if (period === 'AM' && hour === 12) {
        hour = 0;
      }
      
      // Format as YYYY-MM-DD HH:MM:SS
      return `${date} ${hour.toString().padStart(2, '0')}:${minutes}:${seconds}`;
    } catch (error) {
      console.error('Error converting time:', error);
      return `${date} 00:00:00`; // Fallback
    }
  }

  // Get employee ID by BioStar ID (NIC)
  async getEmployeeIdByBiostarId(biostarId) {
    try {
      // Try to find by biostar_id in employees table
      const [rows] = await db.execute(
        'SELECT employee_id FROM employees WHERE biostar_id = ?',
        [biostarId]
      );
      
      if (rows.length > 0) {
        return rows[0].employee_id;
      }
      
      return null;
    } catch (error) {
      console.error('Error getting employee by BioStar ID:', error);
      return null;
    }
  }

  // Save individual punch record
  async savePunchRecord(employeeId, employeeName, punchTime, deviceName, punchType) {
    try {
      // Check if this punch already exists to avoid duplicates
      const existingPunch = await this.checkExistingPunch(employeeId, punchTime);
      
      if (!existingPunch) {
        const query = `
          INSERT INTO employee_attendance 
          (employee_id, punch_time, device_name, punch_type) 
          VALUES (?, ?, ?, ?)
        `;
        
        const [result] = await db.execute(query, [employeeId, punchTime, deviceName, punchType]);
        console.log(`✅ Saved ${punchType} punch: ${employeeName} - ${punchTime}`);
        return true;
      } else {
        console.log(`⏩ Skipping duplicate punch: ${employeeName} - ${punchTime}`);
        return false;
      }
    } catch (error) {
      console.error('Error saving punch record:', error);
      return false;
    }
  }

  // Check if punch already exists
  async checkExistingPunch(employeeId, punchTime) {
    try {
      const [rows] = await db.execute(
        'SELECT id FROM employee_attendance WHERE employee_id = ? AND punch_time = ?',
        [employeeId, punchTime]
      );
      
      return rows.length > 0 ? rows[0] : null;
    } catch (error) {
      console.error('Error checking existing punch:', error);
      return null;
    }
  }

  // ========== REPORTING METHODS ==========

  // Get daily attendance summary
  async getDailyAttendanceSummary(date) {
    try {
      const query = `
        SELECT 
          e.employee_id,
          e.biostar_id,
          ep.full_name as employee_name,
          COUNT(ea.id) as total_punches,
          MIN(ea.punch_time) as first_punch,
          MAX(ea.punch_time) as last_punch,
          TIMESTAMPDIFF(SECOND, MIN(ea.punch_time), MAX(ea.punch_time)) as duration_seconds
        FROM employees e
        LEFT JOIN employee_personal ep ON e.biostar_id = ep.nic_number
        LEFT JOIN employee_attendance ea ON e.employee_id = ea.employee_id 
          AND DATE(ea.punch_time) = ?
        WHERE e.employee_id IN (
          SELECT DISTINCT employee_id FROM employee_attendance WHERE DATE(punch_time) = ?
        )
        GROUP BY e.employee_id, e.biostar_id, ep.full_name
        ORDER BY ep.full_name
      `;
      
      const [rows] = await db.execute(query, [date, date]);
      return rows;
    } catch (error) {
      console.error('Error getting daily attendance summary:', error);
      throw error;
    }
  }

  // Get detailed attendance for a specific date
  async getAttendanceDetails(date) {
    try {
      const query = `
        SELECT 
          ea.*,
          e.biostar_id,
          ep.full_name as employee_name,
          ep.department,
          ep.designation
        FROM employee_attendance ea 
        JOIN employees e ON ea.employee_id = e.employee_id 
        LEFT JOIN employee_personal ep ON e.biostar_id = ep.nic_number
        WHERE DATE(ea.punch_time) = ? 
        ORDER BY ep.full_name, ea.punch_time
      `;
      
      const [rows] = await db.execute(query, [date]);
      return rows;
    } catch (error) {
      console.error('Error getting attendance details:', error);
      throw error;
    }
  }

  // Get employee attendance for date range
  async getEmployeeAttendanceRange(employeeId, startDate, endDate) {
    try {
      const query = `
        SELECT 
          DATE(punch_time) as attendance_date,
          COUNT(*) as punch_count,
          MIN(punch_time) as first_punch,
          MAX(punch_time) as last_punch,
          GROUP_CONCAT(CONCAT(TIME(punch_time), ' (', punch_type, ')') ORDER BY punch_time SEPARATOR ' → ') as punch_sequence
        FROM employee_attendance 
        WHERE employee_id = ? 
          AND DATE(punch_time) BETWEEN ? AND ?
        GROUP BY DATE(punch_time)
        ORDER BY attendance_date
      `;
      
      const [rows] = await db.execute(query, [employeeId, startDate, endDate]);
      return rows;
    } catch (error) {
      console.error('Error getting employee attendance range:', error);
      throw error;
    }
  }

  // Get missing employees for a specific date
  async getMissingEmployees(date) {
    try {
      const query = `
        SELECT 
          e.employee_id,
          e.biostar_id,
          ep.full_name as employee_name,
          ep.department,
          ep.designation
        FROM employees e
        LEFT JOIN employee_personal ep ON e.biostar_id = ep.nic_number
        WHERE e.employee_id NOT IN (
          SELECT DISTINCT employee_id 
          FROM employee_attendance 
          WHERE DATE(punch_time) = ?
        )
        AND e.status = 'active'
        ORDER BY ep.department, ep.full_name
      `;
      
      const [rows] = await db.execute(query, [date]);
      return rows;
    } catch (error) {
      console.error('Error getting missing employees:', error);
      throw error;
    }
  }
}

module.exports = new AttendanceService();