const BioStar2AttendanceAPI = require('../utils/biostarApi');
const attendanceService = require('../services/attendanceService');

// Get attendance for a specific date
async function getAttendance(req, res) {
  try {
    const { date } = req.query;
    
    console.log('Fetching attendance for date:', date);
    
    const api = new BioStar2AttendanceAPI(
      process.env.BIOSTAR_HOST,
      parseInt(process.env.BIOSTAR_AC_PORT) || 443,
      parseInt(process.env.BIOSTAR_TA_PORT) || 3002
    );
    
    // Login to BioStar
    const acLogin = await api.login_ac(
      process.env.BIOSTAR_USERNAME,
      process.env.BIOSTAR_PASSWORD
    );
    
    if (!acLogin) {
      return res.status(500).json({ error: 'BioStar AC login failed' });
    }
    
    const taLogin = await api.login_ta_sso();
    if (!taLogin) {
      return res.status(500).json({ error: 'BioStar TA login failed' });
    }
    
    // Get formatted attendance data
    const attendanceData = await api.getFormattedAttendance(date);
    
    res.json({
      success: true,
      data: attendanceData
    });
  } catch (error) {
    console.error('Error fetching attendance:', error);
    res.status(500).json({ error: 'Failed to fetch attendance data', details: error.message });
  }
}

// Sync attendance with your database
async function syncAttendance(req, res) {
  try {
    const { date } = req.body;
    
    if (!date) {
      return res.status(400).json({ error: 'Date parameter is required' });
    }
    
    console.log('Syncing attendance for date:', date);
    
    const api = new BioStar2AttendanceAPI(
      process.env.BIOSTAR_HOST,
      parseInt(process.env.BIOSTAR_AC_PORT) || 443,
      parseInt(process.env.BIOSTAR_TA_PORT) || 3002
    );
    
    // Login to BioStar
    const acLogin = await api.login_ac(
      process.env.BIOSTAR_USERNAME,
      process.env.BIOSTAR_PASSWORD
    );
    
    if (!acLogin) {
      return res.status(500).json({ error: 'BioStar AC login failed' });
    }
    
    const taLogin = await api.login_ta_sso();
    if (!taLogin) {
      return res.status(500).json({ error: 'BioStar TA login failed' });
    }
    
    // Get formatted attendance data
    const attendanceData = await api.getFormattedAttendance(date);
    
    // Save to database
    await attendanceService.saveAttendanceRecords(attendanceData);
    
    res.json({
      success: true,
      message: `Synced ${attendanceData.totalPunches} punches for ${attendanceData.totalEmployees} employees`,
      data: attendanceData
    });
  } catch (error) {
    console.error('Error syncing attendance:', error);
    res.status(500).json({ error: 'Failed to sync attendance data', details: error.message });
  }
}

// Get attendance from database
async function getAttendanceFromDB(req, res) {
  try {
    const { date } = req.query;
    
    if (!date) {
      return res.status(400).json({ error: 'Date parameter is required' });
    }
    
    const attendanceData = await attendanceService.getAttendanceByDate(date);
    
    res.json({
      success: true,
      data: attendanceData
    });
  } catch (error) {
    console.error('Error getting attendance from DB:', error);
    res.status(500).json({ error: 'Failed to get attendance data', details: error.message });
  }
}

module.exports = {
  getAttendance,
  syncAttendance,
  getAttendanceFromDB
};