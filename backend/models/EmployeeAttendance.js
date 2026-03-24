const db = require("../config/db");
const { executeQuery } = require("../config/sqlServerDb");

class EmployeeAttendance {
  static async getEmployeeByBiostarId(biostarId) {
    try {
      const [rows] = await db.execute(
        `SELECT employee_id, biostar_id, first_name, last_name 
         FROM payroll_new_db.employees 
         WHERE biostar_id = ?`,
        [biostarId]
      );
      return rows.length > 0 ? rows[0] : null;
    } catch (error) {
      console.error("❌ Error in getEmployeeByBiostarId:", error);
      throw error;
    }
  }

  static async getEmployeeById(employeeId) {
    try {
      const [rows] = await db.execute(
        `SELECT employee_id, first_name, last_name 
         FROM payroll_new_db.employees 
         WHERE employee_id = ?`,
        [employeeId]
      );
      return rows.length > 0 ? rows[0] : null;
    } catch (error) {
      console.error("Error getting employee:", error);
      return null;
    }
  }

  static async getAttendanceFromCompanyDb(empId, startDate, endDate) {
    try {
      console.log(`   🔍 Fetching from Company DB: ${empId}, ${startDate} to ${endDate}`);

      const query = `
        SELECT 
          CONVERT(VARCHAR(10), InTime, 120) AS Date,
          CONVERT(VARCHAR(8), InTime, 108) AS InTime,
          CONVERT(VARCHAR(8), OutTime, 108) AS OutTime,
          CONVERT(VARCHAR(8), WorkDuration, 108) AS WorkHours,
          OTHours,
          CONVERT(VARCHAR(8), LateDuration, 108) AS LateTime
        FROM JBAttendance 
        WHERE userid = ?
          AND CONVERT(VARCHAR(10), InTime, 120) BETWEEN ? AND ?
        ORDER BY InTime
      `;

      const result = await executeQuery(query, [empId, startDate, endDate]);
      console.log(`   ✅ Found ${result.length} records in Company DB`);
      return result;

    } catch (error) {
      console.error("   ❌ Error fetching from Company DB:", error);
      throw error;
    }
  }

  // FIXED: Check if ADMIN_ADJUSTMENT exists for the date, then skip all Company Sync
  static async storeAttendanceInMyDb(employeeId, attendanceData) {
    try {
      let storedCount = 0;
      let skippedCount = 0;
      
      // Get employee name for better logging
      const employee = await this.getEmployeeById(employeeId);
      const employeeName = employee ? `${employee.first_name} ${employee.last_name}` : `ID: ${employeeId}`;
      
      // Group attendance data by date
      const recordsByDate = {};
      for (const record of attendanceData) {
        const date = record.Date;
        if (!recordsByDate[date]) {
          recordsByDate[date] = [];
        }
        recordsByDate[date].push(record);
      }
      
      console.log(`\n   📋 Processing ${attendanceData.length} records for: ${employeeName}`);
      
      // Process each date separately
      for (const [date, records] of Object.entries(recordsByDate)) {
        // Check if ADMIN_ADJUSTMENT exists for this employee on this date
        const hasAdminAdjustmentForDate = await this.checkAdminAdjustmentForDate(employeeId, date);
        
        if (hasAdminAdjustmentForDate) {
          console.log(`      ⏩ SKIPPING ALL punches for ${date} - ADMIN_ADJUSTMENT exists for this day`);
          skippedCount += records.length * 2; // Each record has IN and OUT
          continue;
        }
        
        // Process each record for this date
        for (const record of records) {
          const { InTime, OutTime } = record;
          
          // Process IN punch
          if (InTime && InTime !== '') {
            const inDateTime = this.createDateTime(date, InTime);
            if (inDateTime) {
              const result = await this.insertPunchRecord(employeeId, inDateTime, 'IN', 'Company Sync');
              if (result) {
                storedCount++;
                console.log(`      ✅ IN Punch: ${date} ${InTime} (Company Sync)`);
              } else {
                console.log(`      ⏩ Duplicate IN punch: ${date} ${InTime}`);
                skippedCount++;
              }
            }
          }
          
          // Process OUT punch
          if (OutTime && OutTime !== '') {
            const outDateTime = this.createDateTime(date, OutTime);
            if (outDateTime) {
              const result = await this.insertPunchRecord(employeeId, outDateTime, 'OUT', 'Company Sync');
              if (result) {
                storedCount++;
                console.log(`      ✅ OUT Punch: ${date} ${OutTime} (Company Sync)`);
              } else {
                console.log(`      ⏩ Duplicate OUT punch: ${date} ${OutTime}`);
                skippedCount++;
              }
            }
          }
        }
      }
      
      if (storedCount > 0) {
        console.log(`   💾 Successfully stored ${storedCount} new Company Sync records`);
      }
      if (skippedCount > 0) {
        console.log(`   ⏩ Skipped ${skippedCount} records`);
      }
      
      return storedCount;
      
    } catch (error) {
      console.error("   ❌ Error storing in MySQL:", error);
      throw error;
    }
  }

  // NEW: Check if ADMIN_ADJUSTMENT exists for a specific date
  static async checkAdminAdjustmentForDate(employeeId, date) {
    try {
      const startOfDay = `${date} 00:00:00`;
      const endOfDay = `${date} 23:59:59`;
      
      const [rows] = await db.execute(
        `SELECT id FROM employee_attendance 
         WHERE employee_id = ? 
           AND punch_time BETWEEN ? AND ?
           AND device_name = 'ADMIN_ADJUSTMENT'
         LIMIT 1`,
        [employeeId, startOfDay, endOfDay]
      );
      
      return rows.length > 0;
    } catch (error) {
      console.error("Error checking ADMIN_ADJUSTMENT for date:", error);
      return false;
    }
  }

  // Helper function to create proper Date object from date and time strings
  static createDateTime(dateStr, timeStr) {
    try {
      if (!dateStr || !timeStr) return null;
      
      // Parse date and time strings into a proper Date object
      const [year, month, day] = dateStr.split('-').map(Number);
      const [hours, minutes, seconds] = timeStr.split(':').map(Number);
      
      return new Date(year, month - 1, day, hours, minutes, seconds);
    } catch (error) {
      console.error(`   ❌ Error creating datetime from ${dateStr} ${timeStr}:`, error);
      return null;
    }
  }

  // SIMPLIFIED insertPunchRecord method
  static async insertPunchRecord(employeeId, punchTime, punchType, deviceName = 'Company Sync') {
    try {
      // Insert the new record
      const [result] = await db.execute(
        `INSERT INTO employee_attendance 
         (employee_id, punch_time, punch_type, device_name, created_at, updated_at) 
         VALUES (?, ?, ?, ?, NOW(), NOW())`,
        [employeeId, punchTime, punchType, deviceName]
      );
      
      return result.insertId;
    } catch (error) {
      // Handle duplicate entry error
      if (error.code === 'ER_DUP_ENTRY') {
        return null;
      }
      throw error;
    }
  }

  static async syncAttendanceFromCompany(biostarId, startDate, endDate) {
    try {
      console.log(`\n🔄 SYNCING: Biostar ID ${biostarId} | ${startDate} to ${endDate}`);

      // 1. Get employee from your database
      const employee = await this.getEmployeeByBiostarId(biostarId);
      if (!employee) {
        return {
          success: false,
          message: `Employee with biostar_id ${biostarId} not found`
        };
      }

      const employeeName = `${employee.first_name} ${employee.last_name}`;
      console.log(`   👤 Employee: ${employeeName} (ID: ${employee.employee_id})`);

      // 2. Get attendance from company database
      const companyAttendance = await this.getAttendanceFromCompanyDb(
        biostarId,
        startDate, 
        endDate
      );

      if (companyAttendance.length === 0) {
        console.log(`   ⚠️  No attendance records found in company database`);
        return {
          success: true,
          message: `No attendance records found`,
          data: {
            employee: employee,
            company_records: 0,
            stored_records: 0
          }
        };
      }

      // 3. Store in your MySQL database (with ADMIN_ADJUSTMENT priority by date)
      const storedCount = await this.storeAttendanceInMyDb(
        employee.employee_id, 
        companyAttendance
      );

      return {
        success: true,
        data: {
          employee: employee,
          company_records: companyAttendance.length,
          stored_records: storedCount
        }
      };

    } catch (error) {
      console.error("   ❌ Error syncing attendance:", error);
      throw error;
    }
  }

  static async getAttendanceFromYourDb(employeeId, startDate, endDate) {
    try {
      const [rows] = await db.execute(
        `SELECT * FROM employee_attendance 
         WHERE employee_id = ? 
           AND DATE(punch_time) BETWEEN ? AND ?
         ORDER BY punch_time`,
        [employeeId, startDate, endDate]
      );
      return rows;
    } catch (error) {
      throw error;
    }
  }

  // Calculate summary for your database data
  static calculateSummary(attendanceRecords) {
    const dailyData = this.processDailyAttendance(attendanceRecords);
    
    let totalWorkHours = 0;
    let presentDays = 0;
    let totalRecords = 0;

    dailyData.forEach(day => {
      totalRecords += day.punches.length;
      
      if (day.in_time && day.out_time && day.in_time !== day.out_time) {
        presentDays++;
        
        if (day.work_duration) {
          const [hours, minutes, seconds] = day.work_duration.split(':').map(Number);
          totalWorkHours += hours + (minutes / 60) + (seconds / 3600);
        }
      }
    });

    return {
      total_days: dailyData.length,
      present_days: presentDays,
      total_records: totalRecords,
      total_work_hours: parseFloat(totalWorkHours.toFixed(2)),
      average_work_hours: presentDays > 0 ? parseFloat((totalWorkHours / presentDays).toFixed(2)) : 0
    };
  }

  // Process daily attendance
  static processDailyAttendance(attendanceRecords) {
    const dailyData = {};
    
    attendanceRecords.forEach(record => {
      const date = record.punch_time.toISOString().split('T')[0];
      
      if (!dailyData[date]) {
        dailyData[date] = {
          date: date,
          punches: [],
          in_time: null,
          out_time: null,
          work_duration: null
        };
      }

      dailyData[date].punches.push({
        time: record.punch_time,
        type: record.punch_type,
        device: record.device_name
      });

      dailyData[date].punches.sort((a, b) => a.time - b.time);

      if (dailyData[date].punches.length > 0) {
        dailyData[date].in_time = dailyData[date].punches[0].time;
        dailyData[date].out_time = dailyData[date].punches[dailyData[date].punches.length - 1].time;
        
        if (dailyData[date].in_time && dailyData[date].out_time) {
          const diffMs = dailyData[date].out_time - dailyData[date].in_time;
          const diffHrs = Math.floor(diffMs / (1000 * 60 * 60));
          const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
          const diffSecs = Math.floor((diffMs % (1000 * 60)) / 1000);
          dailyData[date].work_duration = `${diffHrs.toString().padStart(2, '0')}:${diffMins.toString().padStart(2, '0')}:${diffSecs.toString().padStart(2, '0')}`;
        }
      }
    });

    return Object.values(dailyData);
  }
}

module.exports = EmployeeAttendance;