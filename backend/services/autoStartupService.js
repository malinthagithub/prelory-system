const axios = require('axios');
const db = require("../config/db");

class AutoStartupService {
  constructor() {
    this.isRunning = false;
  }

  // Start auto-sync on application startup
  async startAutoSync() {
    if (this.isRunning) {
      console.log('🔄 Auto-sync service already running');
      return;
    }

    this.isRunning = true;
    console.log('🚀 Starting Auto-Sync Service on Startup...');

    try {
      // Wait for server to be fully started (30 seconds)
      console.log('⏳ Waiting for server to start...');
      await this.delay(30000);

      // Run sync for last 7 days
      await this.syncLast7Days();

      console.log('✅ Auto-sync startup completed successfully');

    } catch (error) {
      console.error('❌ Auto-sync startup failed:', error.message);
    }
  }

  // Sync last 7 days of data
  async syncLast7Days() {
    try {
      const endDate = new Date();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - 7);
      
      const startDateStr = startDate.toISOString().split('T')[0];
      const endDateStr = endDate.toISOString().split('T')[0];

      console.log(`🔄 Auto-syncing last 7 days data: ${startDateStr} to ${endDateStr}`);

      const response = await axios.post('http://localhost:5000/api/auto-sync/date-range', {
        start_date: startDateStr,
        end_date: endDateStr
      });

      if (response.data.success) {
        console.log('✅ Last 7 days sync completed successfully');
        console.log(`📊 Total records: ${response.data.data.total_records}`);
        console.log(`👥 Employees synced: ${response.data.data.synced_employees}/${response.data.data.total_employees}`);
        
        // Log the sync result
        await this.logSyncResult('last_7_days', response.data.data);
        
      } else {
        console.error('❌ Last 7 days sync failed:', response.data.message);
      }

      return response.data;

    } catch (error) {
      console.error('❌ Last 7 days sync error:', error.message);
      throw error;
    }
  }

  // Optional: Also sync today's data if available
  async syncToday() {
    try {
      const today = new Date().toISOString().split('T')[0];
      console.log(`🔄 Auto-syncing today's data: ${today}`);

      const response = await axios.post('http://localhost:5000/api/auto-sync/date', {
        date: today
      });

      if (response.data.success) {
        console.log('✅ Today sync completed');
        console.log(`📊 Total records: ${response.data.data.total_records}`);
        
        await this.logSyncResult('today', response.data.data);
      }

      return response.data;

    } catch (error) {
      console.error('❌ Today sync error:', error.message);
    }
  }

  // Log sync results to database
  async logSyncResult(type, data) {
    try {
      await db.execute(
        `INSERT INTO startup_sync_logs (sync_type, sync_date, total_employees, synced_employees, total_records, created_at) 
         VALUES (?, CURDATE(), ?, ?, ?, NOW())`,
        [type, data.total_employees, data.synced_employees, data.total_records]
      );
    } catch (error) {
      console.error('❌ Error logging sync result:', error.message);
    }
  }

  // Get startup sync status
  async getStartupStatus() {
    try {
      const [lastSync] = await db.execute(
        `SELECT * FROM startup_sync_logs ORDER BY created_at DESC LIMIT 1`
      );

      return {
        isRunning: this.isRunning,
        lastSync: lastSync[0] || null,
        serverTime: new Date().toISOString()
      };
    } catch (error) {
      throw error;
    }
  }

  // Helper function for delay
  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = new AutoStartupService();