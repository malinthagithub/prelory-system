const axios = require('axios');
const dayjs = require('dayjs');
const https = require('https');

// Disable SSL certificate verification
const agent = new https.Agent({
  rejectUnauthorized: false
});

class BioStar2AttendanceAPI {
  constructor(host, ac_port = 443, ta_port = 3002) {
    this.host = host;
    this.ac_port = ac_port;
    this.ta_port = ta_port;
    this.bs_session_id = "";
    this.user_id = "";
    this.cookies = {}; // Store cookies manually
    
    // Create axios instance
    this.client = axios.create({
      httpsAgent: agent,
      headers: {
        'Content-Type': 'application/json'
      }
    });
    
    // Add response interceptor to capture cookies
    this.client.interceptors.response.use((response) => {
      const setCookieHeader = response.headers['set-cookie'];
      if (setCookieHeader) {
        setCookieHeader.forEach(cookie => {
          const [cookieNameValue] = cookie.split(';');
          const [name, value] = cookieNameValue.split('=');
          this.cookies[name] = value;
        });
        console.log('Cookies stored:', this.cookies);
      }
      return response;
    });
    
    // Add request interceptor to send cookies
    this.client.interceptors.request.use((config) => {
      if (Object.keys(this.cookies).length > 0) {
        const cookieString = Object.entries(this.cookies)
          .map(([name, value]) => `${name}=${value}`)
          .join('; ');
        config.headers.Cookie = cookieString;
      }
      
      // Add session ID if available
      if (this.bs_session_id) {
        config.headers['bs-session-id'] = this.bs_session_id;
      }
      
      return config;
    });
  }

  async login_ac(username, password) {
    /** Login to BioStar2 Access Control API */
    const url = `https://${this.host}:${this.ac_port}/api/login`;
    const payload = { User: { login_id: username, password: password } };
    
    try {
      const response = await this.client.post(url, payload);
      if (response.status === 200) {
        this.bs_session_id = response.headers['bs-session-id'] || "";
        this.user_id = response.data.User?.user_id || "";
        console.log(`AC Login successful! Session ID: ${this.bs_session_id}`);
        return true;
      } else {
        console.log(`AC Login failed: ${response.status} - ${response.statusText}`);
        console.log(`Response: ${JSON.stringify(response.data)}`);
        return false;
      }
    } catch (error) {
      console.log(`AC Login error: ${error.message}`);
      if (error.response) {
        console.log(`Error status: ${error.response.status}`);
        console.log(`Error data: ${JSON.stringify(error.response.data)}`);
      }
      return false;
    }
  }

  async login_ta_sso() {
    /** Login to Time & Attendance API using SSO */
    if (!this.bs_session_id || !this.user_id) {
      console.log("Need to login to AC API first");
      return false;
    }
    
    const url = `https://${this.host}:${this.ta_port}/tna/login/sso`;
    const payload = {
      user_id: this.user_id,
      biostar_session_id: this.bs_session_id
    };
    
    try {
      const response = await this.client.post(url, payload);
      if (response.status === 200) {
        console.log("TA SSO Login successful!");
        return true;
      } else {
        console.log(`TA SSO Login failed: ${response.status} - ${response.statusText}`);
        console.log(`Response: ${JSON.stringify(response.data)}`);
        return false;
      }
    } catch (error) {
      console.log(`TA SSO Login error: ${error.message}`);
      if (error.response) {
        console.log(`Error status: ${error.response.status}`);
        console.log(`Error data: ${JSON.stringify(error.response.data)}`);
      }
      return false;
    }
  }

  async getPunchLogs(date = null) {
    /** Get punch logs with detailed information */
    if (!date) {
      date = dayjs().format('YYYY-MM-DD');
    }
    
    const url = `https://${this.host}:${this.ta_port}/tna/punch_logs/modified`;
    const payload = {
      date: date,
      day_start_time: 0
    }; 
    
    try {
      const response = await this.client.post(url, payload);
      
      if (response.status === 200) {
        console.log(`✅ Found ${response.data.total || 0} attendance records for ${date}`);
        return response.data;
      } else {
        console.log(`❌ Error getting punch logs: ${response.status} - ${response.statusText}`);
        console.log(`Response: ${JSON.stringify(response.data)}`);
        return null;
      }
    } catch (error) {
      console.log(`❌ Punch logs error: ${error.message}`);
      if (error.response) {
        console.log(`Error status: ${error.response.status}`);
        console.log(`Error data: ${JSON.stringify(error.response.data)}`);
        console.log(`Error headers: ${JSON.stringify(error.response.headers)}`);
      }
      return null;
    }
  }

  async displayAttendanceForDate(date) {
    /** Get and display attendance for a specific date with proper formatting by employee */
    console.log(`\n${'='.repeat(80)}`);
    console.log(`📅 ATTENDANCE FOR ${date}`);
    console.log(`${'='.repeat(80)}`);
    
    const data = await this.getPunchLogs(date);
    if (!data || !data.records) {
      console.log(`No attendance records found for ${date}`);
      return [];
    }
    
    const records = data.records;
    
    // Group records by user
    const userAttendance = {};
    
    for (const record of records) {
      // Extract user information from the correct nested structure
      const original_log = record.original_log || {};
      const user_info = original_log.user || {};
      const device_info = original_log.device || {};
      
      const user_id = user_info.user_id || 'Unknown';
      const user_name = user_info.name || (user_id !== 'Unknown' ? `Employee ${user_id}` : 'Unknown Employee');
      
      // Extract time from original_log first, then fallback to device_datetime
      let punch_time = original_log.device_datetime || record.device_datetime;
      
      // Extract device information
      const device_name = device_info.name || 'Unknown Device';
      
      // Parse and format time
      let formatted_time = "Unknown Time";
      let sort_time = dayjs('1970-01-01'); // Default minimal date
      
      if (punch_time) {
        try {
          // Try parsing the original_log format first (YYYY-MM-DD HH:MM:SS)
          if (typeof punch_time === 'string' && punch_time.includes(' ') && !punch_time.includes('T')) {
            const local_time = dayjs(punch_time, 'YYYY-MM-DD HH:mm:ss');
            formatted_time = local_time.format('hh:mm:ss A');
            sort_time = local_time;
          } else {
            // Parse ISO format and convert to local time (IST: +5:30)
            const utc_time = dayjs(punch_time);
            const local_time = utc_time.add(5, 'hour').add(30, 'minute');
            formatted_time = local_time.format('hh:mm:ss A');
            sort_time = local_time;
          }
        } catch (error) {
          console.log(`Time parsing error: ${error.message}`);
          formatted_time = String(punch_time);
        }
      }
      
      if (!userAttendance[user_id]) {
        userAttendance[user_id] = [];
      }
      
      userAttendance[user_id].push({
        user_name: user_name,
        time: formatted_time,
        device: device_name,
        sort_time: sort_time,
        raw_record: record
      });
    }
    
    // Display attendance by user (sorted by user_id for consistency)
    let total_punches = 0;
    const sortedUsers = Object.entries(userAttendance).sort((a, b) => 
      a[1][0].user_name.localeCompare(b[1][0].user_name)
    );
    
    for (const [user_id, punches] of sortedUsers) {
      const user_name = punches[0].user_name;
      console.log(`\n👤 ${user_name} (ID: ${user_id})`);
      console.log(`${'─'.repeat(70)}`);
      
      // Sort punches by time
      const sortedPunches = punches.sort((a, b) => 
        a.sort_time - b.sort_time
      );
      
      // Group consecutive punches to determine IN/OUT pattern
      let in_out_sequence = [];
      let last_punch_time = null;
      
      for (const punch of sortedPunches) {
        const current_time = punch.sort_time;
        
        // If more than 30 minutes gap, consider it a new session
        if (last_punch_time && 
            (current_time - last_punch_time) > 1800000) {  // 30 minutes in milliseconds
          // Reset pattern - next punch is likely IN
          in_out_sequence = [];
        }
        
        // Determine if this should be IN or OUT
        let punch_type = "🟢 IN ";
        if (in_out_sequence.length % 2 === 1) {
          punch_type = "🔴 OUT";
        }
        
        in_out_sequence.push(punch_type);
        
        console.log(`  ${punch_type} | ⏰ ${punch.time} | 📍 ${punch.device}`);
        total_punches += 1;
        last_punch_time = current_time;
      }
      
      // Calculate work duration if we have pairs
      if (sortedPunches.length >= 2) {
        let work_sessions = [];
        for (let i = 0; i < sortedPunches.length - 1; i += 2) {
          if (i + 1 < sortedPunches.length) {
            const in_time = sortedPunches[i].sort_time;
            const out_time = sortedPunches[i + 1].sort_time;
            const duration = out_time - in_time;
            if (duration > 60000) {  // More than 1 minute
              work_sessions.push(duration);
            }
          }
        }
        
        if (work_sessions.length > 0) {
          const total_work_time = work_sessions.reduce((sum, duration) => sum + duration, 0);
          const hours = Math.floor(total_work_time / 3600000);
          const minutes = Math.floor((total_work_time % 3600000) / 60000);
          console.log(`  📊 Total work time: ${hours}h ${minutes}m`);
        }
      }
      
      console.log();  // Empty line between employees
    }
    
    console.log(`📊 Total punches recorded: ${total_punches}`);
    console.log(`👥 Total employees: ${Object.keys(userAttendance).length}`);
    
    return records;
  }

  async getAttendanceSummaryRange(start_date, end_date) {
    /** Get attendance summary for multiple dates */
    console.log(`\n${'='.repeat(80)}`);
    console.log(`📈 ATTENDANCE SUMMARY FROM ${start_date} TO ${end_date}`);
    console.log(`${'='.repeat(80)}`);
    
    let current_date = dayjs(start_date);
    const end_date_obj = dayjs(end_date);
    
    const daily_totals = {};
    
    while (current_date <= end_date_obj) {
      const date_str = current_date.format('YYYY-MM-DD');
      const records = await this.displayAttendanceForDate(date_str);
      daily_totals[date_str] = Array.isArray(records) ? records.length : 0;
      current_date = current_date.add(1, 'day');
    }
    
    // Summary table
    console.log(`\n${'='.repeat(50)}`);
    console.log("📋 DAILY SUMMARY");
    console.log(`${'='.repeat(50)}`);
    for (const [date, count] of Object.entries(daily_totals)) {
      const day_name = dayjs(date).format('dddd');
      console.log(`${date} (${day_name}): ${count} punches`);
    }
    
    const total_records = Object.values(daily_totals).reduce((sum, count) => sum + count, 0);
    console.log(`\n🎯 Total punches in period: ${total_records}`);
    return daily_totals;
  }

  // New method to get formatted attendance data for API responses
  async getFormattedAttendance(date = null) {
    if (!date) {
      date = dayjs().format('YYYY-MM-DD');
    }
    
    const data = await this.getPunchLogs(date);
    if (!data || !data.records) {
      return { date, employees: [], totalPunches: 0, totalEmployees: 0 };
    }
    
    const records = data.records;
    const userAttendance = {};
    
    for (const record of records) {
      const original_log = record.original_log || {};
      const user_info = original_log.user || {};
      const device_info = original_log.device || {};
      
      const user_id = user_info.user_id || 'Unknown';
      const user_name = user_info.name || (user_id !== 'Unknown' ? `Employee ${user_id}` : 'Unknown Employee');
      
      let punch_time = original_log.device_datetime || record.device_datetime;
      const device_name = device_info.name || 'Unknown Device';
      
      let formatted_time = "Unknown Time";
      let sort_time = dayjs('1970-01-01');
      
      if (punch_time) {
        try {
          if (typeof punch_time === 'string' && punch_time.includes(' ') && !punch_time.includes('T')) {
            const local_time = dayjs(punch_time, 'YYYY-MM-DD HH:mm:ss');
            formatted_time = local_time.format('hh:mm:ss A');
            sort_time = local_time;
          } else {
            const utc_time = dayjs(punch_time);
            const local_time = utc_time.add(5, 'hour').add(30, 'minute');
            formatted_time = local_time.format('hh:mm:ss A');
            sort_time = local_time;
          }
        } catch (error) {
          formatted_time = String(punch_time);
        }
      }
      
      if (!userAttendance[user_id]) {
        userAttendance[user_id] = {
          user_id,
          user_name,
          punches: []
        };
      }
      
      userAttendance[user_id].punches.push({
        time: formatted_time,
        device: device_name,
        sort_time: sort_time.valueOf(),
        raw_record: record
      });
    }
    
    // Process each user's punches
    const employees = Object.values(userAttendance).map(employee => {
      // Sort punches by time
      employee.punches.sort((a, b) => a.sort_time - b.sort_time);
      
      // Determine in/out status for each punch
      let in_out_sequence = [];
      let last_punch_time = null;
      
      employee.punches = employee.punches.map(punch => {
        const current_time = punch.sort_time;
        
        if (last_punch_time && (current_time - last_punch_time) > 1800000) {
          in_out_sequence = [];
        }
        
        const punch_type = in_out_sequence.length % 2 === 0 ? "IN" : "OUT";
        in_out_sequence.push(punch_type);
        last_punch_time = current_time;
        
        return {
          ...punch,
          type: punch_type
        };
      });
      
      return employee;
    });
    
    return {
      date,
      employees,
      totalPunches: records.length,
      totalEmployees: employees.length
    };
  }
}

// Export the class for use in other files
module.exports = BioStar2AttendanceAPI;

// Run if this file is executed directly
if (require.main === module) {
  // Load environment variables if running directly
  require('dotenv').config();
  
  // Configuration from environment variables
  const HOST = process.env.BIOSTAR_HOST || "192.168.0.84";
  const AC_PORT = parseInt(process.env.BIOSTAR_AC_PORT) || 443;
  const TA_PORT = parseInt(process.env.BIOSTAR_TA_PORT) || 3002;
  const USERNAME = process.env.BIOSTAR_USERNAME || "admin";
  const PASSWORD = process.env.BIOSTAR_PASSWORD || "cenmetrix@123";
  
  async function main() {
    // Initialize API
    const api = new BioStar2AttendanceAPI(HOST, AC_PORT, TA_PORT);
    
    // Login
    if (await api.login_ac(USERNAME, PASSWORD) && await api.login_ta_sso()) {
      console.log("\n🎉 LOGIN SUCCESSFUL!");
      
      // Get attendance for today
      const today = dayjs().format('YYYY-MM-DD');
      await api.displayAttendanceForDate(today);
      
      // Get summary for last few days
      const start_date = dayjs().subtract(6, 'day').format('YYYY-MM-DD');
      const end_date = dayjs().format('YYYY-MM-DD');
      await api.getAttendanceSummaryRange(start_date, end_date);
    } else {
      console.log("❌ Login failed!");
    }
  }
  
  main().catch(console.error);
}