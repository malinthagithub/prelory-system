const db = require("../config/db");

const attcontrollers = {
  // Get new employees who completed their first month
  getNewEmployeesFirstMonth: async (req, res) => {
    try {
      const query = `
        SELECT 
          ep.personal_id,
          ep.nic_number,
          ep.full_name,
          ep.email,
          ep.date_of_birth,
          ea.employee_id,
          MIN(ea.punch_time) as first_punch_date,
          DATEDIFF(CURDATE(), DATE(MIN(ea.punch_time))) as days_since_join
        FROM employee_personal ep
        INNER JOIN employees e ON ep.personal_id = e.personal_id
        INNER JOIN employee_attendance ea ON e.employee_id = ea.employee_id
        GROUP BY ep.personal_id, ep.nic_number, ep.full_name, ep.email, ep.date_of_birth, ea.employee_id
        HAVING DATEDIFF(CURDATE(), DATE(MIN(ea.punch_time))) BETWEEN 30 AND 36;
      `;
      
      const [newEmployees] = await db.execute(query);

      if (newEmployees.length === 0) {
        return res.status(200).json({
          success: true,
          message: "No new employees completed their first month yet",
          data: []
        });
      }

      // Calculate attendance percentage for each new employee
      const employeesWithAttendance = await Promise.all(
        newEmployees.map(async (employee) => {
          const attendanceData = await calculateAttendancePercentage(employee.employee_id);
          return {
            ...employee,
            attendance_percentage: attendanceData.percentage,
            present_days: attendanceData.presentDays,
            total_working_days: attendanceData.totalWorkingDays,
            total_calendar_days: attendanceData.totalCalendarDays,
            weekend_holiday_days: attendanceData.weekendHolidayDays,
            notification_message: `New employee ${employee.full_name} completed first month with ${attendanceData.percentage}% attendance`
          };
        })
      );

      res.status(200).json({
        success: true,
        message: "New employees first month report generated",
        data: employeesWithAttendance
      });

    } catch (error) {
      console.error("Error fetching new employees:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error",
        error: error.message
      });
    }
  },

  // Get detailed attendance report for a specific employee
  getEmployeeAttendanceReport: async (req, res) => {
    try {
      const { employeeId } = req.params;
      const { startDate, endDate } = req.query;

      const attendanceData = await calculateAttendancePercentage(employeeId, startDate, endDate);
      const attendanceDetails = await getAttendanceDetails(employeeId, startDate, endDate);

      res.status(200).json({
        success: true,
        data: {
          employee_id: parseInt(employeeId),
          attendance_percentage: attendanceData.percentage,
          total_working_days: attendanceData.totalWorkingDays,
          present_days: attendanceData.presentDays,
          total_calendar_days: attendanceData.totalCalendarDays,
          weekend_holiday_days: attendanceData.weekendHolidayDays,
          ...attendanceDetails
        }
      });

    } catch (error) {
      console.error("Error fetching attendance report:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error",
        error: error.message
      });
    }
  },

  // Send notifications to admin about new employees
  sendNewEmployeeNotifications: async (req, res) => {
    try {
      // Get new employees who completed first month
      const query = `
        SELECT 
          ep.personal_id,
          ep.nic_number,
          ep.full_name,
          ep.email,
          ep.date_of_birth,
          ea.employee_id,
          MIN(ea.punch_time) as first_punch_date
        FROM employee_personal ep
        INNER JOIN employees e ON ep.personal_id = e.personal_id
        INNER JOIN employee_attendance ea ON e.employee_id = ea.employee_id
        GROUP BY ep.personal_id, ea.employee_id
        HAVING first_punch_date <= DATE_SUB(NOW(), INTERVAL 1 MONTH)
        AND first_punch_date >= DATE_SUB(NOW(), INTERVAL 35 DAY)
      `;

      const [newEmployees] = await db.execute(query);
      
      if (newEmployees.length === 0) {
        return res.status(200).json({
          success: true,
          message: "No notifications to send",
          data: []
        });
      }

      // Calculate attendance percentage and prepare notifications
      const employeesWithAttendance = await Promise.all(
        newEmployees.map(async (employee) => {
          const attendanceData = await calculateAttendancePercentage(employee.employee_id);
          return {
            ...employee,
            attendance_percentage: attendanceData.percentage,
            total_working_days: attendanceData.totalWorkingDays,
            present_days: attendanceData.presentDays,
            total_calendar_days: attendanceData.totalCalendarDays,
            weekend_holiday_days: attendanceData.weekendHolidayDays
          };
        })
      );

      // Send notifications
      const notifications = await sendNotificationsToAdmin(employeesWithAttendance);

      res.status(200).json({
        success: true,
        message: "Notifications sent successfully",
        data: {
          employees: employeesWithAttendance,
          notifications_sent: notifications.length
        }
      });

    } catch (error) {
      console.error("Error sending notifications:", error);
      res.status(500).json({
        success: false,
        message: "Error sending notifications",
        error: error.message
      });
    }
  },

  // Get monthly attendance report for all employees
  getMonthlyReport: async (req, res) => {
    try {
      const { month, year } = req.query;
      const currentDate = new Date();
      const targetMonth = month || currentDate.getMonth() + 1;
      const targetYear = year || currentDate.getFullYear();

      // Get all employees
      const employeesQuery = `
        SELECT 
          e.employee_id,
          ep.full_name,
          ep.nic_number,
          MIN(ea.punch_time) as join_date
        FROM employees e
        INNER JOIN employee_personal ep ON e.personal_id = ep.personal_id
        LEFT JOIN employee_attendance ea ON e.employee_id = ea.employee_id
        GROUP BY e.employee_id, ep.full_name, ep.nic_number
      `;

      const [employees] = await db.execute(employeesQuery);

      // Calculate attendance for each employee
      const employeesWithAttendance = await Promise.all(
        employees.map(async (employee) => {
          const startDate = `${targetYear}-${targetMonth.toString().padStart(2, '0')}-01`;
          const endDate = new Date(targetYear, targetMonth, 0).toISOString().split('T')[0];
          
          const attendanceData = await calculateAttendancePercentage(
            employee.employee_id, 
            startDate, 
            endDate
          );

          return {
            employee_id: employee.employee_id,
            full_name: employee.full_name,
            nic_number: employee.nic_number,
            total_working_days: attendanceData.totalWorkingDays,
            present_days: attendanceData.presentDays,
            total_calendar_days: attendanceData.totalCalendarDays,
            weekend_holiday_days: attendanceData.weekendHolidayDays,
            attendance_percentage: attendanceData.percentage
          };
        })
      );

      res.status(200).json({
        success: true,
        data: {
          month: targetMonth,
          year: targetYear,
          employees: employeesWithAttendance.sort((a, b) => b.attendance_percentage - a.attendance_percentage)
        }
      });

    } catch (error) {
      console.error("Error fetching monthly report:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error",
        error: error.message
      });
    }
  }
};

// Helper function to get present days - Count ALL days with IN punch (including weekends/holidays)
async function getPresentDays(employeeId, startDate, endDate) {
  try {
    const query = `
      SELECT COUNT(DISTINCT DATE(punch_time)) as present_days
      FROM employee_attendance 
      WHERE employee_id = ? 
        AND DATE(punch_time) BETWEEN ? AND ?
        AND punch_type = 'IN'
    `;
    
    const [result] = await db.execute(query, [employeeId, startDate, endDate]);
    return result[0].present_days;
  } catch (error) {
    console.error("Error getting present days:", error);
    throw error;
  }
}

// Helper function to calculate total calendar days in period
async function getTotalCalendarDays(startDate, endDate) {
  try {
    const start = new Date(startDate);
    const end = new Date(endDate);
    const diffTime = Math.abs(end - start);
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1; // +1 to include both start and end dates
    return diffDays;
  } catch (error) {
    console.error("Error calculating calendar days:", error);
    throw error;
  }
}

// Helper function to calculate weekend and holiday days
async function getWeekendHolidayDays(startDate, endDate) {
  try {
    // Get holidays
    const holidaysQuery = `
      SELECT holiday_date 
      FROM public_holidays 
      WHERE holiday_date BETWEEN ? AND ?
    `;
    const [holidays] = await db.execute(holidaysQuery, [startDate, endDate]);
    const holidayDates = holidays.map(h => h.holiday_date.toISOString().split('T')[0]);

    // Calculate weekend days
    let weekendHolidayCount = 0;
    const currentDate = new Date(startDate);
    const end = new Date(endDate);

    while (currentDate <= end) {
      const dayOfWeek = currentDate.getDay();
      const dateString = currentDate.toISOString().split('T')[0];
      
      // Count weekends (Saturday=6, Sunday=0) AND holidays
      if (dayOfWeek === 0 || dayOfWeek === 6 || holidayDates.includes(dateString)) {
        weekendHolidayCount++;
      }
      currentDate.setDate(currentDate.getDate() + 1);
    }

    return weekendHolidayCount;
  } catch (error) {
    console.error("Error calculating weekend/holiday days:", error);
    throw error;
  }
}

// Helper function to calculate total working days (excluding weekends and holidays)
async function getTotalWorkingDays(startDate, endDate, joinDate = null) {
  try {
    // Adjust start date if join date is later
    const actualStartDate = joinDate && new Date(joinDate) > new Date(startDate) 
      ? joinDate 
      : startDate;

    const totalCalendarDays = await getTotalCalendarDays(actualStartDate, endDate);
    const weekendHolidayDays = await getWeekendHolidayDays(actualStartDate, endDate);
    const totalWorkingDays = totalCalendarDays - weekendHolidayDays;

    return totalWorkingDays;
  } catch (error) {
    console.error("Error calculating working days:", error);
    throw error;
  }
}

// CORRECTED: Main attendance calculation function - EXACTLY 30 DAYS FROM JOIN DATE
async function calculateAttendancePercentage(employeeId, startDate = null, endDate = null) {
  try {
    // Get date range
    let actualStartDate = startDate;
    let actualEndDate = endDate;
    let joinDate = null;

    if (!startDate || !endDate) {
      // Default to first month calculation - EXACTLY 30 DAYS from join date
      const firstPunchQuery = `
        SELECT MIN(DATE(punch_time)) as first_day 
        FROM employee_attendance 
        WHERE employee_id = ?
      `;
      const [firstPunch] = await db.execute(firstPunchQuery, [employeeId]);
      
      if (!firstPunch[0].first_day) {
        return { 
          percentage: 0, 
          presentDays: 0, 
          totalWorkingDays: 0,
          totalCalendarDays: 0,
          weekendHolidayDays: 0,
          startDate: null,
          endDate: null
        };
      }
      
      joinDate = firstPunch[0].first_day;
      const firstDay = new Date(joinDate);
      
      // CORRECTED: Calculate exactly 30 days from join date
      const lastDay = new Date(firstDay);
      lastDay.setDate(firstDay.getDate() + 29); // +29 to get 30 days total (including start date)
      
      actualStartDate = firstDay.toISOString().split('T')[0];
      actualEndDate = lastDay.toISOString().split('T')[0];
    }

    // Get all required data
    const totalCalendarDays = await getTotalCalendarDays(actualStartDate, actualEndDate);
    const weekendHolidayDays = await getWeekendHolidayDays(actualStartDate, actualEndDate);
    const totalWorkingDays = await getTotalWorkingDays(actualStartDate, actualEndDate, joinDate);
    const presentDays = await getPresentDays(employeeId, actualStartDate, actualEndDate);

    // Calculate percentage with cap at 100%
    let percentage = 0;
    if (totalWorkingDays > 0) {
      percentage = (presentDays / totalWorkingDays) * 100;
      percentage = Math.min(Math.round(percentage), 100); // Cap at 100%
    }

    // Debug logging
    console.log(`Employee ${employeeId}:`);
    console.log(`Join Date: ${joinDate}`);
    console.log(`Period: ${actualStartDate} to ${actualEndDate}`);
    console.log(`Total Calendar Days: ${totalCalendarDays}`);
    console.log(`Weekend/Holiday Days: ${weekendHolidayDays}`);
    console.log(`Total Working Days: ${totalWorkingDays}`);
    console.log(`Present Days: ${presentDays}`);
    console.log(`Percentage: ${percentage}%`);

    return {
      percentage: percentage,
      presentDays: presentDays,
      totalWorkingDays: totalWorkingDays,
      totalCalendarDays: totalCalendarDays,
      weekendHolidayDays: weekendHolidayDays,
      startDate: actualStartDate,
      endDate: actualEndDate,
      joinDate: joinDate
    };

  } catch (error) {
    console.error("Error calculating attendance percentage:", error);
    throw error;
  }
}

// CORRECTED: Helper function to get working days information
async function getWorkingDaysInfo(employeeId, startDate = null, endDate = null, joinDate = null) {
  try {
    if (!startDate || !endDate) {
      // Get first punch date for the employee
      const firstPunchQuery = `
        SELECT MIN(DATE(punch_time)) as first_day 
        FROM employee_attendance 
        WHERE employee_id = ?
      `;
      const [firstPunch] = await db.execute(firstPunchQuery, [employeeId]);
      
      if (!firstPunch[0].first_day) {
        return { 
          totalWorkingDays: 0, 
          presentDays: 0,
          totalCalendarDays: 0,
          weekendHolidayDays: 0
        };
      }
      
      joinDate = firstPunch[0].first_day;
      const firstDay = new Date(joinDate);
      
      // CORRECTED: Calculate exactly 30 days from join date
      const lastDay = new Date(firstDay);
      lastDay.setDate(firstDay.getDate() + 29); // +29 to get 30 days total
      
      startDate = firstDay.toISOString().split('T')[0];
      endDate = lastDay.toISOString().split('T')[0];
    }

    const totalCalendarDays = await getTotalCalendarDays(startDate, endDate);
    const weekendHolidayDays = await getWeekendHolidayDays(startDate, endDate);
    const totalWorkingDays = await getTotalWorkingDays(startDate, endDate, joinDate);
    const presentDays = await getPresentDays(employeeId, startDate, endDate);

    return {
      totalWorkingDays,
      presentDays,
      totalCalendarDays,
      weekendHolidayDays
    };
  } catch (error) {
    console.error("Error getting working days info:", error);
    throw error;
  }
}

// Helper function to get detailed attendance information
async function getAttendanceDetails(employeeId, startDate = null, endDate = null) {
  try {
    let dateFilter = "";
    const params = [employeeId];

    if (startDate && endDate) {
      dateFilter = `AND DATE(punch_time) BETWEEN ? AND ?`;
      params.push(startDate, endDate);
    }

    const query = `
      SELECT 
        DATE(punch_time) as attendance_date,
        DAYNAME(punch_time) as day_name,
        COUNT(CASE WHEN punch_type = 'IN' THEN 1 END) as in_count,
        COUNT(CASE WHEN punch_type = 'OUT' THEN 1 END) as out_count,
        MIN(CASE WHEN punch_type = 'IN' THEN punch_time END) as first_in,
        MAX(CASE WHEN punch_type = 'OUT' THEN punch_time END) as last_out
      FROM employee_attendance 
      WHERE employee_id = ? ${dateFilter}
      GROUP BY DATE(punch_time)
      ORDER BY attendance_date DESC
    `;

    const [attendanceDetails] = await db.execute(query, params);

    return {
      total_days: attendanceDetails.length,
      attendance_details: attendanceDetails
    };

  } catch (error) {
    console.error("Error fetching attendance details:", error);
    throw error;
  }
}

// Helper function to send notifications
async function sendNotificationsToAdmin(employees) {
  const notifications = [];

  for (const employee of employees) {
    const notification = {
      to: "admin@company.com",
      subject: `New Employee First Month Report - ${employee.full_name}`,
      message: `
        Employee Name: ${employee.full_name}
        NIC Number: ${employee.nic_number}
        Join Date: ${new Date(employee.first_punch_date).toLocaleDateString()}
        Calculation Period: ${employee.startDate} to ${employee.endDate} (30 days from join date)
        Total Calendar Days: ${employee.total_calendar_days}
        Weekend/Holiday Days: ${employee.weekend_holiday_days}
        Total Working Days: ${employee.total_working_days}
        Present Days: ${employee.present_days}
        Attendance Percentage: ${employee.attendance_percentage}%
        
        This employee has completed their first month with the company.
      `,
      employee_id: employee.employee_id,
      sent_at: new Date()
    };

    console.log("Notification to be sent:", notification);
    notifications.push(notification);

    // TODO: Integrate with your actual notification system
    // await sendEmail(notification.to, notification.subject, notification.message);
  }

  return notifications;
}

module.exports = attcontrollers;