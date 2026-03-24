require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const authRoutes = require('./routes/authRoutes');
const employeeRoutes = require('./routes/employeeRoutes');
const wageRateRoutes = require('./routes/wageRates');
const storeRoutes = require('./routes/stores');
const loanController = require('./controllers/loanController');
const mysqlPool = require('./config/db'); 
const sqlServerRoutes = require('./routes/sqlServerRoutes'); 
const sqlServerDb = require('./config/sqlServerDb');
const attendanceRoutes = require('./routes/attendanceRoutes');
const app = express();
const salaryRoutes = require('./routes/salaryRoutes');
const calendarRoutes = require('./routes/calendarRoutes');
const incentiveRoutes = require('./controllers/incentiveController');
const loanss = require('./routes/loanss');
const inactiveLoanRoutes = require('./routes/inactiveLoanRoutes');
const epfRoutes = require('./routes/epfRoutes');
const storeAttendanceRoutes = require('./routes/storeAttendanceRoutes');
const employeeStoreAssignmentRoutes = require('./routes/employeeStoreAssignmentRoutes');
const storeAssignmentRoutes = require('./routes/storeAssignmentRoutes');
const additionalOTRoutes = require('./routes/additionalOTRoutes');
const monthlyIncentiveRoutes = require('./routes/monthlyIncentiveRoutes');
const dailyIncentiveRoutes = require('./routes/dailyIncentiveRoutes');
const employee_attendanceRoutes = require('./routes/employeeAttendanceRoutes');
const autoSyncRoutes = require('./routes/autoSyncRoutes');
const autoStartupService = require('./services/autoStartupService');
const attendanceDashboardRoutes = require('./routes/attendanceDashboard');
const overtimeDashboardRoutes = require('./routes/overtimeDashboard');
const weekendWorkRoutes = require('./routes/weekendWorkRoutes');
// Middleware
const loanAlertRoutes = require('./routes/loanAlerts');
app.use(cors());
app.use(express.json());
app.use("/uploads", express.static(path.join(__dirname, "public/uploads")));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/stores', storeRoutes);
app.use('/api/wage-rates', wageRateRoutes);
app.use('/api/incentive', incentiveRoutes);
app.use('/api/sql-server', sqlServerRoutes);
app.use('/api/salary', salaryRoutes);
app.use('/api/calendar', require('./routes/calendarRoutes'));
app.use('/api', attendanceRoutes);
app.use('/api/inactive-loans', inactiveLoanRoutes);
app.use('/api', employeeRoutes);

// Loan routes
app.get('/api/loans/eligibility/:employee_id', loanController.checkEligibility);
app.get('/api/loans/employee/:employee_id', loanController.getEmployeeLoanHistory);
app.post('/api/loans', loanController.createLoan);
app.get('/api/loans', loanController.getAllLoans);
app.get('/api/loans/:id', loanController.getLoanById);
app.get('/api/loans/:id/installments', loanController.getLoanInstallments);
app.post('/api/loans/:id/installment', loanController.recordInstallmentPayment);
app.put('/api/loans/:id/guarantor', loanController.updateGuarantorStatus);
app.get('/api/loans/monthly-installment/:employee_id', loanController.getEmployeeMonthlyInstallment);
app.put('/api/loans/:id/installments/:installmentId', loanController.updateInstallmentMonth);
app.get('/api/loans/payment/active', loanController.getLoansForPayment);
app.get('/api/loans/active/admin', loanController.getActiveLoansForAdmin);
app.post('/api/loans/:id/custom-payment', loanController.makeCustomPayment);
app.get('/api/loans/:id/custom-payments', loanController.getCustomPayments);
app.post('/api/loans', loanController.createLoan);

// Other routes
app.use('/api/epf', epfRoutes);
app.use('/api/attendance', require('./routes/attroutes'));
app.use('/api/store-attendance', storeAttendanceRoutes);
app.use('/api/loan-alerts', loanAlertRoutes);
app.use('/api/loanss', loanss);
app.use('/api/employee-store', employeeStoreAssignmentRoutes);
app.use('/api/employee-store', storeAssignmentRoutes);
app.use('/api/additional-ot', additionalOTRoutes);
app.use('/api/monthly-incentive', monthlyIncentiveRoutes);
app.use('/api/daily-incentive', dailyIncentiveRoutes);
app.use('/api/attendance', require('./routes/employeeAttendanceRoutes'));
app.use('/api/auto-sync', require('./routes/autoSyncRoutes'));
app.use('/api/attendance-dashboard', attendanceDashboardRoutes);
// Health check endpoint
app.use('/api/overtime-dashboard', overtimeDashboardRoutes);
app.use('/api/weekend-work', weekendWorkRoutes);

app.get('/api/health', async (req, res) => {
  try {
    // Test MySQL
    const mysqlConn = await mysqlPool.getConnection();
    mysqlConn.release();
    
    // Test SQL Server
    let sqlServerStatus = 'disconnected';
    try {
      const sqlConn = await sqlServerDb.getConnection();
      await sqlConn.close();
      sqlServerStatus = 'connected';
    } catch (err) {
      sqlServerStatus = 'error: ' + err.message;
    }
    
    res.json({
      status: 'ok',
      mysql: 'connected',
      sqlServer: sqlServerStatus,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      mysql: 'disconnected',
      sqlServer: 'unknown',
      error: error.message
    });
  }
});

app.get('/api/startup-sync/status', async (req, res) => {
  try {
    const status = await autoStartupService.getStartupStatus();
    res.json({ success: true, data: status });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Manual trigger for startup sync
app.post('/api/startup-sync/run', async (req, res) => {
  try {
    await autoStartupService.startAutoSync();
    res.json({ success: true, message: 'Startup sync triggered' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Auto-sync function
// Auto-sync function - UPDATED TO SYNC LAST 7 DAYS
async function runAutoSync() {
  try {
    const axios = require('axios');
    
    // Calculate date range for last 7 days
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - 4);
    
    const startDateStr = startDate.toISOString().split('T')[0];
    const endDateStr = endDate.toISOString().split('T')[0];
    
    console.log('🚀 STARTING AUTO-SYNC PROCESS');
    console.log('📅 Period:', startDateStr, 'to', endDateStr);
    console.log('⏰ Time:', new Date().toLocaleTimeString());
    console.log('='.repeat(60));
    
    // Call the date-range endpoint for last 7 days
    const response = await axios.post(`http://localhost:${PORT}/api/auto-sync/date-range`, {
      start_date: startDateStr,
      end_date: endDateStr
    });

    if (response.data.success) {
     
      console.log('✅ AUTO-SYNC COMPLETED SUCCESSFULLY');
      
    } else {
      console.log('❌ AUTO-SYNC FAILED:', response.data.message);
    }
  } catch (error) {
    console.log('💥 AUTO-SYNC ERROR:', error.message);
  }
}

// Start server and check connections
const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    // MySQL check
    const mysqlConn = await mysqlPool.getConnection();
    console.log("✅ MySQL connected successfully");
    mysqlConn.release();

    // SQL Server check
    try {
      const sqlConn = await sqlServerDb.getConnection();
      console.log("✅ Connected to SQL Server via ODBC");
      await sqlConn.close();
    } catch (err) {
      console.log("❌ SQL Server connection failed:", err.message);
    }

    app.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT}`);
      console.log(`📊 Auto Sync API: http://localhost:${PORT}/api/auto-sync`);
      console.log(`🚀 Startup Sync: http://localhost:${PORT}/api/startup-sync/status`);
      console.log(`❤️ Health check: http://localhost:${PORT}/api/health`);
      console.log('🔄 AUTO-SYNC STARTING IN 30 SECONDS...');
      console.log('='.repeat(50));
      
      // Start auto-sync after 30 seconds
      setTimeout(() => {
        runAutoSync();
      }, 30000);
    });

  } catch (err) {
    console.error("❌ MySQL connection failed:", err.message);
    process.exit(1);
  }
}

startServer();