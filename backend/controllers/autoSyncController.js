const EmployeeAttendance = require("../models/EmployeeAttendance");
const db = require("../config/db");

class AutoSyncController {
  // Sync all employees for specific date
  async syncAllEmployeesForDate(req, res) {
    try {
      const { date } = req.body;

      if (!date) {
        return res.status(400).json({
          success: false,
          message: "Date is required (YYYY-MM-DD)"
        });
      }

      console.log(`\n🎯 SYNCING ALL EMPLOYEES FOR: ${date}`);
      console.log('='.repeat(50));

      // Get all employees with biostar_id
      const employees = await this.getAllEmployeesWithBiostarId();
      
      if (employees.length === 0) {
        console.log('❌ No employees found with biostar_id');
        return res.json({
          success: true,
          message: "No employees found with biostar_id",
          data: {
            date: date,
            total_employees: 0,
            synced_employees: 0,
            total_records: 0
          }
        });
      }

      console.log(`👥 Found ${employees.length} employees to sync\n`);

      let totalSynced = 0;
      let totalRecords = 0;
      const results = [];
      let currentEmployee = 1;

      for (const employee of employees) {
        try {
          const employeeName = await this.getEmployeeName(employee.employee_id);
          console.log(`[${currentEmployee}/${employees.length}] 🔄 ${employeeName} (ID: ${employee.employee_id})`);
          
          const result = await EmployeeAttendance.syncAttendanceFromCompany(
            employee.biostar_id,
            date,
            date
          );

          if (result.success) {
            totalSynced++;
            totalRecords += result.data.stored_records || 0;
            
            if (result.data.stored_records > 0) {
              console.log(`   ✅ SUCCESS: ${result.data.stored_records} records stored\n`);
            } else {
              console.log(`   ⚠️  NO DATA: No records found\n`);
            }
            
            results.push({
              employee_id: employee.employee_id,
              biostar_id: employee.biostar_id,
              company_records: result.data.company_records || 0,
              stored_records: result.data.stored_records || 0,
              status: 'SUCCESS'
            });
          } else {
            console.log(`   ❌ FAILED: ${result.message}\n`);
            results.push({
              employee_id: employee.employee_id,
              biostar_id: employee.biostar_id,
              status: 'FAILED',
              error: result.message
            });
          }

          await this.delay(100);
          currentEmployee++;

        } catch (error) {
          console.log(`   💥 ERROR: ${error.message}\n`);
          results.push({
            employee_id: employee.employee_id,
            biostar_id: employee.biostar_id,
            status: 'ERROR',
            error: error.message
          });
        }
      }

      console.log('='.repeat(50));
      console.log('📊 SYNC SUMMARY:');
      console.log(`   • Date: ${date}`);
      console.log(`   • Total Employees: ${employees.length}`);
      console.log(`   • Successfully Synced: ${totalSynced}`);
      console.log(`   • Total Records Stored: ${totalRecords}`);
      console.log('='.repeat(50));

      res.json({
        success: true,
        data: {
          date: date,
          total_employees: employees.length,
          synced_employees: totalSynced,
          total_records: totalRecords,
          results: results
        }
      });

    } catch (error) {
      console.error("❌ Auto sync error:", error);
      res.status(500).json({
        success: false,
        message: "Auto sync failed",
        error: error.message
      });
    }
  }

  // Sync all employees for date range
  async syncAllEmployeesForDateRange(req, res) {
    try {
      const { start_date, end_date } = req.body;

      if (!start_date || !end_date) {
        return res.status(400).json({
          success: false,
          message: "start_date and end_date are required (YYYY-MM-DD)"
        });
      }

      console.log(`\n🎯 SYNCING ALL EMPLOYEES FOR DATE RANGE: ${start_date} to ${end_date}`);
      console.log('='.repeat(60));

      // Get all employees with biostar_id
      const employees = await this.getAllEmployeesWithBiostarId();
      
      if (employees.length === 0) {
        console.log('❌ No employees found with biostar_id');
        return res.json({
          success: true,
          message: "No employees found with biostar_id",
          data: {
            start_date: start_date,
            end_date: end_date,
            total_employees: 0,
            synced_employees: 0,
            total_records: 0
          }
        });
      }

      console.log(`👥 Found ${employees.length} employees to sync\n`);

      let totalSynced = 0;
      let totalRecords = 0;
      const results = [];
      let currentEmployee = 1;

      for (const employee of employees) {
        try {
          const employeeName = await this.getEmployeeName(employee.employee_id);
          console.log(`[${currentEmployee}/${employees.length}] 🔄 ${employeeName} (ID: ${employee.employee_id})`);
          
          const result = await EmployeeAttendance.syncAttendanceFromCompany(
            employee.biostar_id,
            start_date,
            end_date
          );

          if (result.success) {
            totalSynced++;
            totalRecords += result.data.stored_records || 0;
            
            if (result.data.stored_records > 0) {
              console.log(`   ✅ SUCCESS: ${result.data.stored_records} records stored\n`);
            } else {
              console.log(`   ⚠️  NO DATA: No records found for this period\n`);
            }
            
            results.push({
              employee_id: employee.employee_id,
              biostar_id: employee.biostar_id,
              company_records: result.data.company_records || 0,
              stored_records: result.data.stored_records || 0,
              status: 'SUCCESS'
            });
          } else {
            console.log(`   ❌ FAILED: ${result.message}\n`);
            results.push({
              employee_id: employee.employee_id,
              biostar_id: employee.biostar_id,
              status: 'FAILED',
              error: result.message
            });
          }

          await this.delay(100);
          currentEmployee++;

        } catch (error) {
          console.log(`   💥 ERROR: ${error.message}\n`);
          results.push({
            employee_id: employee.employee_id,
            biostar_id: employee.biostar_id,
            status: 'ERROR',
            error: error.message
          });
        }
      }

      console.log('='.repeat(60));
      console.log('📊 SYNC SUMMARY:');
      console.log(`   • Period: ${start_date} to ${end_date}`);
      console.log(`   • Total Employees: ${employees.length}`);
      console.log(`   • Successfully Synced: ${totalSynced}`);
      console.log(`   • Total Records Stored: ${totalRecords}`);
      console.log('='.repeat(60));

      res.json({
        success: true,
        data: {
          start_date: start_date,
          end_date: end_date,
          total_employees: employees.length,
          synced_employees: totalSynced,
          total_records: totalRecords,
          results: results
        }
      });

    } catch (error) {
      console.error("❌ Auto sync error:", error);
      res.status(500).json({
        success: false,
        message: "Auto sync failed",
        error: error.message
      });
    }
  }

  // Auto sync for last 7 days
  async syncLast7Days(req, res) {
    try {
      const endDate = new Date();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - 7);
      
      const startDateStr = startDate.toISOString().split('T')[0];
      const endDateStr = endDate.toISOString().split('T')[0];
      
      console.log(`\n🔄 AUTO SYNC LAST 7 DAYS: ${startDateStr} to ${endDateStr}`);
      
      const mockReq = {
        body: { 
          start_date: startDateStr, 
          end_date: endDateStr 
        }
      };
      
      return this.syncAllEmployeesForDateRange(mockReq, res);
    } catch (error) {
      console.error("❌ Last 7 days sync error:", error);
      res.status(500).json({
        success: false,
        message: "Last 7 days sync failed",
        error: error.message
      });
    }
  }

  // Get employee name
  async getEmployeeName(employeeId) {
    try {
      const [rows] = await db.execute(
        `SELECT first_name, last_name 
         FROM payroll_new_db.employees 
         WHERE employee_id = ?`,
        [employeeId]
      );
      return rows.length > 0 ? `${rows[0].first_name} ${rows[0].last_name}` : `Employee ${employeeId}`;
    } catch (error) {
      return `Employee ${employeeId}`;
    }
  }

  // Get all employees with biostar_id
  async getAllEmployeesWithBiostarId() {
    try {
      const [rows] = await db.execute(
        `SELECT employee_id, biostar_id 
         FROM payroll_new_db.employees 
         WHERE biostar_id IS NOT NULL 
         AND biostar_id != '' 
         ORDER BY employee_id`
      );
      return rows;
    } catch (error) {
      console.error("❌ Error getting employees:", error);
      throw error;
    }
  }

  // Helper function for delay
  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = new AutoSyncController();