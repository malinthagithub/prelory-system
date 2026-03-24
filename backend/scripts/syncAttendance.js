require('dotenv').config();
const BioStar2AttendanceAPI = require('../utils/biostarApi');
const attendanceService = require('../services/attendanceService');
const dayjs = require('dayjs');

async function syncDailyAttendance() {
  try {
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
      throw new Error('BioStar AC login failed');
    }
    
    const taLogin = await api.login_ta_sso();
    if (!taLogin) {
      throw new Error('BioStar TA login failed');
    }

    // Sync for 24 days back (including today = 25 days total)
    const datesToSync = [];
    
    // Generate dates from today going back 24 days
    for (let i = 0; i <= 40; i++) {
      datesToSync.push(dayjs().subtract(i, 'day').format('YYYY-MM-DD'));
    }
    
    // Alternative way to be more explicit:
    // const datesToSync = [
    //   dayjs().format('YYYY-MM-DD'),                     // Today
    //   dayjs().subtract(1, 'day').format('YYYY-MM-DD'), // Yesterday
    //   dayjs().subtract(2, 'day').format('YYYY-MM-DD'), // 2 days back
    //   ... (continues for 24 days back)
    //   dayjs().subtract(24, 'day').format('YYYY-MM-DD') // 24 days back
    // ];

    let totalSaved = 0;
    let totalSkipped = 0;
    
    // Log sync information
    console.log(`\n🕐 SYNC STARTED AT: ${dayjs().format('YYYY-MM-DD HH:mm:ss')}`);
    console.log(`📅 Syncing ${datesToSync.length} days of data:`);
    console.log(`   From: ${datesToSync[datesToSync.length - 1]} (24 days ago)`);
    console.log(`   To:   ${datesToSync[0]} (today)`);
    console.log(`📋 Dates: ${datesToSync.join(', ')}`);
    console.log(`${'='.repeat(80)}`);

    // Process each date
    for (let index = 0; index < datesToSync.length; index++) {
      const date = datesToSync[index];
      const daysAgo = index;
      const dayName = dayjs(date).format('dddd');
      
      console.log(`\n🔄 [${index + 1}/${datesToSync.length}] Syncing: ${date} (${dayName}, ${daysAgo === 0 ? 'Today' : `${daysAgo} days ago`})`);
      
      try {
        // Get formatted attendance data for this date
        const attendanceData = await api.getFormattedAttendance(date);
        
        // Log what we found
        if (attendanceData.totalPunches > 0) {
          console.log(`   📊 Found: ${attendanceData.totalPunches} punches from ${attendanceData.totalEmployees} employees`);
        } else {
          console.log(`   📊 No attendance data found for ${date}`);
        }
        
        // Save to database
        const result = await attendanceService.saveAttendanceRecords(attendanceData);
        
        if (result) {
          totalSaved += result.saved || 0;
          totalSkipped += result.skipped || 0;
          
          if (result.saved > 0 || result.skipped > 0) {
            console.log(`   💾 Database: Saved ${result.saved || 0} new punches, Skipped ${result.skipped || 0} duplicates`);
          }
        }
        
        console.log(`   ✅ Successfully processed ${date}`);
        
        // Add a delay between API calls to avoid overwhelming the server
        if (index < datesToSync.length - 1) {
          console.log(`   ⏳ Waiting 2 seconds before next sync...`);
          await new Promise(resolve => setTimeout(resolve, 2000));
        }
        
      } catch (error) {
        console.error(`   ❌ Failed to sync ${date}:`, error.message);
        // Continue with next date even if one fails
        continue;
      }
    }
    
    // Final summary
    console.log(`\n${'='.repeat(80)}`);
    console.log(`📊 SYNC SUMMARY:`);
    console.log(`🗓️  Period: ${datesToSync[datesToSync.length - 1]} to ${datesToSync[0]} (25 days)`);
    console.log(`✅ Total Saved: ${totalSaved} punch records`);
    console.log(`⏭️  Total Skipped: ${totalSkipped} duplicates`);
    console.log(`🕐 Completed at: ${dayjs().format('YYYY-MM-DD HH:mm:ss')}`);
    console.log(`${'='.repeat(80)}`);
    
    return true;
    
  } catch (error) {
    console.error('❌ Error in sync process:', error);
    return false;
  }
}

// Alternative function for custom date range sync
async function syncCustomDateRange(startDate, endDate) {
  try {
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
      throw new Error('BioStar AC login failed');
    }
    
    const taLogin = await api.login_ta_sso();
    if (!taLogin) {
      throw new Error('BioStar TA login failed');
    }

    // Generate date range
    const datesToSync = [];
    let currentDate = dayjs(startDate);
    const endDateObj = dayjs(endDate);
    
    while (currentDate <= endDateObj) {
      datesToSync.push(currentDate.format('YYYY-MM-DD'));
      currentDate = currentDate.add(1, 'day');
    }
    
    console.log(`\n🕐 CUSTOM RANGE SYNC STARTED AT: ${dayjs().format('YYYY-MM-DD HH:mm:ss')}`);
    console.log(`📅 Syncing ${datesToSync.length} days from ${startDate} to ${endDate}`);
    console.log(`${'='.repeat(80)}`);
    
    let totalSaved = 0;
    let totalSkipped = 0;
    
    for (let index = 0; index < datesToSync.length; index++) {
      const date = datesToSync[index];
      const dayName = dayjs(date).format('dddd');
      
      console.log(`\n🔄 [${index + 1}/${datesToSync.length}] Syncing: ${date} (${dayName})`);
      
      try {
        const attendanceData = await api.getFormattedAttendance(date);
        
        if (attendanceData.totalPunches > 0) {
          console.log(`   📊 Found: ${attendanceData.totalPunches} punches from ${attendanceData.totalEmployees} employees`);
        } else {
          console.log(`   📊 No data found for ${date}`);
        }
        
        const result = await attendanceService.saveAttendanceRecords(attendanceData);
        
        if (result) {
          totalSaved += result.saved || 0;
          totalSkipped += result.skipped || 0;
          console.log(`   💾 Saved: ${result.saved || 0}, Skipped: ${result.skipped || 0}`);
        }
        
        console.log(`   ✅ Completed ${date}`);
        
        if (index < datesToSync.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 1500));
        }
        
      } catch (error) {
        console.error(`   ❌ Failed to sync ${date}:`, error.message);
      }
    }
    
    console.log(`\n📊 CUSTOM SYNC SUMMARY: Saved ${totalSaved}, Skipped ${totalSkipped}`);
    return true;
    
  } catch (error) {
    console.error('❌ Error in custom range sync:', error);
    return false;
  }
}

// Run if called directly
if (require.main === module) {
  // Check for command line arguments
  const args = process.argv.slice(2);
  
  if (args.length >= 2 && args[0] === '--range') {
    // Custom date range: node script.js --range 2025-09-01 2025-09-25
    const startDate = args[1];
    const endDate = args[2] || dayjs().format('YYYY-MM-DD');
    
    console.log(`🎯 Running custom date range sync: ${startDate} to ${endDate}`);
    
    syncCustomDateRange(startDate, endDate)
      .then(success => {
        if (success) {
          console.log('\n🎉 Custom range sync completed successfully!');
          process.exit(0);
        } else {
          console.log('\n💥 Custom range sync failed!');
          process.exit(1);
        }
      })
      .catch(error => {
        console.error('💥 Unexpected error:', error);
        process.exit(1);
      });
  } else {
    // Default 24-day sync
    console.log(`🎯 Running 24-day back sync (25 days total including today)`);
    
    syncDailyAttendance()
      .then(success => {
        if (success) {
          console.log('\n🎉 24-day sync completed successfully!');
          process.exit(0);
        } else {
          console.log('\n💥 24-day sync failed!');
          process.exit(1);
        }
      })
      .catch(error => {
        console.error('💥 Unexpected error:', error);
        process.exit(1);
      });
  }
}

module.exports = { 
  syncDailyAttendance, 
  syncCustomDateRange 
};