const db = require("../config/db");

const loanAlertController = {
  /**
   * Get employees with low attendance in first week and pending loan installments
   */
  async getLowAttendanceLoanAlerts(req, res) {
    try {
      const { year, month, workingDaysThreshold = 1 } = req.query;
      
      // Use current month/year if not provided
      const currentDate = new Date();
      const targetYear = year || currentDate.getFullYear();
      const targetMonth = month || currentDate.getMonth() + 1;

      // Calculate first week date range
      const firstDay = new Date(targetYear, targetMonth - 1, 1);
      const firstWeekEnd = new Date(targetYear, targetMonth - 1, 7);
      
      const query = `
        WITH FirstWeekAttendance AS (
          SELECT 
            ea.employee_id,
            COUNT(DISTINCT DATE(ea.punch_time)) as working_days
          FROM employee_attendance ea
          WHERE ea.employee_id IS NOT NULL
            AND DATE(ea.punch_time) BETWEEN ? AND ?
          GROUP BY ea.employee_id
        ),
        PendingInstallments AS (
          SELECT 
            li.loan_id,
            l.employee_id,
            li.installment_month,
            li.amount as due_amount,
            li.amount_paid,
            li.status
          FROM loan_installments li
          INNER JOIN loans l ON li.loan_id = l.loan_id
          WHERE li.status IN ('Pending', 'Partial')
            AND YEAR(li.installment_month) = ?
            AND MONTH(li.installment_month) = ?
        )
        SELECT 
          e.employee_id,
          ep.name_with_initials as employee_name,
          ep.nic_number,
          s.store_id,
          s.store_code,
          s.store_name,
          COALESCE(fwa.working_days, 0) as working_days_first_week,
          pi.installment_month,
          pi.due_amount,
          pi.amount_paid,
          pi.status as installment_status,
          l.loan_type,
          l.total_installments,
          l.monthly_installment,
          l.remaining_balance,
          CASE 
            WHEN COALESCE(fwa.working_days, 0) <= ? THEN 'LOW_ATTENDANCE'
            ELSE 'NORMAL'
          END as alert_type
        FROM employees e
        INNER JOIN employee_personal ep ON e.personal_id = ep.personal_id
        INNER JOIN stores s ON e.store_id = s.store_id
        INNER JOIN PendingInstallments pi ON e.employee_id = pi.employee_id
        INNER JOIN loans l ON pi.loan_id = l.loan_id
        LEFT JOIN FirstWeekAttendance fwa ON e.employee_id = fwa.employee_id
        WHERE e.status = 'Active'
          AND COALESCE(fwa.working_days, 0) <= ?
        ORDER BY working_days_first_week ASC, e.employee_id;
      `;

      const [results] = await db.execute(query, [
        firstDay, 
        firstWeekEnd, 
        targetYear, 
        targetMonth, 
        workingDaysThreshold,
        workingDaysThreshold
      ]);

      res.json({
        success: true,
        data: results,
        period: {
          year: targetYear,
          month: targetMonth,
          firstWeekStart: firstDay.toISOString().split('T')[0],
          firstWeekEnd: firstWeekEnd.toISOString().split('T')[0],
          workingDaysThreshold: parseInt(workingDaysThreshold)
        },
        totalAlerts: results.length
      });

    } catch (error) {
      console.error('Error fetching low attendance loan alerts:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching loan alerts',
        error: error.message
      });
    }
  },

  /**
   * Get monthly loan installment alerts with attendance summary
   */
  async getMonthlyLoanAlerts(req, res) {
    try {
      const { year, month } = req.query;
      
      const currentDate = new Date();
      const targetYear = year || currentDate.getFullYear();
      const targetMonth = month || currentDate.getMonth() + 1;

      const query = `
        WITH MonthlyAttendance AS (
          SELECT 
            ea.employee_id,
            COUNT(DISTINCT DATE(ea.punch_time)) as total_working_days,
            COUNT(DISTINCT CASE WHEN DAY(ea.punch_time) BETWEEN 1 AND 7 THEN DATE(ea.punch_time) END) as first_week_days
          FROM employee_attendance ea
          WHERE ea.employee_id IS NOT NULL
            AND YEAR(ea.punch_time) = ?
            AND MONTH(ea.punch_time) = ?
          GROUP BY ea.employee_id
        ),
        PendingLoanDetails AS (
          SELECT 
            l.employee_id,
            l.loan_id,
            l.loan_type,
            l.remaining_balance,
            COUNT(li.installment_id) as pending_installments,
            SUM(li.amount - COALESCE(li.amount_paid, 0)) as total_pending_amount
          FROM loans l
          LEFT JOIN loan_installments li ON l.loan_id = li.loan_id 
            AND li.status IN ('Pending', 'Partial')
            AND YEAR(li.installment_month) = ?
            AND MONTH(li.installment_month) = ?
          WHERE l.status != 'Closed'
          GROUP BY l.employee_id, l.loan_id, l.loan_type, l.remaining_balance
        )
        SELECT 
          e.employee_id,
          ep.name_with_initials as employee_name,
          ep.nic_number,
          s.store_id,
          s.store_code,
          s.store_name,
          e.hire_date,
          e.status as employee_status,
          COALESCE(ma.total_working_days, 0) as total_working_days,
          COALESCE(ma.first_week_days, 0) as first_week_working_days,
          pld.loan_id,
          pld.loan_type,
          pld.remaining_balance,
          pld.pending_installments,
          pld.total_pending_amount,
          CASE 
            WHEN pld.pending_installments > 0 AND COALESCE(ma.first_week_days, 0) <= 1 THEN 'HIGH_RISK'
            WHEN pld.pending_installments > 0 AND COALESCE(ma.first_week_days, 0) <= 3 THEN 'MEDIUM_RISK'
            WHEN pld.pending_installments > 0 THEN 'LOW_RISK'
            ELSE 'NO_RISK'
          END as risk_level
        FROM employees e
        INNER JOIN employee_personal ep ON e.personal_id = ep.personal_id
        INNER JOIN stores s ON e.store_id = s.store_id
        LEFT JOIN MonthlyAttendance ma ON e.employee_id = ma.employee_id
        LEFT JOIN PendingLoanDetails pld ON e.employee_id = pld.employee_id
        WHERE e.status = 'Active'
          AND pld.pending_installments > 0
        ORDER BY 
          risk_level DESC,
          first_week_working_days ASC,
          total_pending_amount DESC;
      `;

      const [results] = await db.execute(query, [
        targetYear, targetMonth,
        targetYear, targetMonth
      ]);

      res.json({
        success: true,
        data: results,
        period: {
          year: targetYear,
          month: targetMonth
        },
        summary: {
          totalEmployees: results.length,
          highRisk: results.filter(r => r.risk_level === 'HIGH_RISK').length,
          mediumRisk: results.filter(r => r.risk_level === 'MEDIUM_RISK').length,
          lowRisk: results.filter(r => r.risk_level === 'LOW_RISK').length
        }
      });

    } catch (error) {
      console.error('Error fetching monthly loan alerts:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching monthly loan alerts',
        error: error.message
      });
    }
  }
};

module.exports = loanAlertController;