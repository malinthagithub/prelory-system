const { calculateDailyWage, calculateMonthlySalary, calculateDateRangeSalary,getEmployeeLoanInstallment,
  updateLoanInstallmentPayment,
  calculateMonthlySalaryWithLoan,
  getEmployeeLoanDeductions,
  getAllMonthlySalariesWithLoans,
  processSalaryPayment

 } = require('../services/salaryCalculationService');

/**
 * Calculate daily wage for an employee
 */
async function getEmployeeLoanDeductionsController(req, res) {
  try {
    const { employeeId, month } = req.params;
    
    if (!employeeId || !month) {
      return res.status(400).json({
        error: 'Employee ID and month are required'
      });
    }
    
    const deductions = await getEmployeeLoanDeductions(parseInt(employeeId), month);
    
    res.json({
      success: true,
      data: deductions
    });
  } catch (error) {
    console.error('Error in getEmployeeLoanDeductions:', error);
    res.status(500).json({
      error: 'Failed to get loan deductions',
      message: error.message
    });
  }
}

/**
 * Process salary payment with loan deductions
 */
async function processSalaryPaymentController(req, res) {
  try {
    const { employeeId, month, finalSalary } = req.body;
    
    if (!employeeId || !month || finalSalary === undefined) {
      return res.status(400).json({
        error: 'Employee ID, month, and final salary are required'
      });
    }
    
    const result = await processSalaryPayment(parseInt(employeeId), month, parseFloat(finalSalary));
    
    res.json({
      success: true,
      message: 'Salary payment processed successfully',
      data: result
    });
  } catch (error) {
    console.error('Error in processSalaryPayment:', error);
    res.status(500).json({
      error: 'Failed to process salary payment',
      message: error.message
    });
  }
}

/**
 * Update loan installment payment
 */
async function updateLoanInstallmentController(req, res) {
  try {
    const { installmentId, amountPaid } = req.body;
    
    if (!installmentId || amountPaid === undefined) {
      return res.status(400).json({
        error: 'Installment ID and amount paid are required'
      });
    }
    
    const result = await updateLoanInstallmentPayment(installmentId, parseFloat(amountPaid));
    
    res.json({
      success: true,
      message: 'Loan installment updated successfully',
      data: result
    });
  } catch (error) {
    console.error('Error in updateLoanInstallment:', error);
    res.status(500).json({
      error: 'Failed to update loan installment',
      message: error.message
    });
  }
}

async function getDailyWage(req, res) {
  try {
    const { employeeId, date } = req.params;
    
    if (!employeeId || !date) {
      return res.status(400).json({
        error: 'Employee ID and date are required'
      });
    }
    
    const result = await calculateDailyWage(parseInt(employeeId), date);
    
    // Fetch employee info with hire_date to include in response
    if (result && result.employeeId) {
      const pool = require('../config/db');
      const [employee] = await pool.execute(
        `SELECT e.employee_id, ep.full_name, ep.nic_number, e.hire_date, e.category, e.gender, s.store_code
         FROM employees e 
         LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id 
         LEFT JOIN stores s ON e.store_id = s.store_id
         WHERE e.employee_id = ?`,
        [employeeId]
      );
      
      if (employee.length > 0) {
        result.employeeInfo = {
          employeeId: employee[0].employee_id,
          employeeName: employee[0].full_name || 'Unknown',
          nicNumber: employee[0].nic_number || 'N/A',
          hireDate: employee[0].hire_date || 'N/A',
          category: employee[0].category,
          gender: employee[0].gender,
          storeCode: employee[0].store_code
        };
      }
    }
    
    res.json({
      success: true,
      data: result
    });
  } catch (error) {
    console.error('Error in getDailyWage:', error);
    res.status(500).json({
      error: 'Failed to calculate daily wage',
      message: error.message
    });
  }
}

/**
 * Calculate salary for an employee for a specific month
 */
async function getMonthlySalary(req, res) {
  try {
    const { employeeId, month } = req.params;
    const { targetDate } = req.query; // Get targetDate from query parameters
    
    if (!employeeId || !month) {
      return res.status(400).json({
        error: 'Employee ID and month are required'
      });
    }
    
    console.log(`📊 Monthly salary request - Employee: ${employeeId}, Month: ${month}, TargetDate: ${targetDate}`);
    
    // Use targetDate if provided, otherwise use first day of the month
    const historicalLookupDate = targetDate || `${month}-01`;
    
    // Pass the historical lookup date to calculateMonthlySalary
    const result = await calculateMonthlySalary(parseInt(employeeId), month, historicalLookupDate);
    
    // Fetch employee info with hire_date to include in response
    const pool = require('../config/db');
    const [employee] = await pool.execute(
      `SELECT e.employee_id, ep.full_name, ep.nic_number, ep.name_with_initials, e.hire_date, e.category, e.gender, s.store_code
       FROM employees e 
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id 
       LEFT JOIN stores s ON e.store_id = s.store_id
       WHERE e.employee_id = ?`,
      [employeeId]
    );
    
    if (employee.length > 0) {
      result.employeeInfo = {
        employeeId: employee[0].employee_id,
        employeeName: employee[0].full_name || 'Unknown',
        name_with_initials: employee[0].name_with_initials || null,
        nicNumber: employee[0].nic_number || 'N/A',
        hireDate: employee[0].hire_date || 'N/A',
        category: employee[0].category,
        gender: employee[0].gender,
        storeCode: employee[0].store_code
      };
    }
    
    res.json({
      success: true,
      data: result
    });
  } catch (error) {
    console.error('Error in getMonthlySalary:', error);
    res.status(500).json({
      error: 'Failed to calculate salary',
      message: error.message
    });
  }
}
/**
 * Calculate salary for an employee for a date range
 */
async function getDateRangeSalary(req, res) {
  try {
    const { employeeId, startDate, endDate } = req.params;
    
    if (!employeeId || !startDate || !endDate) {
      return res.status(400).json({
        error: 'Employee ID, start date, and end date are required'
      });
    }
    
    const result = await calculateDateRangeSalary(parseInt(employeeId), startDate, endDate);
    
    // Fetch employee info with hire_date to include in response
    const pool = require('../config/db');
    const [employee] = await pool.execute(
      `SELECT e.employee_id, ep.full_name, ep.nic_number, e.hire_date, e.category, e.gender, s.store_code
       FROM employees e 
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id 
       LEFT JOIN stores s ON e.store_id = s.store_id
       WHERE e.employee_id = ?`,
      [employeeId]
    );
    
    if (employee.length > 0) {
      result.employeeInfo = {
        employeeId: employee[0].employee_id,
        employeeName: employee[0].full_name || 'Unknown',
        nicNumber: employee[0].nic_number || 'N/A',
        hireDate: employee[0].hire_date || 'N/A',
        category: employee[0].category,
        gender: employee[0].gender,
        storeCode: employee[0].store_code
      };
    }
    
    res.json({
      success: true,
      data: result
    });
  } catch (error) {
    console.error('Error in getDateRangeSalary:', error);
    res.status(500).json({
      error: 'Failed to calculate date range salary',
      message: error.message
    });
  }
}

/**
 * Calculate daily wages for all employees for a specific date
 */
async function getAllDailyWages(req, res) {
  try {
    const { date } = req.params;
    const pool = require('../config/db');
    
    console.log(`GET ALL DAILY WAGES CALLED - Date: ${date}`);
    
    // Get only employees with valid numeric employee IDs - INCLUDING NIC NUMBER AND HIRE DATE
    const [employees] = await pool.execute(
      `SELECT e.employee_id, ep.full_name, ep.nic_number, e.hire_date, e.category, e.gender, s.store_code
       FROM employees e 
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id 
       LEFT JOIN stores s ON e.store_id = s.store_id
       WHERE e.status = "Active" 
       AND e.employee_id IS NOT NULL 
       AND e.employee_id > 0 
       AND CAST(e.employee_id AS UNSIGNED) > 0
       ORDER BY e.employee_id`
    );

    console.log(`Found ${employees.length} employees with valid IDs`);
    
    const results = [];
    let totalWages = 0;
    let totalOT = 0;
    let totalDeductions = 0;
    let totalPresent = 0;
    let totalLate = 0;
    let totalHalfDay = 0;
    
    for (const employee of employees) {
      try {
        const employeeId = parseInt(employee.employee_id);
        
        if (isNaN(employeeId) || employeeId <= 0) {
          console.warn(`Skipping invalid employee ID: ${employee.employee_id}`);
          continue;
        }

        console.log(`Calculating wage for employee ${employeeId}`);
        const wage = await calculateDailyWage(employeeId, date);
        
        // Add employee info including NIC number and hire_date to the wage result
        wage.employeeInfo = {
          employeeId: employee.employee_id,
          employeeName: employee.full_name || 'Unknown',
          nicNumber: employee.nic_number || 'N/A',
          hireDate: employee.hire_date || 'N/A',
          category: employee.category,
          gender: employee.gender,
          storeCode: employee.store_code
        };
        
        // Add summary calculations
        if (wage.netWage > 0) totalPresent++;
        if (wage.isLate) totalLate++;
        if (wage.isHalfDay) totalHalfDay++;
        
        totalWages += wage.netWage || 0;
        totalOT += wage.overtimePay || 0;
        totalDeductions += wage.lateDeduction || 0;
        
        results.push(wage);
      } catch (error) {
        console.error(`Error calculating daily wage for employee ${employee.employee_id}:`, error);
        results.push({
          employeeInfo: {
            employeeId: employee.employee_id,
            employeeName: employee.full_name || 'Unknown',
            nicNumber: employee.nic_number || 'N/A',
            hireDate: employee.hire_date || 'N/A',
            category: employee.category,
            gender: employee.gender,
            storeCode: employee.store_code
          },
          error: error.message,
          date
        });
      }
    }
    
    console.log(`Returning ${results.length} daily wage results`);
    res.json({
      success: true,
      data: results,
      summary: {
        date,
        totalEmployees: employees.length,
        totalPresent,
        totalLate,
        totalHalfDay,
        totalWages: parseFloat(totalWages.toFixed(2)),
        totalOvertimePay: parseFloat(totalOT.toFixed(2)),
        totalDeductions: parseFloat(totalDeductions.toFixed(2)),
        netTotal: parseFloat((totalWages).toFixed(2))
      }
    });
  } catch (error) {
    console.error('Error in getAllDailyWages:', error);
    res.status(500).json({
      error: 'Failed to calculate daily wages',
      message: error.message
    });
  }
}

/**
 * Calculate salaries for all employees for a specific month with detailed breakdown
 */
/**
 * Calculate salaries for all employees for a specific month with detailed breakdown
 */
async function getAllMonthlySalaries(req, res) {
  try {
    const { month } = req.params;
    const pool = require('../config/db');
    
    console.log(`GET ALL MONTHLY SALARIES CALLED - Month: ${month}`);
    
    // Get all active employees with their personal info - INCLUDING NIC NUMBER AND HIRE DATE
    const [employees] = await pool.execute(
      `SELECT e.employee_id, ep.full_name, ep.nic_number, e.hire_date, e.category, e.gender, 
              s.store_code, s.store_name
       FROM employees e 
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id 
       LEFT JOIN stores s ON e.store_id = s.store_id
       WHERE e.status = "Active" AND e.employee_id IS NOT NULL
       ORDER BY e.employee_id`
    );

    console.log(`Found ${employees.length} active employees for monthly calculation`);
    
    const results = [];
    
    // Initialize summary totals
    let totalNetSalary = 0;
    let totalBaseWage = 0;
    let totalOvertimePay = 0;
    let totalDeductions = 0;
    let totalPresentDays = 0;
    let totalLateDays = 0;
    let totalHalfDays = 0;
    let totalOvertimeHours = 0;
    
    // Initialize day type summaries
    const summaryBreakdown = {
      weekday: {
        totalWorkDays: 0,
        totalPresentDays: 0,
        totalHalfDays: 0,
        totalLateDays: 0,
        totalAbsentDays: 0,
        totalOvertimeHours: 0,
        totalBaseWage: 0,
        totalOvertimePay: 0,
        totalLateDeduction: 0,
        totalLateMinutes: 0
      },
      weekend: {
        totalWorkDays: 0,
        totalPresentDays: 0,
        totalOvertimeHours: 0,
        totalBaseWage: 0,
        totalOvertimePay: 0,
        totalLateMinutes: 0
      },
      holiday: {
        totalWorkDays: 0,
        totalPresentDays: 0,
        totalOvertimeHours: 0,
        totalBaseWage: 0,
        totalOvertimePay: 0,
        totalLateMinutes: 0
      }
    };
    
    for (const employee of employees) {
      try {
        if (!employee.employee_id || isNaN(employee.employee_id)) {
          console.warn(`Skipping invalid employee ID: ${employee.employee_id}`);
          results.push({
            employeeInfo: {
              employeeId: employee.employee_id,
              employeeName: employee.full_name || 'Unknown',
              nicNumber: employee.nic_number || 'N/A',
              hireDate: employee.hire_date || 'N/A',
              category: employee.category,
              gender: employee.gender,
              storeCode: employee.store_code,
              storeName: employee.store_name
            },
            error: 'Invalid employee ID',
            month
          });
          continue;
        }

        const salary = await calculateMonthlySalary(parseInt(employee.employee_id), month);
        
        // Add employee info including NIC number and hire_date to the salary result
        salary.employeeInfo = {
          employeeId: employee.employee_id,
          employeeName: employee.full_name || 'Unknown',
          nicNumber: employee.nic_number || 'N/A',
          hireDate: employee.hire_date || 'N/A',
          category: employee.category,
          gender: employee.gender,
          storeCode: employee.store_code,
          storeName: employee.store_name
        };
        
        // Add to legacy totals for backward compatibility
        totalNetSalary += salary.netSalary || 0;
        totalBaseWage += salary.totalBaseWage || 0;
        totalOvertimePay += salary.totalOvertimePay || 0;
        totalDeductions += salary.totalLateDeduction || 0;
        totalPresentDays += salary.presentDays || 0;
        totalLateDays += salary.lateDays || 0;
        totalHalfDays += salary.halfDays || 0;
        totalOvertimeHours += salary.totalOvertimeHours || 0;
        
        // Add to day type summaries if the breakdown exists
        if (salary.weekdayBreakdown) {
          summaryBreakdown.weekday.totalWorkDays += salary.weekdayBreakdown.workDays || 0;
          summaryBreakdown.weekday.totalPresentDays += salary.weekdayBreakdown.presentDays || 0;
          summaryBreakdown.weekday.totalHalfDays += salary.weekdayBreakdown.halfDays || 0;
          summaryBreakdown.weekday.totalLateDays += salary.weekdayBreakdown.lateDays || 0;
          summaryBreakdown.weekday.totalAbsentDays += salary.weekdayBreakdown.absentDays || 0;
          summaryBreakdown.weekday.totalOvertimeHours += salary.weekdayBreakdown.totalOvertimeHours || 0;
          summaryBreakdown.weekday.totalBaseWage += salary.weekdayBreakdown.totalBaseWage || 0;
          summaryBreakdown.weekday.totalOvertimePay += salary.weekdayBreakdown.totalOvertimePay || 0;
          summaryBreakdown.weekday.totalLateDeduction += salary.weekdayBreakdown.totalLateDeduction || 0;
          summaryBreakdown.weekday.totalLateMinutes += salary.weekdayBreakdown.totalLateMinutes || 0;
        }
        
        if (salary.weekendBreakdown) {
          summaryBreakdown.weekend.totalWorkDays += salary.weekendBreakdown.workDays || 0;
          summaryBreakdown.weekend.totalPresentDays += salary.weekendBreakdown.presentDays || 0;
          summaryBreakdown.weekend.totalOvertimeHours += salary.weekendBreakdown.totalOvertimeHours || 0;
          summaryBreakdown.weekend.totalBaseWage += salary.weekendBreakdown.totalBaseWage || 0;
          summaryBreakdown.weekend.totalOvertimePay += salary.weekendBreakdown.totalOvertimePay || 0;
          summaryBreakdown.weekend.totalLateMinutes += salary.weekendBreakdown.totalLateMinutes || 0;
        }
        
        if (salary.holidayBreakdown) {
          summaryBreakdown.holiday.totalWorkDays += salary.holidayBreakdown.workDays || 0;
          summaryBreakdown.holiday.totalPresentDays += salary.holidayBreakdown.presentDays || 0;
          summaryBreakdown.holiday.totalOvertimeHours += salary.holidayBreakdown.totalOvertimeHours || 0;
          summaryBreakdown.holiday.totalBaseWage += salary.holidayBreakdown.totalBaseWage || 0;
          summaryBreakdown.holiday.totalOvertimePay += salary.holidayBreakdown.totalOvertimePay || 0;
          summaryBreakdown.holiday.totalLateMinutes += salary.holidayBreakdown.totalLateMinutes || 0;
        }
        
        results.push(salary);
      } catch (error) {
        console.error(`Error calculating salary for employee ${employee.employee_id}:`, error);
        results.push({
          employeeInfo: {
            employeeId: employee.employee_id,
            employeeName: employee.full_name || 'Unknown',
            nicNumber: employee.nic_number || 'N/A',
            hireDate: employee.hire_date || 'N/A',
            category: employee.category,
            gender: employee.gender,
            storeCode: employee.store_code,
            storeName: employee.store_name
          },
          error: error.message,
          month
        });
      }
    }
    
    // Round all breakdown totals
    Object.keys(summaryBreakdown).forEach(dayType => {
      Object.keys(summaryBreakdown[dayType]).forEach(key => {
        if (typeof summaryBreakdown[dayType][key] === 'number') {
          summaryBreakdown[dayType][key] = parseFloat(summaryBreakdown[dayType][key].toFixed(2));
        }
      });
    });
    
    res.json({
      success: true,
      data: results,
      summary: {
        month,
        totalEmployees: employees.length,
        
        // Legacy summary for backward compatibility
        totalPresentDays,
        totalLateDays,
        totalHalfDays,
        totalOvertimeHours: parseFloat(totalOvertimeHours.toFixed(2)),
        totalBaseWage: parseFloat(totalBaseWage.toFixed(2)),
        totalOvertimePay: parseFloat(totalOvertimePay.toFixed(2)),
        totalDeductions: parseFloat(totalDeductions.toFixed(2)),
        totalNetSalary: parseFloat(totalNetSalary.toFixed(2)),
        averageSalary: parseFloat((totalNetSalary / employees.length).toFixed(2)),
        
        // NEW: Day type breakdown summary
        dayTypeBreakdown: summaryBreakdown
      }
    });
  } catch (error) {
    console.error('Error in getAllMonthlySalaries:', error);
    res.status(500).json({
      error: 'Failed to calculate salaries',
      message: error.message
    });
  }
}

/**
 * Calculate salaries for all employees for a date range
 */
async function getAllDateRangeSalaries(req, res) {
  try {
    const { startDate, endDate } = req.params;
    const pool = require('../config/db');
    
    console.log(`GET ALL DATE RANGE SALARIES CALLED - From: ${startDate} To: ${endDate}`);
    
    // Validate date range
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (start > end) {
      return res.status(400).json({
        error: 'Start date cannot be after end date'
      });
    }
    
    // Get all active employees with complete information - INCLUDING HIRE DATE
    const [employees] = await pool.execute(
      `SELECT e.employee_id, e.personal_id, ep.full_name, ep.nic_number, 
              e.hire_date, e.category, e.gender, s.store_code, s.store_name
       FROM employees e 
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id 
       LEFT JOIN stores s ON e.store_id = s.store_id
       WHERE e.status = "Active" AND e.employee_id IS NOT NULL
       ORDER BY e.employee_id`
    );

    console.log(`Found ${employees.length} active employees for date range calculation`);
    
    const results = [];
    
    // Initialize comprehensive summary totals
    let totalNetSalary = 0;
    let totalBaseWage = 0;
    let totalOvertimePay = 0;
    let totalDeductions = 0;
    let totalPresentDays = 0;
    let totalLateDays = 0;
    let totalHalfDays = 0;
    let totalAbsentDays = 0;
    let totalOvertimeHours = 0;
    let totalDaysWithEstimatedOut = 0;
    let totalDaysWithNoRecords = 0;
    let totalDaysWithIncompleteRecords = 0;
    
    // Initialize day type summaries to match the new structure
    const summaryBreakdown = {
      weekday: {
        totalWorkDays: 0,
        totalPresentDays: 0,
        totalHalfDays: 0,
        totalLateDays: 0,
        totalAbsentDays: 0,
        totalOvertimeHours: 0,
        totalBaseWage: 0,
        totalOvertimePay: 0,
        totalLateDeduction: 0,
        totalLateMinutes: 0,
        averageLateMinutes: 0
      },
      weekend: {
        totalWorkDays: 0,
        totalPresentDays: 0,
        totalOvertimeHours: 0,
        totalBaseWage: 0,
        totalOvertimePay: 0,
        totalLateMinutes: 0
      },
      holiday: {
        totalWorkDays: 0,
        totalPresentDays: 0,
        totalOvertimeHours: 0,
        totalBaseWage: 0,
        totalOvertimePay: 0,
        totalLateMinutes: 0
      }
    };
    
    // Track attendance statistics
    let totalWorkingDaysExpected = 0;
    let totalWorkingDaysActual = 0;
    
    for (const employee of employees) {
      try {
        if (!employee.employee_id || isNaN(employee.employee_id)) {
          console.warn(`Skipping invalid employee ID: ${employee.employee_id}`);
          continue;
        }

        const salary = await calculateDateRangeSalary(parseInt(employee.employee_id), startDate, endDate);
        
        // The salary calculation now returns comprehensive employee info, but we can override if needed
        salary.employeeInfo = {
          employeeId: employee.employee_id,
          personalId: employee.personal_id,
          employeeName: salary.employeeName || employee.full_name || 'Unknown',
          nicNumber: salary.nicNumber || employee.nic_number || 'N/A',
          hireDate: employee.hire_date || 'N/A',
          category: salary.category || employee.category,
          gender: salary.gender || employee.gender,
          storeCode: salary.storeCode || employee.store_code,
          storeName: salary.storeName || employee.store_name
        };
        
        // Add to comprehensive totals
        totalNetSalary += salary.netSalary || 0;
        totalBaseWage += salary.totalBaseWage || 0;
        totalOvertimePay += salary.totalOvertimePay || 0;
        totalDeductions += salary.totalLateDeduction || 0;
        totalOvertimeHours += salary.totalOvertimeHours || 0;
        totalDaysWithEstimatedOut += salary.daysWithEstimatedOut || 0;
        totalDaysWithNoRecords += salary.daysWithNoRecords || 0;
        totalDaysWithIncompleteRecords += salary.daysWithIncompleteRecords || 0;
        
        // Legacy fields for backward compatibility
        totalPresentDays += salary.presentDays || 0;
        totalLateDays += salary.lateDays || 0;
        totalHalfDays += salary.halfDays || 0;
        totalAbsentDays += salary.absentDays || 0;
        
        // Add to working days tracking
        totalWorkingDaysExpected += salary.totalDaysInRange || 0;
        totalWorkingDaysActual += salary.totalWorkingDays || 0;
        
        // Add to day type summaries using the new breakdown structure
        if (salary.weekdayBreakdown) {
          const wb = salary.weekdayBreakdown;
          summaryBreakdown.weekday.totalWorkDays += wb.workDays || 0;
          summaryBreakdown.weekday.totalPresentDays += wb.presentDays || 0;
          summaryBreakdown.weekday.totalHalfDays += wb.halfDays || 0;
          summaryBreakdown.weekday.totalLateDays += wb.lateDays || 0;
          summaryBreakdown.weekday.totalAbsentDays += wb.absentDays || 0;
          summaryBreakdown.weekday.totalOvertimeHours += wb.totalOvertimeHours || 0;
          summaryBreakdown.weekday.totalBaseWage += wb.totalBaseWage || 0;
          summaryBreakdown.weekday.totalOvertimePay += wb.totalOvertimePay || 0;
          summaryBreakdown.weekday.totalLateDeduction += wb.totalLateDeduction || 0;
          summaryBreakdown.weekday.totalLateMinutes += wb.totalLateMinutes || 0;
        }
        
        if (salary.weekendBreakdown) {
          const wd = salary.weekendBreakdown;
          summaryBreakdown.weekend.totalWorkDays += wd.workDays || 0;
          summaryBreakdown.weekend.totalPresentDays += wd.presentDays || 0;
          summaryBreakdown.weekend.totalOvertimeHours += wd.totalOvertimeHours || 0;
          summaryBreakdown.weekend.totalBaseWage += wd.totalBaseWage || 0;
          summaryBreakdown.weekend.totalOvertimePay += wd.totalOvertimePay || 0;
          summaryBreakdown.weekend.totalLateMinutes += wd.totalLateMinutes || 0;
        }
        
        if (salary.holidayBreakdown) {
          const hb = salary.holidayBreakdown;
          summaryBreakdown.holiday.totalWorkDays += hb.workDays || 0;
          summaryBreakdown.holiday.totalPresentDays += hb.presentDays || 0;
          summaryBreakdown.holiday.totalOvertimeHours += hb.totalOvertimeHours || 0;
          summaryBreakdown.holiday.totalBaseWage += hb.totalBaseWage || 0;
          summaryBreakdown.holiday.totalOvertimePay += hb.totalOvertimePay || 0;
          summaryBreakdown.holiday.totalLateMinutes += hb.totalLateMinutes || 0;
        }
        
        results.push(salary);
      } catch (error) {
        console.error(`Error calculating salary for employee ${employee.employee_id}:`, error);
        results.push({
          employeeInfo: {
            employeeId: employee.employee_id,
            personalId: employee.personal_id,
            employeeName: employee.full_name || 'Unknown',
            nicNumber: employee.nic_number || 'N/A',
            hireDate: employee.hire_date || 'N/A',
            category: employee.category,
            gender: employee.gender,
            storeCode: employee.store_code,
            storeName: employee.store_name
          },
          error: error.message,
          startDate,
          endDate,
          status: 'Error'
        });
      }
    }
    
    // Calculate number of days in the range
    const totalDaysInRange = Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1;
    
    // Calculate average late minutes for weekdays
    if (summaryBreakdown.weekday.totalLateDays > 0) {
      summaryBreakdown.weekday.averageLateMinutes = parseFloat(
        (summaryBreakdown.weekday.totalLateMinutes / summaryBreakdown.weekday.totalLateDays).toFixed(2)
      );
    }
    
    // Round all breakdown totals
    Object.keys(summaryBreakdown).forEach(dayType => {
      Object.keys(summaryBreakdown[dayType]).forEach(key => {
        if (typeof summaryBreakdown[dayType][key] === 'number' && key !== 'averageLateMinutes') {
          summaryBreakdown[dayType][key] = parseFloat(summaryBreakdown[dayType][key].toFixed(2));
        }
      });
    });
    
    // Calculate overall attendance percentage
    const totalWeekdayWorkDays = summaryBreakdown.weekday.totalWorkDays;
    const totalWeekdayPresentDays = summaryBreakdown.weekday.totalPresentDays + summaryBreakdown.weekday.totalHalfDays;
    const overallAttendancePercentage = totalWeekdayWorkDays > 0 
      ? parseFloat(((totalWeekdayPresentDays / totalWeekdayWorkDays) * 100).toFixed(2))
      : 0;
    
    res.json({
      success: true,
      data: results,
      summary: {
        dateRange: {
          startDate,
          endDate,
          totalDaysInRange,
          totalEmployees: employees.length
        },
        
        // Overall statistics
        overallStats: {
          totalWorkingDaysExpected,
          totalWorkingDaysActual,
          overallAttendancePercentage,
          totalDaysWithEstimatedOut,
          totalDaysWithNoRecords,
          totalDaysWithIncompleteRecords
        },
        
        // Financial summary
        financialSummary: {
          totalBaseWage: parseFloat(totalBaseWage.toFixed(2)),
          totalOvertimePay: parseFloat(totalOvertimePay.toFixed(2)),
          totalSalary: parseFloat((totalBaseWage + totalOvertimePay).toFixed(2)),
          totalDeductions: parseFloat(totalDeductions.toFixed(2)),
          totalNetSalary: parseFloat(totalNetSalary.toFixed(2)),
          averageNetSalary: employees.length > 0 ? parseFloat((totalNetSalary / employees.length).toFixed(2)) : 0
        },
        
        // Legacy summary for backward compatibility
        legacy: {
          totalPresentDays,
          totalLateDays,
          totalHalfDays,
          totalAbsentDays,
          totalOvertimeHours: parseFloat(totalOvertimeHours.toFixed(2)),
          totalBaseWage: parseFloat(totalBaseWage.toFixed(2)),
          totalOvertimePay: parseFloat(totalOvertimePay.toFixed(2)),
          totalDeductions: parseFloat(totalDeductions.toFixed(2)),
          totalNetSalary: parseFloat(totalNetSalary.toFixed(2)),
          averageSalary: employees.length > 0 ? parseFloat((totalNetSalary / employees.length).toFixed(2)) : 0
        },
        
        // Day type breakdown summary - matches the new structure
        dayTypeBreakdown: summaryBreakdown
      }
    });
  } catch (error) {
    console.error('Error in getAllDateRangeSalaries:', error);
    res.status(500).json({
      error: 'Failed to calculate date range salaries',
      message: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
}

/**
 * Get salary breakdown by category for a month
 */
async function getSalaryBreakdownByCategory(req, res) {
  try {
    const { month } = req.params;
    const pool = require('../config/db');
    
    // Get all active employees grouped by category - INCLUDING NIC NUMBER AND HIRE DATE
    const [employees] = await pool.execute(
      `SELECT e.employee_id, ep.full_name, ep.nic_number, e.hire_date, e.category, e.gender, s.store_code
       FROM employees e 
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id 
       LEFT JOIN stores s ON e.store_id = s.store_id
       WHERE e.status = "Active" AND e.employee_id IS NOT NULL
       ORDER BY e.category, e.employee_id`
    );

    const categoryBreakdown = {};
    
    for (const employee of employees) {
      try {
        if (!employee.employee_id || isNaN(employee.employee_id)) continue;

        const salary = await calculateMonthlySalary(parseInt(employee.employee_id), month);
        
        // Add employee info including NIC number and hire_date to the salary result
        salary.employeeInfo = {
          employeeId: employee.employee_id,
          employeeName: employee.full_name || 'Unknown',
          nicNumber: employee.nic_number || 'N/A',
          hireDate: employee.hire_date || 'N/A',
          category: employee.category,
          gender: employee.gender,
          storeCode: employee.store_code
        };
        
        const category = employee.category || 'Unknown';
        if (!categoryBreakdown[category]) {
          categoryBreakdown[category] = {
            employees: [],
            totals: {
              count: 0,
              totalNetSalary: 0,
              totalBaseWage: 0,
              totalOvertimePay: 0,
              totalDeductions: 0,
              totalPresentDays: 0,
              totalLateDays: 0,
              totalHalfDays: 0,
              totalOvertimeHours: 0
            }
          };
        }
        
        categoryBreakdown[category].employees.push(salary);
        categoryBreakdown[category].totals.count++;
        categoryBreakdown[category].totals.totalNetSalary += salary.netSalary || 0;
        categoryBreakdown[category].totals.totalBaseWage += salary.totalBaseWage || 0;
        categoryBreakdown[category].totals.totalOvertimePay += salary.totalOvertimePay || 0;
        categoryBreakdown[category].totals.totalDeductions += salary.totalDeductions || 0;
        categoryBreakdown[category].totals.totalPresentDays += salary.presentDays || 0;
        categoryBreakdown[category].totals.totalLateDays += salary.lateDays || 0;
        categoryBreakdown[category].totals.totalHalfDays += salary.halfDays || 0;
        categoryBreakdown[category].totals.totalOvertimeHours += salary.totalOvertimeHours || 0;
        
      } catch (error) {
        console.error(`Error calculating salary for employee ${employee.employee_id}:`, error);
      }
    }
    
    // Round all totals
    Object.keys(categoryBreakdown).forEach(category => {
      const totals = categoryBreakdown[category].totals;
      Object.keys(totals).forEach(key => {
        if (key !== 'count') {
          totals[key] = parseFloat(totals[key].toFixed(2));
        }
      });
    });
    
    res.json({
      success: true,
      data: categoryBreakdown,
      month
    });
  } catch (error) {
    console.error('Error in getSalaryBreakdownByCategory:', error);
    res.status(500).json({
      error: 'Failed to get salary breakdown by category',
      message: error.message
    });
  }
}

/**
 * Get monthly salary by NIC number
 */
async function getMonthlySalaryByNIC(req, res) {
  try {
    const { nicNumber, month } = req.params;
    
    if (!nicNumber || !month) {
      return res.status(400).json({
        error: 'NIC Number and month are required'
      });
    }
    
    const pool = require('../config/db');
    
    // Find employee by NIC number
    const [employees] = await pool.execute(
      `SELECT e.employee_id, e.hire_date 
       FROM employees e 
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id 
       WHERE ep.nic_number = ? AND e.status = "Active"`,
      [nicNumber]
    );
    
    if (employees.length === 0) {
      return res.status(404).json({
        error: 'Employee not found with the provided NIC number'
      });
    }
    
    const employeeId = employees[0].employee_id;
    
    // Calculate monthly salary
    const result = await calculateMonthlySalary(parseInt(employeeId), month);
    
    // Add hire_date to result
    result.employeeInfo = {
      ...result.employeeInfo,
      hireDate: employees[0].hire_date || 'N/A'
    };
    
    res.json({
      success: true,
      data: result
    });
  } catch (error) {
    console.error('Error in getMonthlySalaryByNIC:', error);
    res.status(500).json({
      error: 'Failed to calculate salary by NIC',
      message: error.message
    });
  }
}

async function updateEmployeeTime(req, res) {
  try {
    const { employeeId, date, arrivalTime, departureTime, reason } = req.body;

    // Validate required fields
    if (!employeeId || !date) {
      return res.status(400).json({
        success: false,
        error: 'Employee ID and date are required'
      });
    }

    if (!arrivalTime && !departureTime) {
      return res.status(400).json({
        success: false,
        error: 'At least arrival time or departure time must be provided'
      });
    }

    const pool = require('../config/db');

    // Check if employee exists
    const [employee] = await pool.execute(
      'SELECT employee_id FROM employees WHERE employee_id = ? AND status = "Active"',
      [employeeId]
    );

    if (employee.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Employee not found'
      });
    }

    // 1️⃣ Delete old ADMIN_ADJUSTMENT and Company Sync punches for this date
    await pool.execute(
      `DELETE FROM employee_attendance 
       WHERE employee_id = ? 
       AND DATE(punch_time) = DATE(?) 
       AND device_name IN ('ADMIN_ADJUSTMENT', 'Company Sync')`,
      [employeeId, date]
    );

    let recordsUpdated = 0;
    const updatedPunches = [];

    // 2️⃣ Insert new IN punch
    if (arrivalTime) {
      const arrivalDateTime = `${date} ${arrivalTime}`;
      const [result] = await pool.execute(
        `INSERT INTO employee_attendance 
         (employee_id, punch_time, device_name, punch_type, created_at, updated_at)
         VALUES (?, ?, 'ADMIN_ADJUSTMENT', 'IN', NOW(), NOW())`,
        [employeeId, arrivalDateTime]
      );
      recordsUpdated += result.affectedRows;
      updatedPunches.push({ type: 'IN', action: 'inserted' });
    }

    // 3️⃣ Insert new OUT punch
    if (departureTime) {
      const departureDateTime = `${date} ${departureTime}`;
      const [result] = await pool.execute(
        `INSERT INTO employee_attendance 
         (employee_id, punch_time, device_name, punch_type, created_at, updated_at)
         VALUES (?, ?, 'ADMIN_ADJUSTMENT', 'OUT', NOW(), NOW())`,
        [employeeId, departureDateTime]
      );
      recordsUpdated += result.affectedRows;
      updatedPunches.push({ type: 'OUT', action: 'inserted' });
    }

    // 4️⃣ Log admin action
    console.log(`ADMIN TIME UPDATE - Employee: ${employeeId}, Date: ${date}, Arrival: ${arrivalTime || 'N/A'}, Departure: ${departureTime || 'N/A'}, Reason: ${reason || 'N/A'}, Timestamp: ${new Date().toISOString()}`);

    res.json({
      success: true,
      message: 'Employee punch time updated successfully',
      data: {
        employeeId,
        date,
        arrivalTime,
        departureTime,
        reason: reason || null,
        recordsUpdated,
        updatedPunches
      }
    });

  } catch (error) {
    console.error('Error updating employee punch time:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update employee punch time',
      message: error.message
    });
  }
}


// Add new advance payment
async function addEmployeeAdvance(req, res) {
  try {
    const { employeeId, amount, advanceDate, reason, createdBy } = req.body;
    
    if (!employeeId || !amount || !advanceDate || !createdBy) {
      return res.status(400).json({
        error: 'Employee ID, amount, advance date, and created by are required'
      });
    }

    const pool = require('../config/db');
    
    const [result] = await pool.execute(
      `INSERT INTO employee_advances (employee_id, amount, advance_date, reason, created_by) 
       VALUES (?, ?, ?, ?, ?)`,
      [employeeId, amount, advanceDate, reason || '', createdBy]
    );

    res.json({
      success: true,
      message: 'Advance payment added successfully',
      data: {
        id: result.insertId,
        employeeId,
        amount,
        advanceDate,
        reason
      }
    });
  } catch (error) {
    console.error('Error adding employee advance:', error);
    res.status(500).json({
      error: 'Failed to add advance payment',
      message: error.message
    });
  }
}

// Get all advances for one employee
async function getEmployeeAdvances(req, res) {
  try {
    const { employeeId } = req.params;
    
    if (!employeeId) {
      return res.status(400).json({
        error: 'Employee ID is required'
      });
    }

    const pool = require('../config/db');
    
    const [advances] = await pool.execute(
      `SELECT ea.*, ep.full_name as employee_name, e.hire_date
       FROM employee_advances ea
       LEFT JOIN employees e ON ea.employee_id = e.employee_id
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id
       WHERE ea.employee_id = ?
       ORDER BY ea.advance_date DESC`,
      [employeeId]
    );

    res.json({
      success: true,
      data: advances
    });
  } catch (error) {
    console.error('Error getting employee advances:', error);
    res.status(500).json({
      error: 'Failed to get advance payments',
      message: error.message
    });
  }
}

// Delete advance
async function deleteEmployeeAdvance(req, res) {
  try {
    const { advanceId } = req.params;
    
    if (!advanceId) {
      return res.status(400).json({
        error: 'Advance ID is required'
      });
    }

    const pool = require('../config/db');
    
    const [result] = await pool.execute(
      `DELETE FROM employee_advances WHERE id = ?`,
      [advanceId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        error: 'Advance record not found'
      });
    }

    res.json({
      success: true,
      message: 'Advance payment deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting employee advance:', error);
    res.status(500).json({
      error: 'Failed to delete advance payment',
      message: error.message
    });
  }
}

// Helper functions for getAllMonthlySalaries
function getEmployeeInfo(employee) {
  return {
    employeeId: employee.employee_id,
    employeeName: employee.full_name || 'Unknown',
    nicNumber: employee.nic_number || 'N/A',
    hireDate: employee.hire_date || 'N/A',
    category: employee.category,
    gender: employee.gender,
    storeCode: employee.store_code,
    storeName: employee.store_name
  };
}

async function processEmployeeSalary(employee, month) {
  if (!employee.employee_id || isNaN(employee.employee_id)) {
    return {
      employeeInfo: getEmployeeInfo(employee),
      error: 'Invalid employee ID',
      month
    };
  }

  const salary = await calculateMonthlySalary(parseInt(employee.employee_id), month);
  salary.employeeInfo = getEmployeeInfo(employee);
  return salary;
}

function addToSummary(summary, data) {
  Object.keys(summary).forEach(key => {
    if (typeof summary[key] === 'number' && typeof data[key] === 'number') {
      summary[key] += data[key];
    }
  });
}

// New function to get employee hire date
async function getEmployeeHireDate(req, res) {
  try {
    const { employeeId } = req.params;
    
    if (!employeeId) {
      return res.status(400).json({
        error: 'Employee ID is required'
      });
    }
    
    const pool = require('../config/db');
    
    const [employees] = await pool.execute(
      `SELECT e.employee_id, ep.full_name, ep.nic_number, e.hire_date, e.category, e.gender, s.store_code
       FROM employees e 
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id 
       LEFT JOIN stores s ON e.store_id = s.store_id
       WHERE e.employee_id = ? AND e.status = "Active"`,
      [employeeId]
    );
    
    if (employees.length === 0) {
      return res.status(404).json({
        error: 'Employee not found'
      });
    }
    
    res.json({
      success: true,
      data: {
        employeeId: employees[0].employee_id,
        employeeName: employees[0].full_name || 'Unknown',
        nicNumber: employees[0].nic_number || 'N/A',
        hireDate: employees[0].hire_date || 'N/A',
        category: employees[0].category,
        gender: employees[0].gender,
        storeCode: employees[0].store_code
      }
    });
  } catch (error) {
    console.error('Error in getEmployeeHireDate:', error);
    res.status(500).json({
      error: 'Failed to get employee hire date',
      message: error.message
    });
  }
}

// New function to get all employees with hire dates
async function getAllEmployeesWithHireDates(req, res) {
  try {
    const pool = require('../config/db');
    
    const [employees] = await pool.execute(
      `SELECT e.employee_id, ep.full_name, ep.nic_number, e.hire_date, e.category, e.gender, 
              s.store_code, s.store_name, e.status
       FROM employees e 
       LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id 
       LEFT JOIN stores s ON e.store_id = s.store_id
       ORDER BY e.employee_id`
    );
    
    res.json({
      success: true,
      data: employees
    });
  } catch (error) {
    console.error('Error in getAllEmployeesWithHireDates:', error);
    res.status(500).json({
      error: 'Failed to get employees with hire dates',
      message: error.message
    });
  }
}

module.exports = {
  getDailyWage,
  getMonthlySalary,
  getDateRangeSalary,
  getAllDailyWages,
  getAllMonthlySalaries,
  getAllDateRangeSalaries,
  getSalaryBreakdownByCategory,
  getMonthlySalaryByNIC,
  addEmployeeAdvance,
  getEmployeeAdvances,
  deleteEmployeeAdvance,
  updateEmployeeTime,
  getEmployeeLoanDeductions: getEmployeeLoanDeductionsController,
  processSalaryPayment: processSalaryPaymentController,
  updateLoanInstallment: updateLoanInstallmentController,
  getEmployeeHireDate, // New function
  getAllEmployeesWithHireDates // New function
};