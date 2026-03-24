const db = require("../config/db");

const storeAttendanceController = {
  // Get store-wise monthly attendance report - FIXED
  getStoreMonthlyAttendance: async (req, res) => {
    try {
      const { month, year, store_id } = req.query;
      const currentDate = new Date();
      const targetMonth = month || currentDate.getMonth() + 1;
      const targetYear = year || currentDate.getFullYear();

      let storeFilter = "";
      const queryParams = [targetMonth, targetYear];

      if (store_id) {
        storeFilter = "AND s.store_id = ?";
        queryParams.push(store_id);
      }

      // First query: Get store summary - FIXED
      const storeQuery = `
        SELECT 
          s.store_id,
          s.store_code,
          s.store_name,
          COUNT(DISTINCT e.employee_id) as total_employees,
          -- Calculate total working days (days with any attendance records in the month)
          (SELECT COUNT(DISTINCT DATE(punch_time)) 
           FROM employee_attendance 
           WHERE MONTH(punch_time) = ? AND YEAR(punch_time) = ?) as total_working_days,
          -- Calculate total present days (unique employee-day combinations with IN punch)
          COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END) as total_present_days,
          ROUND(
            (COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END) / 
            NULLIF((SELECT COUNT(DISTINCT DATE(punch_time)) 
                   FROM employee_attendance 
                   WHERE MONTH(punch_time) = ? AND YEAR(punch_time) = ?) * COUNT(DISTINCT e.employee_id), 0)) * 100, 2
          ) as overall_attendance_percentage
        FROM stores s
        LEFT JOIN employees e ON s.store_id = e.store_id AND e.status = 'Active'
        LEFT JOIN employee_attendance ea ON e.employee_id = ea.employee_id
          AND MONTH(ea.punch_time) = ? 
          AND YEAR(ea.punch_time) = ?
        WHERE s.store_id IS NOT NULL ${storeFilter}
        GROUP BY s.store_id, s.store_code, s.store_name
        ORDER BY overall_attendance_percentage DESC
      `;

      const [storeResults] = await db.execute(storeQuery, [
        targetMonth, targetYear, targetMonth, targetYear, ...queryParams
      ]);

      // Second query: Get employee details for each store - FIXED
      const employeeQuery = `
        SELECT 
          s.store_id,
          e.employee_id,
          ep.full_name,
          -- Working days: total days with attendance records in the month
          (SELECT COUNT(DISTINCT DATE(punch_time)) 
           FROM employee_attendance 
           WHERE MONTH(punch_time) = ? AND YEAR(punch_time) = ?) as working_days,
          -- Present days: unique days this employee had IN punch (counts only 1 per day)
          COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN DATE(ea.punch_time) END) as present_days,
          ROUND(
            (COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN DATE(ea.punch_time) END) / 
            NULLIF((SELECT COUNT(DISTINCT DATE(punch_time)) 
                   FROM employee_attendance 
                   WHERE MONTH(punch_time) = ? AND YEAR(punch_time) = ?), 0)) * 100, 2
          ) as attendance_percentage
        FROM stores s
        LEFT JOIN employees e ON s.store_id = e.store_id AND e.status = 'Active'
        LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id
        LEFT JOIN employee_attendance ea ON e.employee_id = ea.employee_id
          AND MONTH(ea.punch_time) = ? 
          AND YEAR(ea.punch_time) = ?
        WHERE s.store_id IS NOT NULL ${storeFilter}
        GROUP BY s.store_id, e.employee_id, ep.full_name
      `;

      const [employeeResults] = await db.execute(employeeQuery, [
        targetMonth, targetYear, targetMonth, targetYear, ...queryParams
      ]);

      // Combine the results
      const processedResults = storeResults.map(store => {
        const storeEmployees = employeeResults.filter(emp => emp.store_id === store.store_id && emp.employee_id);
        
        return {
          store_id: store.store_id,
          store_code: store.store_code,
          store_name: store.store_name,
          total_employees: parseInt(store.total_employees) || 0,
          total_working_days: parseInt(store.total_working_days) || 0,
          total_present_days: parseInt(store.total_present_days) || 0,
          overall_attendance_percentage: parseFloat(store.overall_attendance_percentage) || 0,
          employees: storeEmployees.map(emp => ({
            employee_id: emp.employee_id,
            full_name: emp.full_name,
            working_days: parseInt(emp.working_days) || 0,
            present_days: parseInt(emp.present_days) || 0,
            attendance_percentage: parseFloat(emp.attendance_percentage) || 0
          }))
        };
      });

      res.status(200).json({
        success: true,
        message: "Store monthly attendance report fetched successfully",
        data: {
          month: targetMonth,
          year: targetYear,
          stores: processedResults
        }
      });

    } catch (error) {
      console.error("Error fetching store monthly attendance:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error",
        error: error.message
      });
    }
  },

  // Get store-wise weekly attendance report - FIXED with date range support
  getStoreWeeklyAttendance: async (req, res) => {
    try {
      const { week_start, week_end, store_id } = req.query;
      
      let startDate, endDate;
      if (week_start && week_end) {
        startDate = week_start;
        endDate = week_end;
      } else {
        const currentDate = new Date();
        const startOfWeek = new Date(currentDate);
        startOfWeek.setDate(currentDate.getDate() - currentDate.getDay());
        const endOfWeek = new Date(currentDate);
        endOfWeek.setDate(currentDate.getDate() + (6 - currentDate.getDay()));
        
        startDate = startOfWeek.toISOString().split('T')[0];
        endDate = endOfWeek.toISOString().split('T')[0];
      }

      let storeFilter = "";
      const queryParams = [startDate, endDate];

      if (store_id) {
        storeFilter = "AND s.store_id = ?";
        queryParams.push(store_id);
      }

      // Store summary query - FIXED
      const storeQuery = `
        SELECT 
          s.store_id,
          s.store_code,
          s.store_name,
          COUNT(DISTINCT e.employee_id) as total_employees,
          -- Working days: days between start and end date (max 7 for week)
          DATEDIFF(?, ?) + 1 as total_working_days,
          -- Present days: unique employee-day combinations with IN punch
          COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END) as total_present_days,
          ROUND(
            (COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END) / 
            NULLIF((DATEDIFF(?, ?) + 1) * COUNT(DISTINCT e.employee_id), 0)) * 100, 2
          ) as overall_attendance_percentage,
          JSON_OBJECT(
            'monday', COUNT(DISTINCT CASE WHEN DAYNAME(ea.punch_time) = 'Monday' AND ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END),
            'tuesday', COUNT(DISTINCT CASE WHEN DAYNAME(ea.punch_time) = 'Tuesday' AND ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END),
            'wednesday', COUNT(DISTINCT CASE WHEN DAYNAME(ea.punch_time) = 'Wednesday' AND ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END),
            'thursday', COUNT(DISTINCT CASE WHEN DAYNAME(ea.punch_time) = 'Thursday' AND ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END),
            'friday', COUNT(DISTINCT CASE WHEN DAYNAME(ea.punch_time) = 'Friday' AND ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END),
            'saturday', COUNT(DISTINCT CASE WHEN DAYNAME(ea.punch_time) = 'Saturday' AND ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END),
            'sunday', COUNT(DISTINCT CASE WHEN DAYNAME(ea.punch_time) = 'Sunday' AND ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END)
          ) as day_wise_attendance
        FROM stores s
        LEFT JOIN employees e ON s.store_id = e.store_id AND e.status = 'Active'
        LEFT JOIN employee_attendance ea ON e.employee_id = ea.employee_id
          AND DATE(ea.punch_time) BETWEEN ? AND ?
        WHERE s.store_id IS NOT NULL ${storeFilter}
        GROUP BY s.store_id, s.store_code, s.store_name
        ORDER BY overall_attendance_percentage DESC
      `;

      const [storeResults] = await db.execute(storeQuery, [
        endDate, startDate, endDate, startDate, ...queryParams
      ]);

      // Employee details query - FIXED
      const employeeQuery = `
        SELECT 
          s.store_id,
          e.employee_id,
          ep.full_name,
          e.category,
          e.work_type,
          -- Working days: total days in the week period
          DATEDIFF(?, ?) + 1 as working_days,
          -- Present days: unique days this employee had IN punch
          COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN DATE(ea.punch_time) END) as present_days,
          ROUND(
            (COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN DATE(ea.punch_time) END) / 
            NULLIF(DATEDIFF(?, ?) + 1, 0)) * 100, 2
          ) as attendance_percentage
        FROM stores s
        LEFT JOIN employees e ON s.store_id = e.store_id AND e.status = 'Active'
        LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id
        LEFT JOIN employee_attendance ea ON e.employee_id = ea.employee_id
          AND DATE(ea.punch_time) BETWEEN ? AND ?
        WHERE s.store_id IS NOT NULL ${storeFilter}
        GROUP BY s.store_id, e.employee_id, ep.full_name, e.category, e.work_type
      `;

      const [employeeResults] = await db.execute(employeeQuery, [
        endDate, startDate, endDate, startDate, ...queryParams
      ]);

      // Combine results
      const processedResults = storeResults.map(store => {
        const storeEmployees = employeeResults.filter(emp => emp.store_id === store.store_id && emp.employee_id);
        
        return {
          store_id: store.store_id,
          store_code: store.store_code,
          store_name: store.store_name,
          total_employees: parseInt(store.total_employees) || 0,
          total_working_days: parseInt(store.total_working_days) || 0,
          total_present_days: parseInt(store.total_present_days) || 0,
          overall_attendance_percentage: parseFloat(store.overall_attendance_percentage) || 0,
          day_wise_attendance: store.day_wise_attendance ? JSON.parse(store.day_wise_attendance) : {},
          employees: storeEmployees.map(emp => ({
            employee_id: emp.employee_id,
            full_name: emp.full_name,
            category: emp.category,
            work_type: emp.work_type,
            working_days: parseInt(emp.working_days) || 0,
            present_days: parseInt(emp.present_days) || 0,
            attendance_percentage: parseFloat(emp.attendance_percentage) || 0
          }))
        };
      });

      res.status(200).json({
        success: true,
        message: "Store weekly attendance report fetched successfully",
        data: {
          week_start: startDate,
          week_end: endDate,
          stores: processedResults
        }
      });

    } catch (error) {
      console.error("Error fetching store weekly attendance:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error",
        error: error.message
      });
    }
  },

  // NEW: Unified endpoint for both monthly and weekly reports with date range
  getStoreAttendanceByDateRange: async (req, res) => {
    try {
      const { store_id, start_date, end_date, period_type } = req.query;
      
      if (!store_id) {
        return res.status(400).json({
          success: false,
          message: "Store ID is required"
        });
      }

      let startDate, endDate;
      
      // Set date range based on period type or provided dates
      if (start_date && end_date) {
        startDate = start_date;
        endDate = end_date;
      } else if (period_type === 'monthly') {
        const currentDate = new Date();
        const firstDay = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
        const lastDay = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0);
        startDate = firstDay.toISOString().split('T')[0];
        endDate = lastDay.toISOString().split('T')[0];
      } else {
        // Default to current week
        const currentDate = new Date();
        const startOfWeek = new Date(currentDate);
        startOfWeek.setDate(currentDate.getDate() - currentDate.getDay());
        const endOfWeek = new Date(currentDate);
        endOfWeek.setDate(currentDate.getDate() + (6 - currentDate.getDay()));
        startDate = startOfWeek.toISOString().split('T')[0];
        endDate = endOfWeek.toISOString().split('T')[0];
      }

      const totalWorkingDays = Math.ceil((new Date(endDate) - new Date(startDate)) / (1000 * 60 * 60 * 24)) + 1;

      const query = `
        SELECT 
          s.store_id,
          s.store_code,
          s.store_name,
          e.employee_id,
          ep.full_name,
          e.category,
          e.work_type,
          ? as total_days,
          COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN DATE(ea.punch_time) END) as present_days,
          ROUND(
            (COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN DATE(ea.punch_time) END) / 
            NULLIF(?, 0)) * 100, 2
          ) as attendance_percentage
        FROM stores s
        INNER JOIN employees e ON s.store_id = e.store_id AND e.status = 'Active'
        INNER JOIN employee_personal ep ON e.personal_id = ep.personal_id
        LEFT JOIN employee_attendance ea ON e.employee_id = ea.employee_id
          AND DATE(ea.punch_time) BETWEEN ? AND ?
        WHERE s.store_id = ?
        GROUP BY s.store_id, s.store_code, s.store_name, e.employee_id, ep.full_name, e.category, e.work_type
        ORDER BY attendance_percentage DESC
      `;

      const [results] = await db.execute(query, [
        totalWorkingDays, 
        totalWorkingDays, 
        startDate, 
        endDate, 
        store_id
      ]);

      if (results.length === 0) {
        return res.status(404).json({
          success: false,
          message: "No data found for the specified store and date range"
        });
      }

      const processedResults = results.map(employee => ({
        employee_id: employee.employee_id,
        full_name: employee.full_name,
        category: employee.category,
        work_type: employee.work_type,
        total_days: parseInt(employee.total_days) || 0,
        present_days: parseInt(employee.present_days) || 0,
        attendance_percentage: parseFloat(employee.attendance_percentage) || 0
      }));

      res.status(200).json({
        success: true,
        message: "Store attendance by date range fetched successfully",
        data: {
          store: {
            store_id: results[0].store_id,
            store_code: results[0].store_code,
            store_name: results[0].store_name
          },
          date_range: {
            start_date: startDate,
            end_date: endDate,
            total_days: totalWorkingDays
          },
          period_type: period_type || 'custom',
          total_employees: processedResults.length,
          employees: processedResults
        }
      });

    } catch (error) {
      console.error("Error fetching store attendance by date range:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error",
        error: error.message
      });
    }
  },

  // Get detailed store attendance with filters - FIXED
  getStoreAttendanceDetailed: async (req, res) => {
    try {
      const { store_id, period, category, work_type } = req.query;
      
      if (!store_id) {
        return res.status(400).json({
          success: false,
          message: "Store ID is required"
        });
      }

      let dateFilter = "";
      const queryParams = [store_id];

      // Calculate working days based on period
      let totalWorkingDays = 0;
      let startDate, endDate;

      if (period === 'month') {
        const currentDate = new Date();
        const firstDay = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
        const lastDay = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0);
        
        startDate = firstDay.toISOString().split('T')[0];
        endDate = lastDay.toISOString().split('T')[0];
        totalWorkingDays = Math.ceil((lastDay - firstDay) / (1000 * 60 * 60 * 24)) + 1;
        
        dateFilter = "AND DATE(ea.punch_time) BETWEEN ? AND ?";
        queryParams.push(startDate, endDate);
      } else if (period === 'week') {
        const currentDate = new Date();
        const startOfWeek = new Date(currentDate);
        startOfWeek.setDate(currentDate.getDate() - currentDate.getDay());
        const endOfWeek = new Date(currentDate);
        endOfWeek.setDate(currentDate.getDate() + (6 - currentDate.getDay()));
        
        startDate = startOfWeek.toISOString().split('T')[0];
        endDate = endOfWeek.toISOString().split('T')[0];
        totalWorkingDays = 7;
        
        dateFilter = "AND DATE(ea.punch_time) BETWEEN ? AND ?";
        queryParams.push(startDate, endDate);
      } else {
        // For 'all' period, calculate working days from attendance records
        const workingDaysQuery = `
          SELECT COUNT(DISTINCT DATE(punch_time)) as total_days
          FROM employee_attendance
          WHERE MONTH(punch_time) = MONTH(CURDATE()) AND YEAR(punch_time) = YEAR(CURDATE())
        `;
        const [workingDaysResult] = await db.execute(workingDaysQuery);
        totalWorkingDays = workingDaysResult[0]?.total_days || 0;
      }

      let employeeFilter = "";
      if (category) {
        employeeFilter += " AND e.category = ?";
        queryParams.push(category);
      }
      if (work_type) {
        employeeFilter += " AND e.work_type = ?";
        queryParams.push(work_type);
      }

      const query = `
        SELECT 
          s.store_id,
          s.store_code,
          s.store_name,
          e.employee_id,
          ep.full_name,
          e.category,
          e.work_type,
          e.hire_date,
          ? as total_days,
          COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN DATE(ea.punch_time) END) as present_days,
          ROUND(
            (COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN DATE(ea.punch_time) END) / 
            NULLIF(?, 0)) * 100, 2
          ) as attendance_percentage
        FROM stores s
        INNER JOIN employees e ON s.store_id = e.store_id AND e.status = 'Active'
        INNER JOIN employee_personal ep ON e.personal_id = ep.personal_id
        LEFT JOIN employee_attendance ea ON e.employee_id = ea.employee_id
          ${dateFilter}
        WHERE s.store_id = ? ${employeeFilter}
        GROUP BY s.store_id, s.store_code, s.store_name, e.employee_id, ep.full_name, e.category, e.work_type, e.hire_date
        ORDER BY attendance_percentage DESC
      `;

      const [results] = await db.execute(query, [totalWorkingDays, totalWorkingDays, ...queryParams]);

      if (results.length === 0) {
        return res.status(404).json({
          success: false,
          message: "No data found for the specified store"
        });
      }

      const processedResults = results.map(employee => ({
        employee_id: employee.employee_id,
        full_name: employee.full_name,
        category: employee.category,
        work_type: employee.work_type,
        hire_date: employee.hire_date,
        total_days: parseInt(employee.total_days) || 0,
        present_days: parseInt(employee.present_days) || 0,
        attendance_percentage: parseFloat(employee.attendance_percentage) || 0
      }));

      res.status(200).json({
        success: true,
        message: "Detailed store attendance report fetched successfully",
        data: {
          store: {
            store_id: results[0].store_id,
            store_code: results[0].store_code,
            store_name: results[0].store_name
          },
          period: period || 'all',
          filters: {
            category: category || 'all',
            work_type: work_type || 'all'
          },
          total_employees: processedResults.length,
          employees: processedResults
        }
      });

    } catch (error) {
      console.error("Error fetching detailed store attendance:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error",
        error: error.message
      });
    }
  },

  // Get store comparison report - FIXED
  getStoreComparisonReport: async (req, res) => {
    try {
      const { period } = req.query;
      
      let dateFilter = "";
      const queryParams = [];
      let totalWorkingDays = 0;

      if (period === 'month') {
        const currentDate = new Date();
        const firstDay = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
        const lastDay = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0);
        
        dateFilter = "AND DATE(ea.punch_time) BETWEEN ? AND ?";
        queryParams.push(
          firstDay.toISOString().split('T')[0],
          lastDay.toISOString().split('T')[0]
        );
        totalWorkingDays = Math.ceil((lastDay - firstDay) / (1000 * 60 * 60 * 24)) + 1;
      } else if (period === 'week') {
        const currentDate = new Date();
        const startOfWeek = new Date(currentDate);
        startOfWeek.setDate(currentDate.getDate() - currentDate.getDay());
        const endOfWeek = new Date(currentDate);
        endOfWeek.setDate(currentDate.getDate() + (6 - currentDate.getDay()));
        
        dateFilter = "AND DATE(ea.punch_time) BETWEEN ? AND ?";
        queryParams.push(
          startOfWeek.toISOString().split('T')[0],
          endOfWeek.toISOString().split('T')[0]
        );
        totalWorkingDays = 7;
      } else {
        // For 'all' period
        const workingDaysQuery = `
          SELECT COUNT(DISTINCT DATE(punch_time)) as total_days
          FROM employee_attendance
          WHERE MONTH(punch_time) = MONTH(CURDATE()) AND YEAR(punch_time) = YEAR(CURDATE())
        `;
        const [workingDaysResult] = await db.execute(workingDaysQuery);
        totalWorkingDays = workingDaysResult[0]?.total_days || 0;
      }

      const query = `
        SELECT 
          s.store_id,
          s.store_code,
          s.store_name,
          COUNT(DISTINCT e.employee_id) as total_employees,
          ? as total_working_days,
          COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END) as total_present_days,
          ROUND(
            (COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END) / 
            NULLIF(? * COUNT(DISTINCT e.employee_id), 0)) * 100, 2
          ) as attendance_percentage
        FROM stores s
        LEFT JOIN employees e ON s.store_id = e.store_id AND e.status = 'Active'
        LEFT JOIN employee_attendance ea ON e.employee_id = ea.employee_id
          ${dateFilter}
        WHERE s.store_id IS NOT NULL
        GROUP BY s.store_id, s.store_code, s.store_name
        ORDER BY attendance_percentage DESC
      `;

      const [results] = await db.execute(query, [totalWorkingDays, totalWorkingDays, ...queryParams]);

      // Get work type breakdown separately - FIXED
      const workTypeQuery = `
        SELECT 
          s.store_id,
          e.work_type,
          ? as working_days,
          COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END) as present_days,
          ROUND(
            (COUNT(DISTINCT CASE WHEN ea.punch_type = 'IN' THEN CONCAT(e.employee_id, '-', DATE(ea.punch_time)) END) / 
            NULLIF(?, 0)) * 100, 2
          ) as attendance_percentage
        FROM stores s
        LEFT JOIN employees e ON s.store_id = e.store_id AND e.status = 'Active'
        LEFT JOIN employee_attendance ea ON e.employee_id = ea.employee_id
          ${dateFilter}
        WHERE s.store_id IS NOT NULL AND e.work_type IS NOT NULL
        GROUP BY s.store_id, e.work_type
      `;

      const [workTypeResults] = await db.execute(workTypeQuery, [totalWorkingDays, totalWorkingDays, ...queryParams]);

      const processedResults = results.map(store => {
        const storeWorkTypes = workTypeResults.filter(wt => wt.store_id === store.store_id);
        const workTypeBreakdown = {};
        
        storeWorkTypes.forEach(wt => {
          workTypeBreakdown[wt.work_type.toLowerCase().replace(' ', '_')] = parseFloat(wt.attendance_percentage) || 0;
        });

        return {
          store_id: store.store_id,
          store_code: store.store_code,
          store_name: store.store_name,
          total_employees: parseInt(store.total_employees) || 0,
          total_working_days: parseInt(store.total_working_days) || 0,
          total_present_days: parseInt(store.total_present_days) || 0,
          attendance_percentage: parseFloat(store.attendance_percentage) || 0,
          work_type_breakdown: workTypeBreakdown
        };
      });

      res.status(200).json({
        success: true,
        message: "Store comparison report fetched successfully",
        data: {
          period: period || 'all',
          total_stores: processedResults.length,
          stores: processedResults
        }
      });

    } catch (error) {
      console.error("Error fetching store comparison report:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error",
        error: error.message
      });
    }
  },

  // Get all stores list (this one was already correct)
  getAllStores: async (req, res) => {
    try {
      const query = `
        SELECT 
          s.store_id,
          s.store_code,
          s.store_name,
          COUNT(DISTINCT e.employee_id) as total_employees
        FROM stores s
        LEFT JOIN employees e ON s.store_id = e.store_id AND e.status = 'Active'
        GROUP BY s.store_id, s.store_code, s.store_name
        ORDER BY s.store_name
      `;

      const [stores] = await db.execute(query);

      res.status(200).json({
        success: true,
        message: "Stores list fetched successfully",
        data: {
          stores: stores
        }
      });

    } catch (error) {
      console.error("Error fetching stores list:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error",
        error: error.message
      });
    }
  }
};

module.exports = storeAttendanceController;