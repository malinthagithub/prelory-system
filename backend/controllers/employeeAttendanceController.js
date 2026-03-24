const EmployeeAttendance = require("../models/EmployeeAttendance");

class EmployeeAttendanceController {
  // Sync attendance from company DB to your DB
  async syncAttendance(req, res) {
    try {
      const { biostar_id, start_date, end_date } = req.body;

      // Validation
      if (!biostar_id || !start_date || !end_date) {
        return res.status(400).json({
          success: false,
          message: "biostar_id, start_date, and end_date are required"
        });
      }

      console.log(`\n🔄 SYNC REQUEST: Biostar ID ${biostar_id}, ${start_date} to ${end_date}`);

      const result = await EmployeeAttendance.syncAttendanceFromCompany(
        biostar_id, 
        start_date, 
        end_date
      );

      res.json(result);

    } catch (error) {
      console.error("❌ Controller Error:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error",
        error: error.message
      });
    }
  }

  // Get attendance from your database only
  async getYourAttendance(req, res) {
    try {
      const { biostar_id, start_date, end_date } = req.body;

      if (!biostar_id || !start_date || !end_date) {
        return res.status(400).json({
          success: false,
          message: "biostar_id, start_date, and end_date are required"
        });
      }

      const employee = await EmployeeAttendance.getEmployeeByBiostarId(biostar_id);
      
      if (!employee) {
        return res.status(404).json({
          success: false,
          message: `Employee with biostar_id ${biostar_id} not found`
        });
      }

      const attendance = await EmployeeAttendance.getAttendanceFromYourDb(
        employee.employee_id, 
        start_date, 
        end_date
      );

      const summary = EmployeeAttendance.calculateSummary(attendance);

      res.json({
        success: true,
        employee: employee,
        attendance: attendance,
        summary: summary,
        total_records: attendance.length
      });

    } catch (error) {
      console.error("❌ Controller Error:", error);
      res.status(500).json({
        success: false,
        message: "Internal server error",
        error: error.message
      });
    }
  }

  // Health check
  async healthCheck(req, res) {
    try {
      res.json({
        success: true,
        message: "Employee Attendance API is running",
        timestamp: new Date().toISOString(),
        version: "1.0.0"
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: "Service unhealthy",
        error: error.message
      });
    }
  }
}

// ✅ CORRECT EXPORT - Export the Controller instance
module.exports = new EmployeeAttendanceController();