// salaryCalculationService.js - Updated with weekend/holiday assignment logic
const pool = require('../config/db');
const { 
  calculateWorkingHours, 
  checkLateArrival, 
  checkEarlyDeparture, 
  calculateLateMinutes,
  calculateDailyLateDeduction 
} = require('../utils/attendanceUtils');

/**
 * Check if date has weekend/holiday assignments
 */
async function hasDateAssignments(date) {
  try {
    const [assignments] = await pool.execute(
      `SELECT COUNT(*) as count FROM weekend_work_assignments WHERE date = ?`,
      [date]
    );
    return assignments[0].count > 0;
  } catch (error) {
    console.error('Error checking date assignments:', error);
    return false;
  }
}

/**
 * Get assigned employees for a date
 */
async function getAssignedEmployees(date) {
  try {
    const [assignments] = await pool.execute(
      `SELECT wwa.employee_id, wwa.eligible_for_wage, ep.full_name
       FROM weekend_work_assignments wwa
       JOIN employees e ON wwa.employee_id = e.employee_id
       JOIN employee_personal ep ON e.personal_id = ep.personal_id
       WHERE wwa.date = ? AND wwa.eligible_for_wage = 1`,
      [date]
    );
    
    return assignments.map(a => a.employee_id);
  } catch (error) {
    console.error('Error getting assigned employees:', error);
    return [];
  }
}

/**
 * Check if attendance has admin adjustment
 * Returns true if any punch has device_name = 'ADMIN_ADJUSTMENT'
 */
function hasAdminAdjustment(punches) {
  return punches.some(punch => 
    punch.device_name && punch.device_name === 'ADMIN_ADJUSTMENT'
  );
}

/**
 * Get all admin adjustments for a day
 */
function getAdminAdjustments(punches) {
  return punches.filter(punch => 
    punch.device_name && punch.device_name === 'ADMIN_ADJUSTMENT'
  );
}

/**
 * Get additional OT hours for an employee for a specific date
 * Uses the employee's specific OT rate from rates table
 */
async function getAdditionalOTHours(employeeId, date) {
  try {
    // First get employee's OT rate
    const employee = await getEmployeeWithRate(employeeId);
    const employeeOTRate = parseFloat(employee.ot_rate) || 0;

    const [otRecords] = await pool.execute(
      `SELECT additional_ot_hours, reason, status
       FROM employee_additional_ot 
       WHERE employee_id = ? AND ot_date = ? AND status = 'approved'`,
      [employeeId, date]
    );

    let totalAdditionalOTHours = 0;
    let additionalOTPay = 0;
    let otDetails = [];

    otRecords.forEach(record => {
      const hours = parseFloat(record.additional_ot_hours) || 0;
      totalAdditionalOTHours += hours;
      const payForRecord = hours * employeeOTRate;
      additionalOTPay += payForRecord;
      otDetails.push({
        hours: hours,
        rate: employeeOTRate,
        pay: payForRecord,
        reason: record.reason
      });
    });

    return {
      totalAdditionalOTHours: parseFloat(totalAdditionalOTHours.toFixed(2)),
      additionalOTPay: parseFloat(additionalOTPay.toFixed(2)),
      otDetails: otDetails,
      otRate: employeeOTRate
    };
  } catch (error) {
    console.error('Error getting additional OT hours:', error);
    return {
      totalAdditionalOTHours: 0,
      additionalOTPay: 0,
      otDetails: [],
      otRate: 0
    };
  }
}

/**
 * Get additional OT hours for a month
 */
async function getAdditionalOTHoursForMonth(employeeId, month) {
  try {
    // First get employee's OT rate
    const employee = await getEmployeeWithRate(employeeId);
    const employeeOTRate = parseFloat(employee.ot_rate) || 0;

    const [otRecords] = await pool.execute(
      `SELECT ot_date, additional_ot_hours, reason, status
       FROM employee_additional_ot 
       WHERE employee_id = ? 
       AND DATE_FORMAT(ot_date, '%Y-%m') = ? 
       AND status = 'approved'`,
      [employeeId, month]
    );

    let totalAdditionalOTHours = 0;
    let totalAdditionalOTPay = 0;
    let monthlyOTDetails = [];

    otRecords.forEach(record => {
      const hours = parseFloat(record.additional_ot_hours) || 0;
      totalAdditionalOTHours += hours;
      const payForRecord = hours * employeeOTRate;
      totalAdditionalOTPay += payForRecord;
      monthlyOTDetails.push({
        date: record.ot_date,
        hours: hours,
        rate: employeeOTRate,
        pay: payForRecord,
        reason: record.reason
      });
    });

    return {
      totalAdditionalOTHours: parseFloat(totalAdditionalOTHours.toFixed(2)),
      totalAdditionalOTPay: parseFloat(totalAdditionalOTPay.toFixed(2)),
      monthlyOTDetails: monthlyOTDetails,
      otRate: employeeOTRate
    };
  } catch (error) {
    console.error('Error getting additional OT hours for month:', error);
    return {
      totalAdditionalOTHours: 0,
      totalAdditionalOTPay: 0,
      monthlyOTDetails: [],
      otRate: 0
    };
  }
}

/**
 * Add additional OT hours for an employee
 */
async function addAdditionalOTHours(employeeId, date, hours, reason, approvedBy) {
  const connection = await pool.getConnection();
  
  try {
    await connection.beginTransaction();

    // Validate employee exists and get OT rate
    const employee = await getEmployeeWithRate(employeeId);
    const otRate = parseFloat(employee.ot_rate) || 0;

    // Insert additional OT record
    const [result] = await connection.execute(
      `INSERT INTO employee_additional_ot 
       (employee_id, ot_date, additional_ot_hours, reason, approved_by, status) 
       VALUES (?, ?, ?, ?, ?, 'approved')`,
      [employeeId, date, hours, reason, approvedBy]
    );

    await connection.commit();

    return {
      id: result.insertId,
      employeeId,
      employeeName: employee.full_name,
      date,
      hours: parseFloat(hours),
      rate: otRate,
      totalPay: parseFloat(hours) * otRate,
      reason,
      approvedBy
    };
  } catch (error) {
    await connection.rollback();
    console.error('Error adding additional OT hours:', error);
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Update additional OT hours record
 */
async function updateAdditionalOTHours(otId, hours, reason, approvedBy) {
  const connection = await pool.getConnection();
  
  try {
    await connection.beginTransaction();

    // Get existing record to calculate employee OT rate
    const [existingRecords] = await connection.execute(
      `SELECT eao.*, e.employee_id 
       FROM employee_additional_ot eao
       JOIN employees e ON eao.employee_id = e.employee_id
       WHERE eao.id = ?`,
      [otId]
    );

    if (existingRecords.length === 0) {
      throw new Error('Additional OT record not found');
    }

    const employee = await getEmployeeWithRate(existingRecords[0].employee_id);
    const otRate = parseFloat(employee.ot_rate) || 0;

    // Update the record
    await connection.execute(
      `UPDATE employee_additional_ot 
       SET additional_ot_hours = ?, reason = ?, approved_by = ?, updated_at = NOW()
       WHERE id = ?`,
      [hours, reason, approvedBy, otId]
    );

    await connection.commit();

    return {
      id: otId,
      employeeId: employee.employee_id,
      employeeName: employee.full_name,
      hours: parseFloat(hours),
      rate: otRate,
      totalPay: parseFloat(hours) * otRate,
      reason,
      approvedBy
    };
  } catch (error) {
    await connection.rollback();
    console.error('Error updating additional OT hours:', error);
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Check if date is a public holiday
 */
async function checkIfPublicHoliday(date) {
  try {
    const [holidays] = await pool.execute(
      'SELECT COUNT(*) as count FROM public_holidays WHERE holiday_date = ?',
      [date]
    );
    return holidays[0].count > 0;
  } catch (error) {
    console.error('Error checking holiday:', error);
    return false;
  }
}

/**
 * Check if a date is a weekday (Monday to Friday)
 */
function isWeekday(date) {
  const dayOfWeek = date.getDay(); // 0 = Sunday, 6 = Saturday
  return dayOfWeek >= 1 && dayOfWeek <= 5; // Monday to Friday
}

/**
 * Identify IN and OUT punches based on time patterns
 * Updated to handle admin adjustments
 */
function identifyInOutPunches(punches) {
  if (punches.length === 0) {
    return { 
      inPunch: null, 
      outPunch: null, 
      estimatedOut: false, 
      hasSameTimePunches: false,
      hasAdminAdjustment: false,
      adminAdjustments: []
    };
  }
  
  // Check for admin adjustments
  const adminAdjusted = hasAdminAdjustment(punches);
  const adminAdjustments = getAdminAdjustments(punches);
  
  // Sort punches by time
  punches.sort((a, b) => new Date(a.punch_time) - new Date(b.punch_time));
  
  // If only one punch, assume it's IN punch and estimate OUT punch
  if (punches.length === 1) {
    const inPunch = new Date(punches[0].punch_time);
    const outPunch = new Date(inPunch);
    outPunch.setHours(outPunch.getHours() + 9); // Assume 9 hours work day
    return { 
      inPunch, 
      outPunch, 
      estimatedOut: true, 
      hasSameTimePunches: false,
      hasAdminAdjustment: adminAdjusted,
      adminAdjustments: adminAdjustments
    };
  }
  
  // If multiple punches, first is IN, last is OUT
  const inPunch = new Date(punches[0].punch_time);
  const outPunch = new Date(punches[punches.length - 1].punch_time);
  
  // Check if IN and OUT punches have the same time (within 1 minute tolerance)
  const timeDiff = Math.abs(outPunch.getTime() - inPunch.getTime());
  const hasSameTimePunches = timeDiff < 60000; // 60,000 ms = 1 minute
  
  return { 
    inPunch, 
    outPunch, 
    estimatedOut: false, 
    hasSameTimePunches,
    hasAdminAdjustment: adminAdjusted,
    adminAdjustments: adminAdjustments
  };
}

/**
 * SIMPLIFIED version - No more complex employee_wage_history
 */
async function getEmployeeWithRate(employeeId, targetDate = null) {
  try {
    console.log(`🔍 Getting employee with rate for ID: ${employeeId} for date: ${targetDate}`);

    // ================= GET EMPLOYEE DETAILS =================
    const [employeeRows] = await pool.execute(
      `SELECT e.employee_id, e.gender, e.status, e.category as current_category, e.store_id as current_store_id,
              ep.full_name, ep.personal_id, ep.nic_number
       FROM employees e 
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id
       WHERE e.employee_id = ?`,
      [employeeId]
    );

    if (employeeRows.length === 0) {
      throw new Error(`Employee with ID ${employeeId} not found`);
    }

    const employee = employeeRows[0];

    // ================= EXTRACT YEAR FROM TARGET DATE =================
    let year = null;
    let salaryMonth = null;

    if (targetDate) {
      if (targetDate.length === 7) {
        // targetDate is YYYY-MM
        salaryMonth = targetDate;
        year = targetDate.split('-')[0];
      } else {
        // targetDate is YYYY-MM-DD
        salaryMonth = targetDate.slice(0, 7);
        year = targetDate.slice(0, 4);
      }
      console.log(`📅 Salary Month: ${salaryMonth}, Year: ${year}`);
    } else {
      // If no date provided, use current year
      const now = new Date();
      year = now.getFullYear().toString();
      console.log(`📅 Using current year: ${year}`);
    }

    // ================= CATEGORY LOGIC (keep as is) =================
    let employeeCategory = employee.current_category;
    let categorySource = 'current';
    if (salaryMonth) {
      const [historyRows] = await pool.execute(
        `SELECT category, effective_date
         FROM employee_category_history 
         WHERE employee_id = ?
         ORDER BY effective_date DESC
         LIMIT 1`,
        [employeeId]
      );

      if (historyRows.length > 0) {
        const historyCategory = historyRows[0].category;
        const changeMonth = new Date(historyRows[0].effective_date).toISOString().slice(0, 7);
        if (salaryMonth < changeMonth) {
          employeeCategory = historyCategory;
          categorySource = 'historical';
        }
      }
    }

    // ================= STORE LOGIC (keep as is) =================
    let employeeStoreId = employee.current_store_id;
    let storeSource = 'current';

    if (salaryMonth) {
      const [storeHistoryRows] = await pool.execute(
        `SELECT store_id, effective_date
         FROM employee_store_history
         WHERE employee_id = ?
         ORDER BY effective_date DESC
         LIMIT 1`,
        [employeeId]
      );

      if (storeHistoryRows.length > 0) {
        const historyStoreId = storeHistoryRows[0].store_id;
        const historyEffectiveDate = storeHistoryRows[0].effective_date;
        const historyEffectiveMonth = new Date(historyEffectiveDate).toISOString().slice(0, 7);
        
        if (salaryMonth < historyEffectiveMonth) {
          employeeStoreId = historyStoreId;
          storeSource = 'historical';
        } else {
          employeeStoreId = employee.current_store_id;
          storeSource = 'current';
        }
      }
    }

    // Assign final values
    employee.category = employeeCategory;
    employee.store_id = employeeStoreId;
    employee.category_source = categorySource;
    employee.store_source = storeSource;

    // ================= STORE DETAILS =================
    if (employee.store_id) {
      const [storeDetails] = await pool.execute(
        `SELECT store_code, store_name FROM stores WHERE store_id = ?`,
        [employee.store_id]
      );
      if (storeDetails.length > 0) {
        employee.store_code = storeDetails[0].store_code;
        employee.store_name = storeDetails[0].store_name;
      }
    }

    // ================= RATE LOGIC - USING YEAR =================
    // First try to get rate for the specific year
    const [rateRows] = await pool.execute(
      `SELECT r.rate_id, r.daily_wage, r.ot_rate, r.work_type, r.year
       FROM rates r
       WHERE r.store_id = ? AND r.gender = ? AND r.category = ? AND r.year = ?
       LIMIT 1`,
      [employee.store_id, employee.gender, employee.category, year]
    );

    if (rateRows.length > 0) {
      employee.daily_wage = rateRows[0].daily_wage;
      employee.ot_rate = rateRows[0].ot_rate;
      employee.work_type = rateRows[0].work_type;
      employee.rate_id = rateRows[0].rate_id;
      employee.rate_year = rateRows[0].year;
      employee.rate_source = 'year_specific';
      
      console.log(`✅ Found rate for year ${year}: daily=${employee.daily_wage}, OT=${employee.ot_rate}`);
    } else {
      // Fallback: Try to get any rate (maybe from previous year)
      console.log(`⚠️ No rate found for year ${year}, trying any available rate`);
      
      const [fallbackRates] = await pool.execute(
        `SELECT r.rate_id, r.daily_wage, r.ot_rate, r.work_type, r.year
         FROM rates r
         WHERE r.store_id = ? AND r.gender = ? AND r.category = ?
         ORDER BY r.year DESC
         LIMIT 1`,
        [employee.store_id, employee.gender, employee.category]
      );
      
      if (fallbackRates.length > 0) {
        employee.daily_wage = fallbackRates[0].daily_wage;
        employee.ot_rate = fallbackRates[0].ot_rate;
        employee.work_type = fallbackRates[0].work_type;
        employee.rate_id = fallbackRates[0].rate_id;
        employee.rate_year = fallbackRates[0].year;
        employee.rate_source = 'fallback';
        
        console.log(`⚠️ Using fallback rate from year ${employee.rate_year}: daily=${employee.daily_wage}`);
      } else {
        throw new Error(`No rate found for store: ${employee.store_id}, gender: ${employee.gender}, category: ${employee.category}`);
      }
    }

    return employee;

  } catch (error) {
    console.error('❌ Error getting employee with rate:', error);
    throw error;
  }
}
/**
 * =====================================================================
 * NEW LOGIC: Check if working hours are less than 4 hours
 * Returns true if working hours < 4 (should be marked as absent)
 * =====================================================================
 */
function shouldBeMarkedAsAbsent(workingHours) {
  return workingHours < 4;
}

/**
 * Calculate daily wage for an employee with overtime and daily late deduction
 * Updated to handle weekend/holiday assignment logic AND less than 4 hours = absent
 */
async function calculateDailyWage(employeeId, date) {
  try {
    console.log(`Calculating daily wage for employee ${employeeId} on ${date}`);
    
    // Pass the date to get historical wage rate
    const employee = await getEmployeeWithRate(employeeId, date);

    const dailyWage = parseFloat(employee.daily_wage);
    const otRate = parseFloat(employee.ot_rate);
    const employeeName = employee.full_name || 'Unknown Employee';
    const nicNumber = employee.nic_number || 'N/A';

    console.log(`Employee: ${employeeName}, Daily Wage: ${dailyWage}, OT Rate: ${otRate}, Rate Source: ${employee.rate_source}`);

    // Check day type (Weekend/Holiday/Weekday)
    const dateObj = new Date(date);
    const dayOfWeek = dateObj.getDay(); // 0 = Sunday, 6 = Saturday
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isHoliday = await checkIfPublicHoliday(date);
    
    let dayType = 'Weekday';
    if (isHoliday) {
      dayType = 'Holiday';
    } else if (isWeekend) {
      dayType = 'Weekend';
    }

    // ========== NEW WEEKEND/HOLIDAY ASSIGNMENT LOGIC ==========
    if (isHoliday || isWeekend) {
      // Check if this date has assignments
      const hasAssignments = await hasDateAssignments(date);
      
      if (hasAssignments) {
        // Get assigned employees for this date
        const assignedEmployees = await getAssignedEmployees(date);
        
        // Check if this employee is in the assignment list
        const isAssigned = assignedEmployees.includes(employeeId);
        
        if (!isAssigned) {
          // Employee is NOT assigned for this weekend/holiday, return no pay
          return {
            employeeId,
            employeeName,
            nicNumber,
            personalId: employee.personal_id,
            storeCode: employee.store_code,
            storeName: employee.store_name,
            category: employee.category,
            gender: employee.gender,
            date,
            status: 'Not assigned',
            workingHours: 0,
            isLate: false,
            isEarlyDeparture: false,
            isHalfDay: false,
            dailyWage,
            baseWage: 0,
            overtimeHours: 0,
            overtimePay: 0,
            lateDeduction: 0,
            netWage: 0,
            details: `Not assigned to work on this ${dayType}`,
            estimatedOut: false,
            lateMinutes: 0,
            arrivalTime: 'N/A',
            departureTime: 'N/A',
            punchCount: 0,
            dayType: dayType,
            rateSource: employee.rate_source || 'current',
            hasAdminAdjustment: false,
            adminAdjustments: [],
            attendanceType: 'Not Assigned',
            hasAssignments: true,
            isAssigned: false
          };
        } else {
          console.log(`✅ Employee ${employeeName} is assigned to work on this ${dayType}`);
        }
      } else {
        console.log(`ℹ️ No assignments exist for this ${dayType}, processing all employees`);
      }
    }
    // ========== END OF NEW LOGIC ==========

    // Get attendance records for the day
    const [attendanceRows] = await pool.execute(
      `SELECT * FROM employee_attendance 
       WHERE employee_id = ? AND DATE(punch_time) = ? 
       ORDER BY punch_time`,
      [employeeId, date]
    );

    console.log(`Attendance records found: ${attendanceRows.length}`);
    
    // Check for admin adjustments
    const hasAdminAdj = hasAdminAdjustment(attendanceRows);
    const adminAdjustments = getAdminAdjustments(attendanceRows);

    if (attendanceRows.length === 0) {
      return {
        employeeId,
        employeeName,
        nicNumber,
        personalId: employee.personal_id,
        storeCode: employee.store_code,
        storeName: employee.store_name,
        category: employee.category,
        gender: employee.gender,
        date,
        status: 'No records',
        workingHours: 0,
        isLate: false,
        isEarlyDeparture: false,
        isHalfDay: false,
        dailyWage,
        baseWage: 0,
        overtimeHours: 0,
        overtimePay: 0,
        lateDeduction: 0,
        netWage: 0,
        details: 'No attendance records found for this date',
        estimatedOut: false,
        lateMinutes: 0,
        arrivalTime: 'N/A',
        departureTime: 'N/A',
        punchCount: 0,
        dayType: dayType,
        rateSource: employee.rate_source || 'current',
        hasAdminAdjustment: false,
        adminAdjustments: [],
        attendanceType: 'No Records'
      };
    }

    // Identify IN and OUT punches
    const { 
      inPunch, 
      outPunch, 
      estimatedOut, 
      hasSameTimePunches,
      hasAdminAdjustment: hasAdj,
      adminAdjustments: adjList 
    } = identifyInOutPunches(attendanceRows);
    
    // Determine attendance type for frontend display
    let attendanceType = 'A'; // Default: Auto/Automatic
    if (hasAdj) {
      attendanceType = 'M'; // M for Manual/Admin Adjustment
    }
    
    // ========== NEW CHECK FOR SAME TIME PUNCHES ==========
    if (hasSameTimePunches) {
      return {
        employeeId,
        employeeName,
        nicNumber,
        personalId: employee.personal_id,
        storeCode: employee.store_code,
        storeName: employee.store_name,
        category: employee.category,
        gender: employee.gender,
        date,
        status: 'Invalid records',
        workingHours: 0,
        isLate: false,
        isEarlyDeparture: false,
        isHalfDay: false,
        dailyWage,
        baseWage: 0,
        overtimeHours: 0,
        overtimePay: 0,
        lateDeduction: 0,
        netWage: 0,
        details: 'IN and OUT punches have same time',
        estimatedOut: false,
        lateMinutes: 0,
        arrivalTime: inPunch ? inPunch.toTimeString().split(' ')[0] : 'N/A',
        departureTime: outPunch ? outPunch.toTimeString().split(' ')[0] : 'N/A',
        punchCount: attendanceRows.length,
        dayType: dayType,
        rateSource: employee.rate_source || 'current',
        hasAdminAdjustment: hasAdj,
        adminAdjustments: adjList,
        attendanceType: attendanceType
      };
    }
    
    if (!inPunch) {
      return {
        employeeId,
        employeeName,
        nicNumber,
        personalId: employee.personal_id,
        storeCode: employee.store_code,
        storeName: employee.store_name,
        category: employee.category,
        gender: employee.gender,
        date,
        status: 'Incomplete records',
        workingHours: 0,
        isLate: false,
        isEarlyDeparture: false,
        isHalfDay: false,
        dailyWage,
        baseWage: 0,
        overtimeHours: 0,
        overtimePay: 0,
        lateDeduction: 0,
        netWage: 0,
        details: 'No valid IN punch found',
        estimatedOut: false,
        lateMinutes: 0,
        arrivalTime: 'N/A',
        departureTime: 'N/A',
        punchCount: attendanceRows.length,
        dayType: dayType,
        rateSource: employee.rate_source || 'current',
        hasAdminAdjustment: hasAdj,
        adminAdjustments: adjList,
        attendanceType: attendanceType
      };
    }
    
    // Check if late arrival and calculate late minutes
    const isLate = checkLateArrival(inPunch);
    const lateMinutes = isLate ? calculateLateMinutes(inPunch) : 0;
    
    // Check if early departure (only if we have actual OUT punch)
    const isEarlyDeparture = outPunch && !estimatedOut ? checkEarlyDeparture(outPunch) : false;
    
    // Calculate working hours
    const workingHours = outPunch ? calculateWorkingHours(inPunch, outPunch) : 0;
    
    // =====================================================================
    // NEW LOGIC: Check if working hours are less than 4 hours
    // =====================================================================
    if (shouldBeMarkedAsAbsent(workingHours)) {
      return {
        employeeId,
        employeeName,
        nicNumber,
        personalId: employee.personal_id,
        storeCode: employee.store_code,
        storeName: employee.store_name,
        category: employee.category,
        gender: employee.gender,
        date,
        status: 'Absent (Less than 4 hours)',
        workingHours: parseFloat(workingHours.toFixed(2)),
        isLate,
        lateMinutes,
        isEarlyDeparture,
        isHalfDay: false,
        arrivalTime: inPunch.toTimeString().split(' ')[0],
        departureTime: outPunch ? outPunch.toTimeString().split(' ')[0] : 'N/A',
        dailyWage,
        baseWage: 0,  // No base wage for absent days
        overtimeHours: 0,
        overtimePay: 0,
        lateDeduction: 0,
        netWage: 0,
        estimatedOut,
        punchCount: attendanceRows.length,
        otRate,
        dayType,
        rateSource: employee.rate_source || 'current',
        hasAdminAdjustment: hasAdj,
        adminAdjustments: adjList,
        attendanceType: attendanceType,
        details: `Working hours (${workingHours.toFixed(2)}) less than 4 hours, marked as absent`
      };
    }
    
    // ========== UPDATED HALF DAY LOGIC ==========
    // Determine if it's a half day (priority to hours worked over arrival time)
    const arrivalTime = inPunch.getHours() + (inPunch.getMinutes() / 60);
    let isHalfDay = false;
    
    if (outPunch && !estimatedOut) {
      const departureTime = outPunch.getHours() + (outPunch.getMinutes() / 60);
      
      // NEW LOGIC: If employee works 9+ hours, it's FULL DAY regardless of arrival time
      if (workingHours >= 9) {
        isHalfDay = false; // Full day - worked required hours
      } else {
        // Only check half day conditions if worked less than 9 hours
        // isHalfDay = arrivalTime > 10 || departureTime < 15 || workingHours < 6;
      }
    } else {
      // If no OUT punch or estimated OUT
      if (workingHours >= 9) {
        isHalfDay = false; // Full day based on estimated hours
      } else {
        // isHalfDay = arrivalTime > 10; // Half day if arrived after 10 AM and insufficient hours
      }
    }
    // ========== END OF UPDATED LOGIC ==========
    
    let baseWage = 0;
    let overtimeHours = 0;
    let overtimePay = 0;
    let lateDeduction = 0;
    
    if (isHoliday) {
      // HOLIDAY: All hours paid at OT rate
      overtimeHours = workingHours;
      overtimePay = overtimeHours * otRate;
    } 
    else if (isWeekend) {
      // WEEKEND: 5 hours regular pay + extra hours OT
      const hourlyRate = dailyWage / 9;
      baseWage = Math.min(workingHours, 5) * hourlyRate;
      
      if (workingHours > 5) {
        overtimeHours = workingHours - 5;
        overtimePay = overtimeHours * otRate;
      }
    } 
    else {
      // REGULAR WEEKDAY: Updated logic
      baseWage = isHalfDay ? dailyWage * 0.5 : dailyWage;
      
      // Overtime ONLY if working hours > 9
      if (workingHours > 9) {
        overtimeHours = workingHours - 9;
        overtimePay = overtimeHours * otRate;
      }
      
      // Late deduction ONLY for working less than 9 hours
      lateDeduction = calculateDailyLateDeduction(workingHours, lateMinutes, dailyWage);
    }
    
    // Net wage calculation
    const netWage = baseWage + overtimePay - lateDeduction;

    // Determine status
    let status = 'Full Day';
    if (estimatedOut) {
      status = 'Estimated (No OUT punch)';
    } else if (isHalfDay) {
      status = 'Half Day';
    }
    
    // If admin adjusted, add to status
    if (hasAdj) {
      status += ' (Admin Adjusted)';
    }

    const result = {
      employeeId,
      employeeName,
      nicNumber,
      personalId: employee.personal_id,
      storeCode: employee.store_code,
      storeName: employee.store_name,
      category: employee.category,
      gender: employee.gender,
      date,
      status: status,
      workingHours: parseFloat(workingHours.toFixed(2)),
      isLate,
      lateMinutes,
      isEarlyDeparture,
      isHalfDay,
      arrivalTime: inPunch.toTimeString().split(' ')[0],
      departureTime: outPunch ? outPunch.toTimeString().split(' ')[0] : 'N/A',
      dailyWage,
      baseWage: parseFloat(baseWage.toFixed(2)),
      overtimeHours: parseFloat(overtimeHours.toFixed(2)),
      overtimePay: parseFloat(overtimePay.toFixed(2)),
      lateDeduction: parseFloat(lateDeduction.toFixed(2)),
      netWage: parseFloat(netWage.toFixed(2)),
      estimatedOut,
      punchCount: attendanceRows.length,
      otRate,
      dayType,
      rateSource: employee.rate_source || 'current',
      hasAdminAdjustment: hasAdj,
      adminAdjustments: adjList,
      attendanceType: attendanceType
    };

    console.log('Daily wage calculation result:', result);
    return result;
  } catch (error) {
    console.error('Error calculating daily wage:', error);
    return {
      employeeId,
      employeeName: 'Error',
      nicNumber: 'N/A',
      date,
      status: 'Error',
      error: error.message,
      workingHours: 0,
      isLate: false,
      lateMinutes: 0,
      isEarlyDeparture: false,
      isHalfDay: false,
      dailyWage: 0,
      baseWage: 0,
      overtimeHours: 0,
      overtimePay: 0,
      lateDeduction: 0,
      netWage: 0,
      estimatedOut: false,
      arrivalTime: 'N/A',
      departureTime: 'N/A',
      punchCount: 0,
      dayType: 'Weekday',
      rateSource: 'error',
      hasAdminAdjustment: false,
      adminAdjustments: [],
      attendanceType: 'E'
    };
  }
}

/**
 * OPTIMIZED: Calculate daily wage from in-memory data (no DB queries)
 * Updated to handle weekend/holiday assignment logic AND less than 4 hours = absent
 */
async function calculateDailyWageFromData(employeeId, date, attendanceData, employee) {
  try {
    const dailyWage = parseFloat(employee.daily_wage);
    const otRate = parseFloat(employee.ot_rate);
    const employeeName = employee.full_name || 'Unknown Employee';
    const nicNumber = employee.nic_number || 'N/A';

    // Check day type
    const dateObj = new Date(date);
    const dayOfWeek = dateObj.getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    
    // Check holiday from pre-loaded data or cache
    const isHoliday = await checkIfPublicHoliday(date);
    
    let dayType = 'Weekday';
    if (isHoliday) dayType = 'Holiday';
    else if (isWeekend) dayType = 'Weekend';

    // ========== NEW WEEKEND/HOLIDAY ASSIGNMENT LOGIC ==========
    if (isHoliday || isWeekend) {
      // Check if this date has assignments
      const hasAssignments = await hasDateAssignments(date);
      
      if (hasAssignments) {
        // Get assigned employees for this date
        const assignedEmployees = await getAssignedEmployees(date);
        
        // Check if this employee is in the assignment list
        const isAssigned = assignedEmployees.includes(employeeId);
        
        if (!isAssigned) {
          // Employee is NOT assigned for this weekend/holiday, return no pay
          return {
            employeeId,
            employeeName,
            nicNumber,
            personalId: employee.personal_id,
            storeCode: employee.store_code,
            storeName: employee.store_name,
            category: employee.category,
            gender: employee.gender,
            date,
            status: 'Not assigned',
            workingHours: 0,
            isLate: false,
            isEarlyDeparture: false,
            isHalfDay: false,
            dailyWage,
            baseWage: 0,
            overtimeHours: 0,
            overtimePay: 0,
            lateDeduction: 0,
            netWage: 0,
            details: `Not assigned to work on this ${dayType}`,
            estimatedOut: false,
            lateMinutes: 0,
            arrivalTime: 'N/A',
            departureTime: 'N/A',
            punchCount: 0,
            dayType: dayType,
            rateSource: employee.rate_source || 'current',
            hasAdminAdjustment: false,
            adminAdjustments: [],
            attendanceType: 'Not Assigned',
            hasAssignments: true,
            isAssigned: false
          };
        } else {
          console.log(`✅ Employee ${employeeName} is assigned to work on this ${dayType}`);
        }
      } else {
        console.log(`ℹ️ No assignments exist for this ${dayType}, processing all employees`);
      }
    }
    // ========== END OF NEW LOGIC ==========

    if (!attendanceData || attendanceData.length === 0) {
      const result = createEmptyDailyWage(employee, date, dailyWage, dayType);
      result.attendanceType = 'No Records';
      return result;
    }

    // Check for admin adjustments
    const hasAdminAdj = hasAdminAdjustment(attendanceData);
    const adminAdjustments = getAdminAdjustments(attendanceData);
    
    // Determine attendance type
    let attendanceType = 'A'; // Auto
    if (hasAdminAdj) {
      attendanceType = 'M'; // Manual
    }

    // Identify punches from in-memory data
    const { 
      inPunch, 
      outPunch, 
      estimatedOut, 
      hasSameTimePunches,
      hasAdminAdjustment: hasAdj,
      adminAdjustments: adjList 
    } = identifyInOutPunches(attendanceData);
    
    if (hasSameTimePunches) {
      const result = createInvalidDailyWage(employee, date, dailyWage, inPunch, outPunch, attendanceData.length, dayType);
      result.hasAdminAdjustment = hasAdj;
      result.adminAdjustments = adjList;
      result.attendanceType = attendanceType;
      return result;
    }
    
    if (!inPunch) {
      const result = createIncompleteDailyWage(employee, date, dailyWage, attendanceData.length, dayType);
      result.hasAdminAdjustment = hasAdj;
      result.adminAdjustments = adjList;
      result.attendanceType = attendanceType;
      return result;
    }
    
    // Calculate from in-memory data
    const isLate = checkLateArrival(inPunch);
    const lateMinutes = isLate ? calculateLateMinutes(inPunch) : 0;
    const isEarlyDeparture = outPunch && !estimatedOut ? checkEarlyDeparture(outPunch) : false;
    
    // Store both raw and rounded working hours
    const workingHoursRaw = outPunch ? calculateWorkingHours(inPunch, outPunch) : 0;
    const workingHours = parseFloat(workingHoursRaw.toFixed(2));
    
    // =====================================================================
    // NEW LOGIC: Check if working hours are less than 4 hours
    // =====================================================================
    if (shouldBeMarkedAsAbsent(workingHours)) {
      return {
        employeeId,
        employeeName,
        nicNumber,
        personalId: employee.personal_id,
        storeCode: employee.store_code,
        storeName: employee.store_name,
        category: employee.category,
        gender: employee.gender,
        date,
        status: 'Absent (Less than 4 hours)',
        workingHours: workingHours,
        isLate,
        lateMinutes,
        isEarlyDeparture,
        isHalfDay: false,
        arrivalTime: inPunch.toTimeString().split(' ')[0],
        departureTime: outPunch ? outPunch.toTimeString().split(' ')[0] : 'N/A',
        dailyWage,
        baseWage: 0,  // No base wage for absent days
        overtimeHours: 0,
        overtimePay: 0,
        lateDeduction: 0,
        netWage: 0,
        estimatedOut,
        punchCount: attendanceData.length,
        otRate,
        dayType,
        rateSource: employee.rate_source || 'current',
        hasAdminAdjustment: hasAdj,
        adminAdjustments: adjList,
        attendanceType: attendanceType,
        details: `Working hours (${workingHours.toFixed(2)}) less than 4 hours, marked as absent`
      };
    }
    
    let isHalfDay = false;
    if (outPunch && !estimatedOut) {
      const departureTime = outPunch.getHours() + (outPunch.getMinutes() / 60);
      if (workingHours >= 9) isHalfDay = false;
    } else {
      if (workingHours >= 9) isHalfDay = false;
    }
    
    let baseWage = 0, overtimeHours = 0, overtimePay = 0, lateDeduction = 0;
    
    if (isHoliday) {
      // Use workingHoursRaw for calculation
      overtimeHours = parseFloat(workingHoursRaw.toFixed(2));
      overtimePay = parseFloat((overtimeHours * otRate).toFixed(2));
    } else if (isWeekend) {
      const hourlyRate = dailyWage / 9;
      baseWage = Math.min(workingHours, 5) * hourlyRate;
      if (workingHoursRaw > 5) {
        // Use workingHoursRaw for calculation
        const overtimeHoursRaw = workingHoursRaw - 5;
        overtimeHours = parseFloat(overtimeHoursRaw.toFixed(2));
        overtimePay = parseFloat((overtimeHours * otRate).toFixed(2));
      }
    } else {
      baseWage = isHalfDay ? parseFloat((dailyWage * 0.5).toFixed(2)) : dailyWage;
      if (workingHoursRaw > 9) {
        // Use workingHoursRaw for calculation
        const overtimeHoursRaw = workingHoursRaw - 9;
        overtimeHours = parseFloat(overtimeHoursRaw.toFixed(2));
        overtimePay = parseFloat((overtimeHours * otRate).toFixed(2));
      }
      lateDeduction = calculateDailyLateDeduction(workingHours, lateMinutes, dailyWage);
    }
    
    const netWage = parseFloat((baseWage + overtimePay - lateDeduction).toFixed(2));
    
    // Determine status
    let status = 'Full Day';
    if (estimatedOut) {
      status = 'Estimated (No OUT punch)';
    } else if (isHalfDay) {
      status = 'Half Day';
    }
    
    // If admin adjusted, add to status
    if (hasAdj) {
      status += ' (Admin Adjusted)';
    }

    return {
      employeeId, employeeName, nicNumber,
      personalId: employee.personal_id, storeCode: employee.store_code, storeName: employee.store_name,
      category: employee.category, gender: employee.gender, date,
      status: status,
      workingHours: workingHours, isLate, lateMinutes, isEarlyDeparture, isHalfDay,
      arrivalTime: inPunch.toTimeString().split(' ')[0],
      departureTime: outPunch ? outPunch.toTimeString().split(' ')[0] : 'N/A',
      dailyWage, baseWage: parseFloat(baseWage.toFixed(2)), overtimeHours: overtimeHours,
      overtimePay: overtimePay, lateDeduction: parseFloat(lateDeduction.toFixed(2)),
      netWage: netWage, estimatedOut, punchCount: attendanceData.length, otRate, dayType,
      rateSource: employee.rate_source || 'current',
      hasAdminAdjustment: hasAdj,
      adminAdjustments: adjList,
      attendanceType: attendanceType
    };
  } catch (error) {
    console.error(`Error in calculateDailyWageFromData for ${date}:`, error);
    return createErrorDailyWage(employeeId, date, error.message);
  }
}

// Helper functions for daily wage creation
function createEmptyDailyWage(employee, date, dailyWage, dayType) {
  return {
    employeeId: employee.employee_id, employeeName: employee.full_name, nicNumber: employee.nic_number,
    personalId: employee.personal_id, storeCode: employee.store_code, storeName: employee.store_name,
    category: employee.category, gender: employee.gender, date, status: 'No records', workingHours: 0,
    isLate: false, isEarlyDeparture: false, isHalfDay: false, dailyWage, baseWage: 0, overtimeHours: 0,
    overtimePay: 0, lateDeduction: 0, netWage: 0, details: 'No attendance records found', estimatedOut: false,
    lateMinutes: 0, arrivalTime: 'N/A', departureTime: 'N/A', punchCount: 0, dayType,
    rateSource: employee.rate_source || 'current',
    hasAdminAdjustment: false,
    adminAdjustments: [],
    attendanceType: 'No Records'
  };
}

function createInvalidDailyWage(employee, date, dailyWage, inPunch, outPunch, punchCount, dayType) {
  return {
    employeeId: employee.employee_id, employeeName: employee.full_name, nicNumber: employee.nic_number,
    personalId: employee.personal_id, storeCode: employee.store_code, storeName: employee.store_name,
    category: employee.category, gender: employee.gender, date, status: 'Invalid records', workingHours: 0,
    isLate: false, isEarlyDeparture: false, isHalfDay: false, dailyWage, baseWage: 0, overtimeHours: 0,
    overtimePay: 0, lateDeduction: 0, netWage: 0, details: 'IN and OUT punches have same time', estimatedOut: false,
    lateMinutes: 0, arrivalTime: inPunch ? inPunch.toTimeString().split(' ')[0] : 'N/A',
    departureTime: outPunch ? outPunch.toTimeString().split(' ')[0] : 'N/A', punchCount, dayType,
    rateSource: employee.rate_source || 'current',
    hasAdminAdjustment: false,
    adminAdjustments: [],
    attendanceType: 'Invalid'
  };
}

function createIncompleteDailyWage(employee, date, dailyWage, punchCount, dayType) {
  return {
    employeeId: employee.employee_id, employeeName: employee.full_name, nicNumber: employee.nic_number,
    personalId: employee.personal_id, storeCode: employee.store_code, storeName: employee.store_name,
    category: employee.category, gender: employee.gender, date, status: 'Incomplete records', workingHours: 0,
    isLate: false, isEarlyDeparture: false, isHalfDay: false, dailyWage, baseWage: 0, overtimeHours: 0,
    overtimePay: 0, lateDeduction: 0, netWage: 0, details: 'No valid IN punch found', estimatedOut: false,
    lateMinutes: 0, arrivalTime: 'N/A', departureTime: 'N/A', punchCount, dayType,
    rateSource: employee.rate_source || 'current',
    hasAdminAdjustment: false,
    adminAdjustments: [],
    attendanceType: 'Incomplete'
  };
}

function createErrorDailyWage(employeeId, date, errorMessage) {
  return {
    employeeId, employeeName: 'Error', nicNumber: 'N/A', date, status: 'Error', error: errorMessage,
    workingHours: 0, isLate: false, lateMinutes: 0, isEarlyDeparture: false, isHalfDay: false,
    dailyWage: 0, baseWage: 0, overtimeHours: 0, overtimePay: 0, lateDeduction: 0, netWage: 0,
    estimatedOut: false, arrivalTime: 'N/A', departureTime: 'N/A', punchCount: 0, dayType: 'Weekday',
    rateSource: 'error',
    hasAdminAdjustment: false,
    adminAdjustments: [],
    attendanceType: 'E'
  };
}

/**
 * Calculate monthly salary for an employee (sum of daily wages)
 * Updated to handle weekend/holiday assignment logic AND less than 4 hours = absent
 */
async function calculateMonthlySalary(employeeId, month) {
  try {
    console.time(`MonthlySalary-${employeeId}-${month}`);
    
    // Get employee data once
    const employee = await getEmployeeWithRate(employeeId, month);
    const dailyWage = parseFloat(employee.daily_wage);
    const otRate = parseFloat(employee.ot_rate);
    const employeeName = employee.full_name || 'Unknown Employee';
    const nicNumber = employee.nic_number || 'N/A';

    console.log(`Employee: ${employeeName}, Daily Wage: ${dailyWage}, OT Rate: ${otRate}`);

    // Calculate month dates
    const [year, monthNum] = month.split('-');
    const yearInt = parseInt(year);
    const monthInt = parseInt(monthNum) - 1;
    const startDate = new Date(yearInt, monthInt, 1);
    const endDate = new Date(yearInt, monthInt + 1, 0);
    const totalDaysInMonth = endDate.getDate();

    console.log(`Processing ${totalDaysInMonth} days for month ${month}`);

    // Get ALL attendance records for the month in ONE query
    const [attendanceRows] = await pool.execute(
      `SELECT * FROM employee_attendance 
       WHERE employee_id = ? 
       AND YEAR(punch_time) = ? 
       AND MONTH(punch_time) = ?
       ORDER BY punch_time`,
      [employeeId, yearInt, monthInt + 1]
    );

    console.log(`Found ${attendanceRows.length} attendance records for the month`);

    // Group attendance by date in memory
    const attendanceByDate = {};
    attendanceRows.forEach(record => {
      const date = record.punch_time.toISOString().split('T')[0];
      if (!attendanceByDate[date]) {
        attendanceByDate[date] = [];
      }
      attendanceByDate[date].push(record);
    });

    // Get ALL holidays for the month in ONE query
    const [holidays] = await pool.execute(
      `SELECT holiday_date FROM public_holidays 
       WHERE YEAR(holiday_date) = ? AND MONTH(holiday_date) = ?`,
      [yearInt, monthInt + 1]
    );
    
    // Use local date formatting to avoid timezone issues
    const holidayDates = new Set(holidays.map(h => {
      const date = new Date(h.holiday_date);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    }));

    console.log(`Found ${holidays.length} holidays:`, Array.from(holidayDates));

    // Initialize counters
    const weekdayStats = {
      workDays: 0, presentDays: 0, halfDays: 0, lateDays: 0, absentDays: 0,
      totalOvertimeHours: 0, totalBaseWage: 0, totalOvertimePay: 0, 
      totalLateDeduction: 0, totalLateMinutes: 0, lateDetails: [],
      adminAdjustedDays: 0
    };

    const weekendStats = {
      workDays: 0, presentDays: 0, totalOvertimeHours: 0, 
      totalBaseWage: 0, totalOvertimePay: 0, totalLateMinutes: 0,
      adminAdjustedDays: 0
    };

    const holidayStats = {
      workDays: 0, presentDays: 0, totalOvertimeHours: 0, 
      totalBaseWage: 0, totalOvertimePay: 0, totalLateMinutes: 0,
      adminAdjustedDays: 0
    };

    let daysWithEstimatedOut = 0;
    let daysWithNoRecords = 0;
    let daysWithIncompleteRecords = 0;
    let daysWithLessThan4Hours = 0; // NEW: Counter for days with less than 4 hours
    let dailyBreakdown = [];

    // Process all days without individual DB queries
    for (let dayOfMonth = 1; dayOfMonth <= totalDaysInMonth; dayOfMonth++) {
      const dateStr = `${year}-${String(monthInt + 1).padStart(2, '0')}-${String(dayOfMonth).padStart(2, '0')}`;
      const currentDate = new Date(yearInt, monthInt, dayOfMonth);
      
      // Check day type (in memory - no DB queries)
      const isCurrentWeekday = isWeekday(currentDate);
      const isHoliday = holidayDates.has(dateStr);
      
      let dayType = 'Weekday';
      if (isHoliday) {
        dayType = 'Holiday';
        holidayStats.workDays++;
        console.log(`Day ${dateStr} identified as Holiday`);
      } else if (!isCurrentWeekday) {
        dayType = 'Weekend';
        weekendStats.workDays++;
      } else {
        weekdayStats.workDays++;
      }

      try {
        // Calculate daily wage from in-memory data
        const dailyWageData = await calculateDailyWageFromData(
          employeeId, dateStr, attendanceByDate[dateStr] || [], employee
        );
        
        dailyBreakdown.push(dailyWageData);
        
        if (dailyWageData.status === 'Not assigned') {
          // Skip counting for not assigned days
          console.log(`Employee not assigned for ${dateStr} (${dayType})`);
        } 
        else if (dailyWageData.status === 'Absent (Less than 4 hours)') {
          // NEW: Handle days with less than 4 hours
          if (dayType === 'Weekday') {
            weekdayStats.absentDays++;
            daysWithLessThan4Hours++;
          }
          console.log(`Employee worked less than 4 hours on ${dateStr} (${dailyWageData.workingHours} hours), marked as absent`);
        }
        else if (dailyWageData.status === 'No records') {
          if (dayType === 'Weekday') weekdayStats.absentDays++;
          daysWithNoRecords++;
        } else if (dailyWageData.status === 'Incomplete records') {
          if (dayType === 'Weekday') weekdayStats.absentDays++;
          daysWithIncompleteRecords++;
        } else {
          // Increment admin adjusted days counter if applicable
          if (dailyWageData.hasAdminAdjustment) {
            switch(dayType) {
              case 'Weekday':
                weekdayStats.adminAdjustedDays++;
                break;
              case 'Weekend':
                weekendStats.adminAdjustedDays++;
                break;
              case 'Holiday':
                holidayStats.adminAdjustedDays++;
                break;
            }
          }
          
          // Process based on day type
          switch (dayType) {
            case 'Weekday':
              if (dailyWageData.isHalfDay) weekdayStats.halfDays++;
              else if (dailyWageData.baseWage > 0) weekdayStats.presentDays++;
              
              if (dailyWageData.isLate) {
                weekdayStats.lateDays++;
                weekdayStats.totalLateMinutes += dailyWageData.lateMinutes;
                weekdayStats.lateDetails.push({
                  date: dateStr,
                  arrivalTime: dailyWageData.arrivalTime,
                  lateMinutes: dailyWageData.lateMinutes,
                  lateHours: (dailyWageData.lateMinutes / 60).toFixed(2),
                  deduction: dailyWageData.lateDeduction,
                  hasAdminAdjustment: dailyWageData.hasAdminAdjustment
                });
              }
              
              weekdayStats.totalOvertimeHours += dailyWageData.overtimeHours;
              weekdayStats.totalBaseWage += dailyWageData.baseWage;
              weekdayStats.totalOvertimePay += dailyWageData.overtimePay;
              weekdayStats.totalLateDeduction += dailyWageData.lateDeduction;
              break;

            case 'Weekend':
              if (dailyWageData.baseWage > 0 || dailyWageData.overtimePay > 0) {
                weekendStats.presentDays++;
              }
              weekendStats.totalOvertimeHours += dailyWageData.overtimeHours;
              weekendStats.totalBaseWage += dailyWageData.baseWage;
              weekendStats.totalOvertimePay += dailyWageData.overtimePay;
              if (dailyWageData.isLate) {
                weekendStats.totalLateMinutes += dailyWageData.lateMinutes;
              }
              break;

            case 'Holiday':
              console.log(`Processing holiday ${dateStr}:`, {
                baseWage: dailyWageData.baseWage,
                overtimePay: dailyWageData.overtimePay,
                workingHours: dailyWageData.workingHours
              });
              
              const workedOnHoliday = dailyWageData.workingHours > 0 || 
                                     dailyWageData.baseWage > 0 || 
                                     dailyWageData.overtimePay > 0;
              
              if (workedOnHoliday) {
                holidayStats.presentDays++;
                console.log(`Incremented holiday presentDays to ${holidayStats.presentDays}`);
              }
              
              holidayStats.totalOvertimeHours += dailyWageData.overtimeHours;
              holidayStats.totalBaseWage += dailyWageData.baseWage;
              holidayStats.totalOvertimePay += dailyWageData.overtimePay;
              
              if (dailyWageData.isLate) {
                holidayStats.totalLateMinutes += dailyWageData.lateMinutes;
              }
              break;
          }
          
          if (dailyWageData.estimatedOut) daysWithEstimatedOut++;
        }
      } catch (error) {
        console.error(`Error processing day ${dateStr}:`, error);
        if (dayType === 'Weekday') weekdayStats.absentDays++;
        daysWithIncompleteRecords++;
        dailyBreakdown.push({ date: dateStr, error: error.message, status: 'Error' });
      }
    }

    // Get additional data in parallel
    const [additionalOTData, advanceTotal, loanDeductionResult, epfEmployeeContribution, deductionsBenefits] = await Promise.all([
      getAdditionalOTHoursForMonth(employeeId, month),
      getEmployeeAdvanceTotal(employeeId, month),
      calculateTotalLoanDeduction(employeeId, month),
      getEmployeeEPFContribution(employeeId, month),
      getEmployeeDeductionsBenefits(employeeId, month)
    ]);

    // Calculate totals
    const totalBaseWage = weekdayStats.totalBaseWage + weekendStats.totalBaseWage + holidayStats.totalBaseWage;
    const totalOvertimePay = weekdayStats.totalOvertimePay + weekendStats.totalOvertimePay + holidayStats.totalOvertimePay;
    const totalAdditionalOTPay = additionalOTData.totalAdditionalOTPay;
    
    // Net salary calculated WITHOUT late deduction
    const netSalary = totalBaseWage + totalOvertimePay + totalAdditionalOTPay;
    
    const totalLoanDeduction = loanDeductionResult.totalDeduction;
    const totalDeductions = deductionsBenefits.totalDeductions || 0;
    const totalBenefits = deductionsBenefits.totalBenefits || 0;
    const totalLateDeduction = weekdayStats.totalLateDeduction;

    // Late deduction applied at final stage
    const finalSalary = Math.max(0, 
      netSalary - advanceTotal - totalLoanDeduction - epfEmployeeContribution - totalDeductions + totalBenefits - totalLateDeduction
    );
    
    if (finalSalary > 0 && totalLoanDeduction > 0) {
      await processLoanDeductions(employeeId, month, totalLoanDeduction, loanDeductionResult.deductionDetails);
    }
    
    // Calculate statistics
    const totalWorkingDays = weekdayStats.presentDays + weekdayStats.halfDays + weekendStats.presentDays + holidayStats.presentDays;
    const attendancePercentage = weekdayStats.workDays > 0 
      ? (((weekdayStats.presentDays + weekdayStats.halfDays) / weekdayStats.workDays) * 100).toFixed(2) 
      : 0;
    const averageLateMinutes = weekdayStats.lateDays > 0 ? (weekdayStats.totalLateMinutes / weekdayStats.lateDays).toFixed(2) : 0;
    
    // Calculate total admin adjusted days
    const totalAdminAdjustedDays = weekdayStats.adminAdjustedDays + weekendStats.adminAdjustedDays + holidayStats.adminAdjustedDays;

    // Round values
    [weekdayStats, weekendStats, holidayStats].forEach(stats => {
      Object.keys(stats).forEach(key => {
        if (typeof stats[key] === 'number' && key.includes('total')) {
          stats[key] = parseFloat(stats[key].toFixed(2));
        }
      });
    });

    console.timeEnd(`MonthlySalary-${employeeId}-${month}`);
    
    return {
      employeeId, employeeName, nicNumber,
      personalId: employee.personal_id, storeCode: employee.store_code, storeName: employee.store_name,
      category: employee.category, categorySource: employee.category_source, rateSource: employee.rate_source,
      gender: employee.gender, month,
      
      // Summary
      totalDaysInMonth, totalWorkingDays, attendancePercentage: parseFloat(attendancePercentage),
      daysWithEstimatedOut, daysWithNoRecords, daysWithIncompleteRecords,
      daysWithLessThan4Hours, // NEW: Include counter for days with less than 4 hours
      totalAdminAdjustedDays,
      
      // Breakdowns
      weekdayBreakdown: { ...weekdayStats, averageLateMinutes: parseFloat(averageLateMinutes) },
      weekendBreakdown: weekendStats,
      holidayBreakdown: holidayStats,
      
      // Additional OT
      additionalOTSummary: {
        totalAdditionalOTHours: additionalOTData.totalAdditionalOTHours,
        totalAdditionalOTPay: additionalOTData.totalAdditionalOTPay,
        monthlyOTDetails: additionalOTData.monthlyOTDetails
      },
      
      // Financial
      dailyWage, 
      totalBaseWage: parseFloat(totalBaseWage.toFixed(2)),
      totalOvertimePay: parseFloat(totalOvertimePay.toFixed(2)),
      totalAdditionalOTPay: parseFloat(totalAdditionalOTPay.toFixed(2)),
      totalLateDeduction: parseFloat(totalLateDeduction.toFixed(2)),
      netSalary: parseFloat(netSalary.toFixed(2)),
      totalAdvance: advanceTotal, 
      totalLoanDeduction,
      epfEmployeeContribution: parseFloat(epfEmployeeContribution.toFixed(2)),
      totalDeductions: parseFloat(totalDeductions.toFixed(2)),
      totalBenefits: parseFloat(totalBenefits.toFixed(2)),
      finalSalary: parseFloat(finalSalary.toFixed(2)),
      otRate,
      
      // Details
      deductionsBenefitsDetails: deductionsBenefits.details || [],
      loanDeductionDetails: loanDeductionResult.deductionDetails,
      dailyBreakdown,
      
      // Legacy fields
      presentDays: weekdayStats.presentDays + weekendStats.presentDays + holidayStats.presentDays,
      halfDays: weekdayStats.halfDays, 
      lateDays: weekdayStats.lateDays, 
      absentDays: weekdayStats.absentDays,
      weekendDays: weekendStats.workDays, 
      holidayDays: holidayStats.workDays,
      totalOvertimeHours: parseFloat((weekdayStats.totalOvertimeHours + weekendStats.totalOvertimeHours + holidayStats.totalOvertimeHours).toFixed(2)),
      lateDetails: weekdayStats.lateDetails, 
      totalLateMinutes: weekdayStats.totalLateMinutes,
      averageLateMinutes: parseFloat(averageLateMinutes)
    };
  } catch (error) {
    console.error('Error calculating salary:', error);
    throw error;
  }
}

/**
 * Get summary of admin adjustments for a month
 */
async function getAdminAdjustmentSummary(employeeId, month) {
  try {
    const [adjustments] = await pool.execute(
      `SELECT DATE(punch_time) as date, 
              COUNT(*) as adjustment_count,
              GROUP_CONCAT(TIME(punch_time)) as adjustment_times
       FROM employee_attendance 
       WHERE employee_id = ? 
       AND DATE_FORMAT(punch_time, '%Y-%m') = ?
       AND device_name = 'ADMIN_ADJUSTMENT'
       GROUP BY DATE(punch_time)`,
      [employeeId, month]
    );
    
    return adjustments;
  } catch (error) {
    console.error('Error getting admin adjustment summary:', error);
    return [];
  }
}

async function getEmployeeDeductionsBenefits(employeeId, month) {
  try {
    console.log(`Fetching deductions/benefits for employee ${employeeId}, month ${month}`);
    
    const [results] = await pool.execute(
      'SELECT total_deductions, total_benefits FROM employee_deductions_benefits WHERE employee_id = ? AND period = ?',
      [employeeId, month]
    );
    
    let totalDeductions = 0;
    let totalBenefits = 0;
    
    if (results.length > 0) {
      const record = results[0];
      totalDeductions = parseFloat(record.total_deductions) || 0;
      totalBenefits = parseFloat(record.total_benefits) || 0;
    }
    
    console.log(`Found deductions/benefits records: ${totalDeductions} deductions, ${totalBenefits} benefits`);
    
    return {
      totalDeductions,
      totalBenefits,
      details: []
    };
  } catch (error) {
    console.error('Error fetching employee deductions and benefits:', error);
    return {
      totalDeductions: 0,
      totalBenefits: 0,
      details: []
    };
  }
}

/**
 * Update employee wage history when rates change
 */
async function updateEmployeeWageHistory(employeeId, rateId, effectiveDate = null) {
  try {
    const connection = await pool.getConnection();
    await connection.beginTransaction();

    const [rateRows] = await connection.execute(
      `SELECT daily_wage, ot_rate FROM rates WHERE rate_id = ?`,
      [rateId]
    );

    if (rateRows.length === 0) {
      throw new Error(`Rate with ID ${rateId} not found`);
    }

    const dailyWage = rateRows[0].daily_wage;
    const otRate = rateRows[0].ot_rate;
    
    const effectiveDateToUse = effectiveDate || new Date().toISOString().split('T')[0];

    const [existingHistory] = await connection.execute(
      `SELECT id FROM employee_wage_history 
       WHERE employee_id = ? AND effective_date = ?`,
      [employeeId, effectiveDateToUse]
    );

    if (existingHistory.length === 0) {
      await connection.execute(
        `INSERT INTO employee_wage_history (employee_id, rate_id, daily_wage, ot_rate, effective_date)
         VALUES (?, ?, ?, ?, ?)`,
        [employeeId, rateId, dailyWage, otRate, effectiveDateToUse]
      );

      console.log(`✅ Wage history updated for employee ${employeeId} effective ${effectiveDateToUse}`);
    } else {
      console.log(`ℹ️ Wage history already exists for employee ${employeeId} on ${effectiveDateToUse}`);
    }

    await connection.commit();
    connection.release();

    return {
      employeeId,
      rateId,
      dailyWage,
      otRate,
      effectiveDate: effectiveDateToUse
    };
  } catch (error) {
    await connection.rollback();
    connection.release();
    console.error('Error updating wage history:', error);
    throw error;
  }
}

/**
 * Get wage history for an employee
 */
async function getEmployeeWageHistory(employeeId) {
  try {
    const [history] = await pool.execute(
      `SELECT ewh.*, r.work_type, ep.full_name
       FROM employee_wage_history ewh
       JOIN rates r ON ewh.rate_id = r.rate_id
       JOIN employees e ON ewh.employee_id = e.employee_id
       JOIN employee_personal ep ON e.personal_id = ep.personal_id
       WHERE ewh.employee_id = ?
       ORDER BY ewh.effective_date DESC`,
      [employeeId]
    );
    
    return history;
  } catch (error) {
    console.error('Error getting wage history:', error);
    return [];
  }
}

async function processLoanDeductions(employeeId, month, totalDeduction, deductionDetails) {
  try {
    console.log(`Processing loan deductions for employee ${employeeId}, month ${month}, amount: ${totalDeduction}`);
    
    for (const deduction of deductionDetails) {
      if (deduction.needs_update && deduction.edit_count === 0) {
        const amountToPay = deduction.scheduled_amount;
        
        await updateLoanInstallmentPayment(
          deduction.installment_id, 
          amountToPay,
          true,
          true
        );
        
        console.log(`Updated loan ${deduction.loan_id}, installment ${deduction.installment_id} with edit_count=0 to paid status with amount ${amountToPay}`);
      } else if (deduction.needs_update) {
        const amountToPay = deduction.amount_deducted;
        
        await updateLoanInstallmentPayment(
          deduction.installment_id, 
          amountToPay,
          true
        );
        
        console.log(`Updated loan ${deduction.loan_id}, installment ${deduction.installment_id} to paid status with amount ${amountToPay}`);
      } else {
        console.log(`Loan ${deduction.loan_id}, installment ${deduction.installment_id} is already processed, no update needed`);
      }
    }
    
    return true;
  } catch (error) {
    console.error('Error processing loan deductions:', error);
    return false;
  }
}

/**
 * Calculate total loan deduction for the month
 * If edit_count == 0, use scheduled_amount instead of amount_paid
 */
async function calculateTotalLoanDeduction(employeeId, month) {
  try {
    console.log(`Calculating loan deduction for employee ${employeeId}, month ${month}`);
    
    const loanDeductions = await getEmployeeLoanDeductions(employeeId, month);
    console.log(`Found ${loanDeductions.length} loan deductions`);
    
    let totalDeduction = 0;
    const deductionDetails = [];

    for (const deduction of loanDeductions) {
      let amountToDeduct;
      let needsUpdate = false;
      
      if (deduction.edit_count === 0) {
        amountToDeduct = parseFloat(deduction.scheduled_amount) || 0;
        needsUpdate = true;
        console.log(`Using scheduled amount ${amountToDeduct} for installment ${deduction.installment_id} (edit_count = 0)`);
      } else {
        amountToDeduct = parseFloat(deduction.amount_paid) || 0;
        console.log(`Using paid amount ${amountToDeduct} for installment ${deduction.installment_id}`);
      }
      
      totalDeduction += amountToDeduct;
      
      deductionDetails.push({
        loan_id: deduction.loan_id,
        installment_id: deduction.installment_id,
        loan_type: deduction.loan_type,
        scheduled_amount: parseFloat(deduction.scheduled_amount) || 0,
        amount_deducted: amountToDeduct,
        edit_count: deduction.edit_count,
        status: deduction.status,
        needs_update: needsUpdate
      });
    }

    console.log(`Total loan deduction: ${totalDeduction}`);
    
    return {
      totalDeduction: parseFloat(totalDeduction.toFixed(2)),
      deductionDetails
    };
  } catch (error) {
    console.error('Error calculating total loan deduction:', error);
    return {
      totalDeduction: 0,
      deductionDetails: []
    };
  }
}

/**
 * Get employee loan deductions for a specific month
 */
async function getEmployeeLoanDeductions(employeeId, month) {
  try {
    console.log(`Getting loan deductions for employee ${employeeId}, month ${month}`);
    
    const [loanDeductions] = await pool.execute(
      `SELECT li.installment_id, li.loan_id, li.amount_paid, li.scheduled_amount, 
              li.edit_count, li.status, l.loan_type
       FROM loan_installments li
       JOIN loans l ON li.loan_id = l.loan_id
       WHERE l.employee_id = ? 
       AND DATE_FORMAT(li.installment_month, '%Y-%m') = ?
       AND (li.amount_paid > 0 OR li.edit_count = 0)`,
      [employeeId, month]
    );
    
    console.log(`Found ${loanDeductions.length} loan installments for month ${month}`);
    
    return loanDeductions;
  } catch (error) {
    console.error('Error getting employee loan deductions:', error);
    return [];
  }
}

/**
 * Process salary payment and update loan installments
 */
async function processSalaryPayment(employeeId, month, finalSalary) {
  try {
    const loanDeductions = await getEmployeeLoanDeductions(employeeId, month);
    
    let remainingSalary = finalSalary;
    const paymentResults = [];

    for (const deduction of loanDeductions) {
      if (remainingSalary <= 0) break;

      const remainingLoanAmount = deduction.scheduled_amount - (deduction.amount_paid || 0);
      
      if (remainingLoanAmount > 0) {
        const amountToPay = Math.min(remainingSalary, remainingLoanAmount);
        
        if (amountToPay > 0) {
          const paymentResult = await updateLoanInstallmentPayment(
            deduction.installment_id, 
            amountToPay
          );
          
          paymentResults.push(paymentResult);
          remainingSalary -= amountToPay;
        }
      }
    }

    return {
      totalSalary: finalSalary,
      totalLoanPayments: finalSalary - remainingSalary,
      remainingSalary: remainingSalary,
      paymentResults: paymentResults
    };
  } catch (error) {
    console.error('Error processing salary payment:', error);
    throw error;
  }
}

/**
 * Update loan installment payment
 */
async function updateLoanInstallmentPayment(installmentId, amountToPay, markAsPaid = false, incrementEditCount = false) {
  const connection = await pool.getConnection();
  
  try {
    await connection.beginTransaction();

    const [installment] = await connection.execute(
      `SELECT li.scheduled_amount, li.amount_paid, li.status, li.edit_count, li.loan_id,
              l.remaining_balance
       FROM loan_installments li
       JOIN loans l ON li.loan_id = l.loan_id
       WHERE li.installment_id = ?`,
      [installmentId]
    );

    if (installment.length === 0) {
      await connection.rollback();
      return;
    }

    const currentInstallment = installment[0];
    
    const scheduledAmount = parseFloat(currentInstallment.scheduled_amount) || 0;
    const currentAmountPaid = parseFloat(currentInstallment.amount_paid) || 0;
    const currentEditCount = parseInt(currentInstallment.edit_count) || 0;
    const currentRemainingBalance = parseFloat(currentInstallment.remaining_balance) || 0;
    const loanId = currentInstallment.loan_id;
    
    let newAmountPaid;
    let newStatus;
    let newEditCount = currentEditCount;
    let amountDifference = 0;
    
    if (incrementEditCount) {
      newEditCount = currentEditCount + 1;
    }
    
    if (markAsPaid) {
      newAmountPaid = scheduledAmount;
      newStatus = 'paid';
      amountDifference = scheduledAmount - currentAmountPaid;
    } else {
      newAmountPaid = currentAmountPaid + amountToPay;
      amountDifference = amountToPay;
      const remainingAmount = scheduledAmount - newAmountPaid;
      
      newStatus = currentInstallment.status;
      if (remainingAmount <= 0) {
        newStatus = 'paid';
        if (remainingAmount < 0) {
          amountDifference = scheduledAmount - currentAmountPaid;
        }
      } else if (newAmountPaid > 0) {
        newStatus = 'partially_paid';
      }
    }

    await connection.execute(
      `UPDATE loan_installments 
       SET amount_paid = ?, status = ?, edit_count = ?, updated_at = NOW()
       WHERE installment_id = ?`,
      [newAmountPaid, newStatus, newEditCount, installmentId]
    );

    const newRemainingBalance = Math.max(0, currentRemainingBalance - amountDifference);
    
    await connection.execute(
      `UPDATE loans 
       SET remaining_balance = ?
       WHERE loan_id = ?`,
      [newRemainingBalance, loanId]
    );

    if (newRemainingBalance <= 0) {
      await connection.execute(
        `UPDATE loans 
         SET status = 'completed', end_date = NOW()
         WHERE loan_id = ?`,
        [loanId]
      );
    }

    await connection.commit();

    return {
      installmentId,
      amountPaid: newAmountPaid,
      status: newStatus,
      edit_count: newEditCount,
      scheduled_amount: scheduledAmount,
      remaining_balance: newRemainingBalance,
      loan_id: loanId
    };
  } catch (error) {
    await connection.rollback();
    console.error('Error updating loan installment:', error);
    throw error;
  } finally {
    connection.release();
  }  
}

/**
 * Calculate date range salary for an employee
 */
async function getEmployeeAdvanceTotalForDateRange(employeeId, startDate, endDate) {
  try {
    const [result] = await pool.execute(
      `SELECT COALESCE(SUM(amount), 0) as total_advance
       FROM employee_advances 
       WHERE employee_id = ? 
       AND advance_date BETWEEN ? AND ?`,
      [employeeId, startDate, endDate]
    );

    return parseFloat(result[0].total_advance);
  } catch (error) {
    console.error('Error getting employee advance total for date range:', error);
    return 0;
  }
}

/**
 * Get EPF employee contribution for an employee for a specific month
 */
async function getEmployeeEPFContribution(employeeId, month) {
  try {
    console.log(`🔍 Getting EPF contribution for employee ${employeeId}, month ${month}`);
    
    let formattedMonth = month;
    
    if (month.includes('-')) {
      const [year, monthNum] = month.split('-');
      formattedMonth = `${year}-${monthNum.padStart(2, '0')}`;
    }
    
    console.log(`🔍 Formatted month for query: "${formattedMonth}"`);
    
    const [epfContributions] = await pool.execute(
      `SELECT employee_contribution, month 
       FROM epf_etf_contributions 
       WHERE employee_id = ? 
       AND month = ?`,
      [employeeId, formattedMonth]
    );
    
    console.log(`📊 EPF query found ${epfContributions.length} records`);
    
    if (epfContributions.length > 0) {
      const contribution = parseFloat(epfContributions[0].employee_contribution) || 0;
      console.log(`✅ Found EPF contribution: ${contribution} for month: ${epfContributions[0].month}`);
      return contribution;
    }
    
    console.log(`❌ No EPF contribution found for employee ${employeeId} in ${formattedMonth}`);
    
    const [allMonths] = await pool.execute(
      `SELECT month, employee_contribution 
       FROM epf_etf_contributions 
       WHERE employee_id = ? 
       ORDER BY month DESC 
       LIMIT 5`,
      [employeeId]
    );
    
    console.log(`📋 Available EPF months for employee ${employeeId}:`, allMonths);
    
    return 0;
  } catch (error) {
    console.error('💥 Error getting EPF contribution:', error);
    return 0;
  }
}

/**
 * Get EPF employee contribution for a date range
 */
async function getEmployeeEPFContributionForDateRange(employeeId, startDate, endDate) {
  try {
    console.log(`Getting EPF contribution for employee ${employeeId}, range ${startDate} to ${endDate}`);
    
    const [epfContributions] = await pool.execute(
      `SELECT employee_contribution 
       FROM epf_etf_contributions 
       WHERE employee_id = ? 
       AND month BETWEEN ? AND ?`,
      [employeeId, startDate, endDate]
    );
    
    let totalContribution = 0;
    
    if (epfContributions.length > 0) {
      epfContributions.forEach(contribution => {
        totalContribution += parseFloat(contribution.employee_contribution) || 0;
      });
    }
    
    console.log(`Total EPF contribution for date range: ${totalContribution}`);
    return totalContribution;
  } catch (error) {
    console.error('Error getting EPF contribution for date range:', error);
    return 0;
  }
}

async function calculateDateRangeSalary(employeeId, startDate, endDate) {
  try {
    console.log(`Calculating date range salary for employee ${employeeId} from ${startDate} to ${endDate}`);
    
    const employee = await getEmployeeWithRate(employeeId);  
    const dailyWage = parseFloat(employee.daily_wage);
    const otRate = parseFloat(employee.ot_rate);
    const employeeName = employee.full_name || 'Unknown Employee';
    const nicNumber = employee.nic_number || 'N/A';

    const start = new Date(startDate);
    const end = new Date(endDate);
    
    if (start > end) {
      throw new Error('Start date cannot be after end date');
    }
    
    const weekdayStats = {
      workDays: 0,
      presentDays: 0,
      halfDays: 0,
      lateDays: 0,
      absentDays: 0,
      totalOvertimeHours: 0,
      totalBaseWage: 0,
      totalOvertimePay: 0,
      totalLateDeduction: 0,
      totalLateMinutes: 0,
      lateDetails: [],
      adminAdjustedDays: 0
    };

    const weekendStats = {
      workDays: 0,
      presentDays: 0,
      totalOvertimeHours: 0,
      totalBaseWage: 0,
      totalOvertimePay: 0,
      totalLateMinutes: 0,
      adminAdjustedDays: 0
    };

    const holidayStats = {
      workDays: 0,
      presentDays: 0,
      totalOvertimeHours: 0,
      totalBaseWage: 0,
      totalOvertimePay: 0,
      totalLateMinutes: 0,
      adminAdjustedDays: 0
    };

    let daysWithEstimatedOut = 0;
    let daysWithNoRecords = 0;
    let daysWithIncompleteRecords = 0;
    let daysWithLessThan4Hours = 0; // NEW: Counter for days with less than 4 hours
    let dailyBreakdown = [];

    for (let date = new Date(start); date <= end; date.setDate(date.getDate() + 1)) {
      const dateStr = date.toISOString().split('T')[0];
      const currentDate = new Date(date);
      
      const isCurrentWeekday = isWeekday(currentDate);
      const isHoliday = await checkIfPublicHoliday(dateStr);
      
      let dayType = 'Weekday';
      if (isHoliday) {
        dayType = 'Holiday';
        holidayStats.workDays++;
      } else if (!isCurrentWeekday) {
        dayType = 'Weekend';
        weekendStats.workDays++;
      } else {
        weekdayStats.workDays++;
      }
      
      try {
        const dailyWageData = await calculateDailyWage(employeeId, dateStr);
        dailyBreakdown.push(dailyWageData);
        
        if (dailyWageData.status === 'Not assigned') {
          // Skip counting for not assigned days
          console.log(`Employee not assigned for ${dateStr} (${dayType})`);
        } 
        else if (dailyWageData.status === 'Absent (Less than 4 hours)') {
          // NEW: Handle days with less than 4 hours
          if (dayType === 'Weekday') {
            weekdayStats.absentDays++;
            daysWithLessThan4Hours++;
          }
          console.log(`Employee worked less than 4 hours on ${dateStr} (${dailyWageData.workingHours} hours), marked as absent`);
        }
        else if (dailyWageData.status === 'No records') {
          if (dayType === 'Weekday') {
            weekdayStats.absentDays++;
          }
          daysWithNoRecords++;
        } else if (dailyWageData.status === 'Incomplete records') {
          if (dayType === 'Weekday') {
            weekdayStats.absentDays++;
          }
          daysWithIncompleteRecords++;
        } else {
          // Increment admin adjusted days counter
          if (dailyWageData.hasAdminAdjustment) {
            switch(dayType) {
              case 'Weekday':
                weekdayStats.adminAdjustedDays++;
                break;
              case 'Weekend':
                weekendStats.adminAdjustedDays++;
                break;
              case 'Holiday':
                holidayStats.adminAdjustedDays++;
                break;
            }
          }
          
          switch (dayType) {
            case 'Weekday':
              if (dailyWageData.isHalfDay) {
                weekdayStats.halfDays++;
              } else if (dailyWageData.baseWage > 0) {
                weekdayStats.presentDays++;
              }
              
              if (dailyWageData.isLate) {
                weekdayStats.lateDays++;
                weekdayStats.totalLateMinutes += dailyWageData.lateMinutes;
                weekdayStats.lateDetails.push({
                  date: dateStr,
                  arrivalTime: dailyWageData.arrivalTime,
                  lateMinutes: dailyWageData.lateMinutes,
                  lateHours: (dailyWageData.lateMinutes / 60).toFixed(2),
                  deduction: dailyWageData.lateDeduction,
                  hasAdminAdjustment: dailyWageData.hasAdminAdjustment
                });
              }
              
              weekdayStats.totalOvertimeHours += dailyWageData.overtimeHours;
              weekdayStats.totalBaseWage += dailyWageData.baseWage;
              weekdayStats.totalOvertimePay += dailyWageData.overtimePay;
              weekdayStats.totalLateDeduction += dailyWageData.lateDeduction;
              break;

            case 'Weekend':
              if (dailyWageData.baseWage > 0 || dailyWageData.overtimePay > 0) {
                weekendStats.presentDays++;
              }
              weekendStats.totalOvertimeHours += dailyWageData.overtimeHours;
              weekendStats.totalBaseWage += dailyWageData.baseWage;
              weekendStats.totalOvertimePay += dailyWageData.overtimePay;
              if (dailyWageData.isLate) {
                weekendStats.totalLateMinutes += dailyWageData.lateMinutes;
              }
              break;

            case 'Holiday':
              if (dailyWageData.baseWage > 0 || dailyWageData.overtimePay > 0) {
                holidayStats.presentDays++;
              }
              holidayStats.totalOvertimeHours += dailyWageData.overtimeHours;
              holidayStats.totalBaseWage += dailyWageData.baseWage;
              holidayStats.totalOvertimePay += dailyWageData.overtimePay;
              if (dailyWageData.isLate) {
                holidayStats.totalLateMinutes += dailyWageData.lateMinutes;
              }
              break;
          }
          
          if (dailyWageData.estimatedOut) {
            daysWithEstimatedOut++;
          }
        }
      } catch (error) {
        console.error(`Error processing day ${dateStr}:`, error);
        if (dayType === 'Weekday') {
          weekdayStats.absentDays++;
        }
        daysWithIncompleteRecords++;
        dailyBreakdown.push({
          date: dateStr,
          error: error.message,
          status: 'Error'
        });
      }
    }

    const totalBaseWage = weekdayStats.totalBaseWage + weekendStats.totalBaseWage + holidayStats.totalBaseWage;
    const totalOvertimePay = weekdayStats.totalOvertimePay + weekendStats.totalOvertimePay + holidayStats.totalOvertimePay;
    const totalLateDeduction = weekdayStats.totalLateDeduction;
    const netSalary = totalBaseWage + totalOvertimePay - totalLateDeduction;
    
    const advanceTotal = await getEmployeeAdvanceTotalForDateRange(employeeId, startDate, endDate);
    console.log(`Advance total for ${startDate} to ${endDate}: ${advanceTotal}`);
    
    const loanDeductionResult = await calculateTotalLoanDeductionForDateRange(employeeId, startDate, endDate);
    const totalLoanDeduction = loanDeductionResult.totalDeduction;
    const loanDeductionDetails = loanDeductionResult.deductionDetails;

    const finalSalary = Math.max(0, netSalary - advanceTotal - totalLoanDeduction);
    
    if (finalSalary > 0 && totalLoanDeduction > 0) {
      const rangeIdentifier = `${startDate}_to_${endDate}`;
      await processLoanDeductions(employeeId, rangeIdentifier, totalLoanDeduction, loanDeductionDetails);
    }

    const totalDaysInRange = Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1;
    const totalWorkingDays = weekdayStats.presentDays + weekdayStats.halfDays + weekendStats.presentDays + holidayStats.presentDays;
    const attendancePercentage = weekdayStats.workDays > 0 
      ? (((weekdayStats.presentDays + weekdayStats.halfDays) / weekdayStats.workDays) * 100).toFixed(2) 
      : 0;
    const averageLateMinutes = weekdayStats.lateDays > 0 ? (weekdayStats.totalLateMinutes / weekdayStats.lateDays).toFixed(2) : 0;
    
    const totalAdminAdjustedDays = weekdayStats.adminAdjustedDays + weekendStats.adminAdjustedDays + holidayStats.adminAdjustedDays;

    Object.keys(weekdayStats).forEach(key => {
      if (typeof weekdayStats[key] === 'number' && key.includes('total')) {
        weekdayStats[key] = parseFloat(weekdayStats[key].toFixed(2));
      }
    });
    
    Object.keys(weekendStats).forEach(key => {
      if (typeof weekendStats[key] === 'number' && key.includes('total')) {
        weekendStats[key] = parseFloat(weekendStats[key].toFixed(2));
      }
    });
    
    Object.keys(holidayStats).forEach(key => {
      if (typeof holidayStats[key] === 'number' && key.includes('total')) {
        holidayStats[key] = parseFloat(holidayStats[key].toFixed(2));
      }
    });

    return {
      employeeId,
      employeeName,
      nicNumber,
      personalId: employee.personal_id,
      storeCode: employee.store_code,
      storeName: employee.store_name,
      category: employee.category,
      gender: employee.gender,
      startDate,
      endDate,
      
      totalDaysInRange,
      totalWorkingDays,
      attendancePercentage: parseFloat(attendancePercentage),
      daysWithEstimatedOut,
      daysWithNoRecords,
      daysWithIncompleteRecords,
      daysWithLessThan4Hours, // NEW: Include counter for days with less than 4 hours
      totalAdminAdjustedDays,
      
      weekdayBreakdown: {
        ...weekdayStats,
        averageLateMinutes: parseFloat(averageLateMinutes)
      },
      
      weekendBreakdown: weekendStats,
      
      holidayBreakdown: holidayStats,
      
      dailyWage,
      totalBaseWage: parseFloat(totalBaseWage.toFixed(2)),
      totalOvertimePay: parseFloat(totalOvertimePay.toFixed(2)),
      totalSalary: parseFloat((totalBaseWage + totalOvertimePay).toFixed(2)),
      totalLateDeduction: parseFloat(totalLateDeduction.toFixed(2)),
      netSalary: parseFloat(netSalary.toFixed(2)),
      totalAdvance: advanceTotal,
      totalLoanDeduction: totalLoanDeduction,
      finalSalary: parseFloat(finalSalary.toFixed(2)),
      otRate,
      
      loanDeductionDetails: loanDeductionDetails,
      
      dailyBreakdown,
      
      presentDays: weekdayStats.presentDays + weekendStats.presentDays + holidayStats.presentDays,
      halfDays: weekdayStats.halfDays,
      lateDays: weekdayStats.lateDays,
      absentDays: weekdayStats.absentDays,
      weekendDays: weekendStats.workDays,
      holidayDays: holidayStats.workDays,
      totalOvertimeHours: parseFloat((weekdayStats.totalOvertimeHours + weekendStats.totalOvertimeHours + holidayStats.totalOvertimeHours).toFixed(2)),
      lateDetails: weekdayStats.lateDetails,
      totalLateMinutes: weekdayStats.totalLateMinutes,
      averageLateMinutes: parseFloat(averageLateMinutes)
    };
  } catch (error) {
    console.error('Error calculating date range salary:', error);
    throw error;
  }
}

/**
 * Calculate total loan deduction for a date range
 */
async function calculateTotalLoanDeductionForDateRange(employeeId, startDate, endDate) {
  try {
    console.log(`Calculating loan deduction for employee ${employeeId}, date range ${startDate} to ${endDate}`);
    
    const loanDeductions = await getEmployeeLoanDeductionsForDateRange(employeeId, startDate, endDate);
    console.log(`Found ${loanDeductions.length} loan deductions for date range`);
    
    let totalDeduction = 0;
    const deductionDetails = [];

    for (const deduction of loanDeductions) {
      let amountToDeduct;
      let needsUpdate = false;
      
      if (deduction.edit_count === 0) {
        amountToDeduct = parseFloat(deduction.scheduled_amount) || 0;
        needsUpdate = true;
        console.log(`Using scheduled amount ${amountToDeduct} for installment ${deduction.installment_id} (edit_count = 0)`);
      } else {
        amountToDeduct = parseFloat(deduction.amount_paid) || 0;
        console.log(`Using paid amount ${amountToDeduct} for installment ${deduction.installment_id}`);
      }
      
      totalDeduction += amountToDeduct;
      
      deductionDetails.push({
        loan_id: deduction.loan_id,
        installment_id: deduction.installment_id,
        loan_type: deduction.loan_type,
        scheduled_amount: parseFloat(deduction.scheduled_amount) || 0,
        amount_deducted: amountToDeduct,
        edit_count: deduction.edit_count,
        status: deduction.status,
        needs_update: needsUpdate
      });
    }

    console.log(`Total loan deduction for date range: ${totalDeduction}`);
    
    return {
      totalDeduction: parseFloat(totalDeduction.toFixed(2)),
      deductionDetails
    };
  } catch (error) {
    console.error('Error calculating total loan deduction for date range:', error);
    return {
      totalDeduction: 0,
      deductionDetails: []
    };
  }
}

/**
 * Get employee loan deductions for a date range
 */
async function getEmployeeLoanDeductionsForDateRange(employeeId, startDate, endDate) {
  try {
    console.log(`Getting loan deductions for employee ${employeeId}, date range ${startDate} to ${endDate}`);
    
    const [loanDeductions] = await pool.execute(
      `SELECT li.installment_id, li.loan_id, li.amount_paid, li.scheduled_amount, 
              li.edit_count, li.status, l.loan_type
       FROM loan_installments li
       JOIN loans l ON li.loan_id = l.loan_id
       WHERE l.employee_id = ? 
       AND li.installment_month BETWEEN ? AND ?
       AND (li.amount_paid > 0 OR li.edit_count = 0)`,
      [employeeId, startDate, endDate]
    );
    
    console.log(`Found ${loanDeductions.length} loan installments for date range`);
    
    return loanDeductions;
  } catch (error) {
    console.error('Error getting employee loan deductions for date range:', error);
    return [];
  }
}

async function getEmployeeAdvanceTotal(employeeId, month) {
  try {
    const [result] = await pool.execute(
      `SELECT COALESCE(SUM(amount), 0) as total_advance
       FROM employee_advances 
       WHERE employee_id = ? 
       AND DATE_FORMAT(advance_date, '%Y-%m') = ?`,
      [employeeId, month]
    );

    return parseFloat(result[0].total_advance);
  } catch (error) {
    console.error('Error getting employee advance total:', error);
    return 0;
  }
}

/**
 * Bulk update wage history for multiple employees
 */
async function bulkUpdateWageHistory(storeId = null, gender = null, category = null, newRateId, effectiveDate = null) {
  const connection = await pool.getConnection();
  
  try {
    await connection.beginTransaction();
    console.log('🔄 Starting bulk wage history update...');

    let employeeQuery = `
      SELECT e.employee_id 
      FROM employees e 
      WHERE e.status = 'Active'
    `;
    const queryParams = [];

    if (storeId) {
      employeeQuery += ` AND e.store_id = ?`;
      queryParams.push(storeId);
    }
    if (gender) {
      employeeQuery += ` AND e.gender = ?`;
      queryParams.push(gender);
    }
    if (category) {
      employeeQuery += ` AND e.category = ?`;
      queryParams.push(category);
    }

    console.log('🔍 Employee query:', employeeQuery);
    console.log('🔍 Query params:', queryParams);

    const [employees] = await connection.execute(employeeQuery, queryParams);
    
    console.log(`👥 Found ${employees.length} employees matching criteria`);

    const results = [];
    const effectiveDateToUse = effectiveDate || new Date().toISOString().split('T')[0];

    const [rateRows] = await connection.execute(
      `SELECT daily_wage, ot_rate FROM rates WHERE rate_id = ?`,
      [newRateId]
    );

    if (rateRows.length === 0) {
      throw new Error(`Rate with ID ${newRateId} not found`);
    }

    const dailyWage = rateRows[0].daily_wage;
    const otRate = rateRows[0].ot_rate;

    console.log(`💰 Using rate: ${dailyWage} daily wage, ${otRate} OT rate`);

    let updatedCount = 0;
    let alreadyExistsCount = 0;

    for (const employee of employees) {
      try {
        const [existingHistory] = await connection.execute(
          `SELECT id FROM employee_wage_history 
           WHERE employee_id = ? AND effective_date = ?`,
          [employee.employee_id, effectiveDateToUse]
        );

        if (existingHistory.length === 0) {
          await connection.execute(
            `INSERT INTO employee_wage_history (employee_id, rate_id, daily_wage, ot_rate, effective_date)
             VALUES (?, ?, ?, ?, ?)`,
            [employee.employee_id, newRateId, dailyWage, otRate, effectiveDateToUse]
          );

          updatedCount++;
          console.log(`✅ Created wage history for employee ${employee.employee_id}`);
        } else {
          alreadyExistsCount++;
          console.log(`ℹ️ Wage history already exists for employee ${employee.employee_id} on ${effectiveDateToUse}`);
        }

        results.push({
          employeeId: employee.employee_id,
          status: existingHistory.length === 0 ? 'updated' : 'already_exists'
        });
      } catch (error) {
        console.error(`❌ Error updating wage history for employee ${employee.employee_id}:`, error.message);
        results.push({
          employeeId: employee.employee_id,
          status: 'error',
          error: error.message
        });
      }
    }

    await connection.commit();
    connection.release();

    console.log(`✅ Bulk wage history update completed:`);
    console.log(`   - Updated: ${updatedCount} employees`);
    console.log(`   - Already existed: ${alreadyExistsCount} employees`);
    console.log(`   - Effective date: ${effectiveDateToUse}`);
    
    return {
      totalEmployees: employees.length,
      updated: updatedCount,
      alreadyExists: alreadyExistsCount,
      errors: results.filter(r => r.status === 'error').length,
      effectiveDate: effectiveDateToUse,
      results
    };
  } catch (error) {
    await connection.rollback();
    connection.release();
    console.error('❌ Error in bulk wage history update:', error);
    throw error;
  }
}

/**
 * Debug function to check wage history status
 */
async function debugWageHistory(employeeId, date = null) {
  try {
    console.log(`🔍 DEBUG WAGE HISTORY for employee ${employeeId}`);
    
    const employee = await getEmployeeWithRate(employeeId, date);
    console.log(`💰 Current rate: ${employee.daily_wage} (source: ${employee.rate_source})`);
    
    const [history] = await pool.execute(
      `SELECT * FROM employee_wage_history 
       WHERE employee_id = ? 
       ORDER BY effective_date DESC`,
      [employeeId]
    );
    
    console.log(`📊 Wage history records: ${history.length}`);
    history.forEach(record => {
      console.log(`   - ${record.effective_date}: ${record.daily_wage} (rate_id: ${record.rate_id})`);
    });
    
    return {
      currentRate: employee.daily_wage,
      rateSource: employee.rate_source,
      historyRecords: history.length,
      history: history
    };
  } catch (error) {
    console.error('Error in debugWageHistory:', error);
    throw error;
  }
}

/**
 * One-time script to initialize October wage history
 */
async function initializeOctoberWageHistory() {
  try {
    console.log('🚀 Initializing October wage history...');
    
    const [employees] = await pool.execute(`
      SELECT e.employee_id, e.store_id, e.gender, e.category
      FROM employees e 
      WHERE e.status = 'Active'
    `);
    
    console.log(`Found ${employees.length} active employees`);
    
    let successCount = 0;
    let errorCount = 0;
    
    for (const employee of employees) {
      try {
        const [octoberRates] = await pool.execute(
          `SELECT r.rate_id, r.daily_wage, r.ot_rate
           FROM rates r
           WHERE r.store_id = ? AND r.gender = ? AND r.category = ?
           ORDER BY r.rate_id DESC 
           LIMIT 1`,
          [employee.store_id, employee.gender, employee.category]
        );
        
        if (octoberRates.length > 0) {
          const rate = octoberRates[0];
          
          const effectiveDate = '2024-10-01';
          
          const [existing] = await pool.execute(
            `SELECT id FROM employee_wage_history 
             WHERE employee_id = ? AND effective_date = ?`,
            [employee.employee_id, effectiveDate]
          );
          
          if (existing.length === 0) {
            await pool.execute(
              `INSERT INTO employee_wage_history (employee_id, rate_id, daily_wage, ot_rate, effective_date)
               VALUES (?, ?, ?, ?, ?)`,
              [employee.employee_id, rate.rate_id, rate.daily_wage, rate.ot_rate, effectiveDate]
            );
            
            console.log(`✅ Created October wage history for employee ${employee.employee_id}: ${rate.daily_wage}`);
            successCount++;
          } else {
            console.log(`ℹ️ October wage history already exists for employee ${employee.employee_id}`);
          }
        } else {
          console.log(`⚠️ No rate found for employee ${employee.employee_id}`);
        }
      } catch (error) {
        console.error(`❌ Error for employee ${employee.employee_id}:`, error.message);
        errorCount++;
      }
    }
    
    console.log(`✅ October wage history initialization completed!`);
    console.log(`✅ Success: ${successCount}, Errors: ${errorCount}`);
    
  } catch (error) {
    console.error('❌ Error in October wage history initialization:', error);
  }
}

/**
 * Add admin adjustment to attendance
 */
async function addAdminAttendanceAdjustment(employeeId, date, inTime, outTime, reason, adjustedBy) {
  const connection = await pool.getConnection();
  
  try {
    await connection.beginTransaction();

    // First, remove any existing attendance for this date
    await connection.execute(
      `DELETE FROM employee_attendance 
       WHERE employee_id = ? AND DATE(punch_time) = ?`,
      [employeeId, date]
    );

    // Insert IN punch
    const inDateTime = new Date(`${date} ${inTime}`);
    await connection.execute(
      `INSERT INTO employee_attendance 
       (employee_id, punch_time, device_name, created_by) 
       VALUES (?, ?, ?, ?)`,
      [employeeId, inDateTime, 'ADMIN_ADJUSTMENT', adjustedBy]
    );

    // Insert OUT punch
    const outDateTime = new Date(`${date} ${outTime}`);
    await connection.execute(
      `INSERT INTO employee_attendance 
       (employee_id, punch_time, device_name, created_by) 
       VALUES (?, ?, ?, ?)`,
      [employeeId, outDateTime, 'ADMIN_ADJUSTMENT', adjustedBy]
    );

    // Add adjustment log
    await connection.execute(
      `INSERT INTO attendance_adjustment_log 
       (employee_id, adjustment_date, original_in_time, original_out_time, 
        adjusted_in_time, adjusted_out_time, reason, adjusted_by, adjustment_date_time) 
       VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, NOW())`,
      [employeeId, date, inTime, outTime, reason, adjustedBy]
    );

    await connection.commit();

    return {
      success: true,
      message: 'Attendance adjusted successfully',
      details: {
        employeeId,
        date,
        inTime,
        outTime,
        reason,
        adjustedBy
      }
    };
  } catch (error) {
    await connection.rollback();
    console.error('Error adding admin attendance adjustment:', error);
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Get attendance adjustment history for an employee
 */
async function getAttendanceAdjustmentHistory(employeeId, month = null) {
  try {
    let query = `
      SELECT aal.*, ep.full_name
      FROM attendance_adjustment_log aal
      JOIN employees e ON aal.employee_id = e.employee_id
      JOIN employee_personal ep ON e.personal_id = ep.personal_id
      WHERE aal.employee_id = ?
    `;
    
    const params = [employeeId];
    
    if (month) {
      query += ` AND DATE_FORMAT(aal.adjustment_date, '%Y-%m') = ?`;
      params.push(month);
    }
    
    query += ` ORDER BY aal.adjustment_date_time DESC`;
    
    const [history] = await pool.execute(query, params);
    
    return history;
  } catch (error) {
    console.error('Error getting attendance adjustment history:', error);
    return [];
  }
}

/**
 * Get weekend/holiday assignment summary for a month
 */
async function getWeekendHolidayAssignmentSummary(employeeId, month) {
  try {
    const [assignments] = await pool.execute(
      `SELECT wwa.date, wwa.eligible_for_wage
       FROM weekend_work_assignments wwa
       WHERE wwa.employee_id = ?
       AND DATE_FORMAT(wwa.date, '%Y-%m') = ?
       ORDER BY wwa.date`,
      [employeeId, month]
    );
    
    return assignments;
  } catch (error) {
    console.error('Error getting weekend/holiday assignment summary:', error);
    return [];
  }
}

module.exports = {
  calculateDailyWage,
  calculateMonthlySalary,
  calculateDateRangeSalary,
  getEmployeeAdvanceTotal,
  checkIfPublicHoliday,
  isWeekday,
  calculateTotalLoanDeduction,
  getEmployeeLoanDeductions,
  processSalaryPayment,
  updateLoanInstallmentPayment,
  processLoanDeductions,
  getEmployeeAdvanceTotalForDateRange,
  calculateTotalLoanDeductionForDateRange,
  getEmployeeLoanDeductionsForDateRange,
  getEmployeeEPFContribution,
  getEmployeeEPFContributionForDateRange,
  getAdditionalOTHours,
  getAdditionalOTHoursForMonth,
  addAdditionalOTHours,
  updateAdditionalOTHours,
  getEmployeeWageHistory,
  getEmployeeWithRate,
  updateEmployeeWageHistory,
  bulkUpdateWageHistory,
  debugWageHistory,
  initializeOctoberWageHistory,
  
  // New functions for admin adjustments
  hasAdminAdjustment,
  getAdminAdjustmentSummary,
  addAdminAttendanceAdjustment,
  getAttendanceAdjustmentHistory,
  
  // New functions for weekend/holiday assignments
  hasDateAssignments,
  getAssignedEmployees,
  getWeekendHolidayAssignmentSummary,
  
  // NEW: Function to check if working hours are less than 4 hours
  shouldBeMarkedAsAbsent
};