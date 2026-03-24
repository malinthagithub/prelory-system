// biostar_attendance.js
require('dotenv').config();
const axios = require('axios');
const dayjs = require('dayjs');
const https = require('https');

// Disable SSL certificate verification (self-signed certs)
const agent = new https.Agent({
  rejectUnauthorized: false
});

class BioStar2AttendanceAPI {
  constructor() {
    this.host = process.env.BIOSTAR_HOST || "192.168.0.84";
    this.ac_port = process.env.BIOSTAR_AC_PORT || 443;
    this.ta_port = process.env.BIOSTAR_TA_PORT || 3002;
    this.username = process.env.BIOSTAR_USERNAME || "admin";
    this.password = process.env.BIOSTAR_PASSWORD || "cenmetrix@123";

    this.bs_session_id = "";
    this.user_id = "";

    this.client = axios.create({
      httpsAgent: agent,
      headers: { "Content-Type": "application/json" }
    });
  }

  async login_ac() {
    const url = `https://${this.host}:${this.ac_port}/api/login`;
    const payload = { User: { login_id: this.username, password: this.password } };

    try {
      const response = await this.client.post(url, payload);
      if (response.status === 200) {
        this.bs_session_id = response.headers['bs-session-id'] || "";
        this.user_id = response.data.User?.user_id || "";
        console.log(`✅ AC Login successful! Session ID: ${this.bs_session_id}`);
        return true;
      }
    } catch (error) {
      console.error("❌ AC Login error:", error.message);
    }
    return false;
  }

  async login_ta_sso() {
    if (!this.bs_session_id || !this.user_id) {
      console.log("⚠️ AC login required first");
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
        console.log("✅ TA SSO Login successful!");
        return true;
      }
    } catch (error) {
      console.error("❌ TA SSO Login error:", error.message);
    }
    return false;
  }

  async getPunchLogs(date = null) {
    if (!date) {
      date = dayjs().format('YYYY-MM-DD');
    }
    const url = `https://${this.host}:${this.ta_port}/tna/punch_logs/modified`;
    const payload = { date, day_start_time: 0 };

    try {
      const response = await this.client.post(url, payload);
      if (response.status === 200) {
        console.log(`📂 Found ${response.data.total || 0} records for ${date}`);
        return response.data;
      }
    } catch (error) {
      console.error("❌ Punch logs error:", error.message);
    }
    return null;
  }

  async displayAttendanceForDate(date) {
    console.log(`\n${"=".repeat(80)}`);
    console.log(`📅 ATTENDANCE FOR ${date}`);
    console.log(`${"=".repeat(80)}`);

    const data = await this.getPunchLogs(date);
    if (!data || !data.records) {
      console.log(`⚠️ No records found for ${date}`);
      return [];
    }

    const userAttendance = {};
    for (const record of data.records) {
      const original_log = record.original_log || {};
      const user = original_log.user || {};
      const device = original_log.device || {};

      const user_id = user.user_id || "Unknown";
      const user_name = user.name || `Employee ${user_id}`;
      const punch_time = original_log.device_datetime || record.device_datetime;
      const device_name = device.name || "Unknown Device";

      let sort_time = dayjs("1970-01-01");
      let formatted_time = "Unknown";
      if (punch_time) {
        try {
          if (typeof punch_time === "string" && punch_time.includes(" ") && !punch_time.includes("T")) {
            const t = dayjs(punch_time, "YYYY-MM-DD HH:mm:ss");
            sort_time = t;
            formatted_time = t.format("hh:mm:ss A");
          } else {
            const t = dayjs(punch_time).add(5, "hour").add(30, "minute");
            sort_time = t;
            formatted_time = t.format("hh:mm:ss A");
          }
        } catch {
          formatted_time = String(punch_time);
        }
      }

      if (!userAttendance[user_id]) userAttendance[user_id] = [];
      userAttendance[user_id].push({ user_name, sort_time, formatted_time, device_name });
    }

    let total_punches = 0;
    for (const [uid, punches] of Object.entries(userAttendance)) {
      console.log(`\n👤 ${punches[0].user_name} (ID: ${uid})`);
      console.log(`${"─".repeat(60)}`);

      const sorted = punches.sort((a, b) => a.sort_time - b.sort_time);
      let seq = [];
      let last_time = null;

      for (const punch of sorted) {
        if (last_time && (punch.sort_time - last_time) > 30 * 60 * 1000) {
          seq = [];
        }
        const type = seq.length % 2 === 0 ? "🟢 IN " : "🔴 OUT";
        seq.push(type);
        console.log(`  ${type} | ⏰ ${punch.formatted_time} | 📍 ${punch.device_name}`);
        last_time = punch.sort_time;
        total_punches++;
      }
    }

    console.log(`\n📊 Total punches: ${total_punches}`);
    console.log(`👥 Employees: ${Object.keys(userAttendance).length}`);
    return data.records;
  }

  async getAttendanceSummaryRange(start, end) {
    console.log(`\n${"=".repeat(80)}`);
    console.log(`📈 ATTENDANCE SUMMARY ${start} → ${end}`);
    console.log(`${"=".repeat(80)}`);

    let d = dayjs(start);
    const end_d = dayjs(end);
    const summary = {};

    while (d <= end_d) {
      const dateStr = d.format("YYYY-MM-DD");
      const records = await this.displayAttendanceForDate(dateStr);
      summary[dateStr] = records.length;
      d = d.add(1, "day");
    }

    console.log(`\n${"-".repeat(40)}\n📋 DAILY SUMMARY\n${"-".repeat(40)}`);
    for (const [date, count] of Object.entries(summary)) {
      console.log(`${date} (${dayjs(date).format("dddd")}): ${count} punches`);
    }
  }
}

async function main() {
  const api = new BioStar2AttendanceAPI();
  if (await api.login_ac() && await api.login_ta_sso()) {
    console.log("\n🎉 LOGIN SUCCESSFUL");

    const today = dayjs().format("YYYY-MM-DD");
    await api.displayAttendanceForDate(today);

    const start = dayjs().subtract(2, "day").format("YYYY-MM-DD");
    const end = dayjs().format("YYYY-MM-DD");
    await api.getAttendanceSummaryRange(start, end);
  } else {
    console.log("❌ Login failed");
  }
}

if (require.main === module) {
  main().catch(console.error);
}

module.exports = BioStar2AttendanceAPI;
