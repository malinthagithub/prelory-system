// incentiveCalculator.js - Fixed version with correct working hours calculation
const axios = require('axios');
const { calculateMonthlySalary, calculateDateRangeSalary } = require('./salaryCalculationService');

// UPDATED: Correct incentive matrix from your screenshot image
const INCENTIVE_MATRIX = {
    7: { // 7 late days (0-2 absent days column only)
        0: { percentage: 0, amount: 0 },
        0.5: { percentage: 0, amount: 0 },
        1: { percentage: 0, amount: 0 },
        1.5: { percentage: 0, amount: 0 },
        2: { percentage: 0, amount: 0 }
    },
    6: { // 6 late days (0-2 absent days column only)
        0: { percentage: 70, amount: 3150 },
        0.5: { percentage: 0, amount: 0 },
        1: { percentage: 0, amount: 0 },
        1.5: { percentage: 0, amount: 0 },
        2: { percentage: 0, amount: 0 }
    },
    5: { // 5 late days (0-2 and 1/2 absent days columns)
        0: { percentage: 80, amount: 3600 },
        0.5: { percentage: 60, amount: 2700 },
        1: { percentage: 0, amount: 0 },
        1.5: { percentage: 0, amount: 0 },
        2: { percentage: 0, amount: 0 }
    },
    3: { // 3-4 late days (0-2, 1/2, and 1 absent days columns)
        0: { percentage: 90, amount: 4050 },
        0.5: { percentage: 70, amount: 3150 },
        1: { percentage: 50, amount: 2250 },
        1.5: { percentage: 0, amount: 0 },
        2: { percentage: 0, amount: 0 }
    },
    0: { // 0-2 late days (all absent days columns)
        0: { percentage: 100, amount: 4500 },
        0.5: { percentage: 80, amount: 3600 },
        1: { percentage: 60, amount: 2700 },
        1.5: { percentage: 40, amount: 1800 },
        2: { percentage: 0, amount: 0 }
    }
};

// Store mapping cache
let storeMappingCache = null;
let lastStoreFetchTime = 0;
const STORE_CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

/**
 * Get store mapping from API
 */
async function getStoreMapping() {
    const now = Date.now();
    
    if (storeMappingCache && (now - lastStoreFetchTime) < STORE_CACHE_DURATION) {
        return storeMappingCache;
    }
    
    try {
        console.log('🔄 Fetching stores from API: http://localhost:5000/api/stores');
        const response = await axios.get('http://localhost:5000/api/stores');
        
        let stores = [];
        
        if (Array.isArray(response.data)) {
            stores = response.data;
            console.log(`✅ Stores API returned direct array with ${stores.length} stores`);
        } else if (response.data && Array.isArray(response.data.data)) {
            stores = response.data.data;
            console.log(`✅ Stores API returned array in data field with ${stores.length} stores`);
        } else if (response.data && response.data.success && Array.isArray(response.data.data)) {
            stores = response.data.data;
            console.log(`✅ Stores API returned success wrapper format with ${stores.length} stores`);
        } else {
            console.log('❌ Stores API returned unexpected format:', typeof response.data);
            return null;
        }
        
        if (!stores || stores.length === 0) {
            console.log('⚠️ Stores API returned empty array');
            return null;
        }
        
        console.log(`📊 Processing ${stores.length} stores...`);
        
        const codeToId = {};
        const idToCode = {};
        const idToName = {};
        
        stores.forEach((store) => {
            const storeId = store.store_id || store.id || store.storeId;
            const storeCode = store.store_code || store.code || store.storeCode;
            const storeName = store.store_name || store.name || store.storeName || storeCode;
            
            if (storeCode && storeId !== undefined && storeId !== null) {
                const numericStoreId = Number(storeId);
                const stringStoreCode = String(storeCode).trim();
                
                codeToId[stringStoreCode] = numericStoreId;
                idToCode[numericStoreId] = stringStoreCode;
                idToName[numericStoreId] = storeName;
            }
        });
        
        storeMappingCache = {
            codeToId,
            idToCode,
            idToName,
            stores
        };
        lastStoreFetchTime = now;
        
        console.log('✅ Store mapping loaded successfully');
        return storeMappingCache;
    } catch (error) {
        console.error('❌ Error fetching store mapping:', error.message);
        return null;
    }
}

/**
 * Get store ID from store code
 */
async function getStoreIdFromCode(storeCode) {
    console.log(`\n🔍 Looking up store ID for code: "${storeCode}"`);
    
    const mapping = await getStoreMapping();
    if (!mapping) {
        console.log(`❌ No store mapping available`);
        return null;
    }
    
    let storeId = mapping.codeToId[storeCode];
    
    if (storeId) {
        console.log(`✅ Found store ID: ${storeId} for code "${storeCode}"`);
        return storeId;
    }
    
    const storeCodeUpper = storeCode.toUpperCase();
    storeId = mapping.codeToId[storeCodeUpper];
    if (storeId) {
        console.log(`✅ Found store ID: ${storeId} for case-insensitive code "${storeCodeUpper}"`);
        return storeId;
    }
    
    const storeCodeTrimmed = storeCode.trim();
    if (storeCodeTrimmed !== storeCode) {
        storeId = mapping.codeToId[storeCodeTrimmed];
        if (storeId) {
            console.log(`✅ Found store ID: ${storeId} for trimmed code "${storeCodeTrimmed}"`);
            return storeId;
        }
    }
    
    console.log(`❌ Store code "${storeCode}" not found in mapping`);
    return null;
}

/**
 * Get store code from store ID
 */
async function getStoreCodeFromId(storeId) {
    const mapping = await getStoreMapping();
    if (!mapping) return null;
    
    return mapping.idToCode[storeId] || null;
}

/**
 * Get store name from store ID
 */
async function getStoreNameFromId(storeId) {
    const mapping = await getStoreMapping();
    if (!mapping) return null;
    
    return mapping.idToName[storeId] || null;
}

/**
 * Get daily incentive data for a specific month from API
 */
async function getDailyIncentivesForMonth(month) {
    try {
        const [year, monthNum] = month.split('-');
        const response = await axios.get(`http://localhost:5000/api/daily-incentive/month/${year}/${monthNum}`);
        
        if (response.data.success) {
            console.log(`📅 API: Found ${response.data.data.length} daily incentive records for ${month}`);
            
            const formattedData = response.data.data.map(row => ({
                ...row,
                date: new Date(row.date).toISOString().split('T')[0]
            }));
            
            return formattedData;
        } else {
            console.log('❌ API returned error:', response.data.error);
            return [];
        }
    } catch (error) {
        console.error('Error fetching daily incentives from API:', error.message);
        return [];
    }
}

/**
 * Get all holidays from database for a date range
 */
async function getHolidays(startDate, endDate) {
    const pool = require('../config/db');
    
    try {
        console.log('Fetching holidays for range:', startDate, 'to', endDate);
        
        // IMPORTANT: Use DATE() to get just the date part and avoid timezone issues
        const sql = `
            SELECT 
                DATE(holiday_date) as holiday_date, 
                holiday_name             
            FROM public_holidays 
            WHERE DATE(holiday_date) BETWEEN ? AND ?
            ORDER BY DATE(holiday_date)
        `;
        
        const [rows] = await pool.execute(sql, [startDate, endDate]);
        
        const holidayDates = rows.map(row => {
            const date = row.holiday_date;
            
            // Handle null/undefined
            if (!date) return null;
            
            // If it's a Date object, extract YYYY-MM-DD manually to avoid timezone
            if (date instanceof Date) {
                const year = date.getFullYear();
                const month = String(date.getMonth() + 1).padStart(2, '0');
                const day = String(date.getDate()).padStart(2, '0');
                return `${year}-${month}-${day}`;
            }
            
            // If it's a string, take first 10 characters
            if (typeof date === 'string') {
                return date.substring(0, 10);
            }
            
            return String(date).substring(0, 10);
        }).filter(date => date !== null); // Remove null values
        
        console.log('Found holidays:', holidayDates);
        return holidayDates;
    } catch (error) {
        console.error('Error fetching holidays:', error);
        return [];
    }
}

/**
 * Check if a date is a weekend (Saturday or Sunday)
 */
function isWeekend(dateString) {
    const date = new Date(dateString);
    const day = date.getDay();
    return day === 0 || day === 6;
}

/**
 * Calculate time difference in minutes
 */
function calculateTimeDifferenceInMinutes(startTime, endTime) {
    const [startHour, startMin, startSec] = startTime.split(':').map(Number);
    const [endHour, endMin, endSec] = endTime.split(':').map(Number);
    
    const startTotalMinutes = startHour * 60 + startMin + startSec / 60;
    const endTotalMinutes = endHour * 60 + endMin + endSec / 60;
    
    // Handle overnight shifts
    if (endTotalMinutes < startTotalMinutes) {
        return (24 * 60 - startTotalMinutes) + endTotalMinutes;
    }
    
    return endTotalMinutes - startTotalMinutes;
}

/**
 * FIXED: Calculate working hours by intelligently pairing IN and OUT punches
 * This matches the salary calculation service logic
 */
function calculateWorkingHoursFromPunches(punches) {
    if (!punches || punches.length < 2) {
        return 0;
    }
    
    // Sort punches by time
    const sortedPunches = [...punches].sort((a, b) => {
        return a.time.localeCompare(b.time);
    });
    
    let totalMinutes = 0;
    let validPairs = 0;
    let i = 0;
    
    console.log(`   📊 Processing ${sortedPunches.length} punches for working hours`);
    
    while (i < sortedPunches.length - 1) {
        const currentPunch = sortedPunches[i];
        const nextPunch = sortedPunches[i + 1];
        
        // Case 1: Current is IN and next is OUT - perfect pair
        if (currentPunch.type === 'IN' && nextPunch.type === 'OUT') {
            const minutes = calculateTimeDifferenceInMinutes(currentPunch.time, nextPunch.time);
            totalMinutes += minutes;
            validPairs++;
            console.log(`   ✅ Pair ${validPairs}: IN ${currentPunch.time} → OUT ${nextPunch.time} = ${minutes.toFixed(2)} minutes`);
            i += 2; // Skip both punches
        }
        // Case 2: Current is IN and next is also IN - look ahead for next OUT
        else if (currentPunch.type === 'IN' && nextPunch.type === 'IN') {
            // Find the next OUT after this IN
            let foundOut = false;
            for (let j = i + 1; j < sortedPunches.length; j++) {
                if (sortedPunches[j].type === 'OUT') {
                    const minutes = calculateTimeDifferenceInMinutes(currentPunch.time, sortedPunches[j].time);
                    totalMinutes += minutes;
                    validPairs++;
                    console.log(`   ✅ Pair ${validPairs}: IN ${currentPunch.time} → OUT ${sortedPunches[j].time} = ${minutes.toFixed(2)} minutes (skipped intermediate IN)`);
                    i = j + 1; // Skip to after the OUT punch
                    foundOut = true;
                    break;
                }
            }
            if (!foundOut) {
                console.log(`   ⚠️ No matching OUT found for IN at ${currentPunch.time}`);
                i++;
            }
        }
        // Case 3: Current is OUT - skip it (should be handled by previous IN)
        else {
            i++;
        }
    }
    
    // Check for unpaired IN at the end
    if (i < sortedPunches.length && sortedPunches[i].type === 'IN') {
        console.log(`   ⚠️ Unpaired IN at end of day: ${sortedPunches[i].time}`);
    }
    
    const hoursWorked = parseFloat((totalMinutes / 60).toFixed(2));
    console.log(`   ⏱️ TOTAL: ${validPairs} valid pairs, ${totalMinutes.toFixed(2)} minutes = ${hoursWorked} hours`);
    
    return hoursWorked;
}

/**
 * FIXED: Calculate actual attendance - TRUST THE DATABASE, NO HARDCODED HOLIDAYS
 * Less than 4h = 0 present, 1 absent
 * 4-8h = 0.5 present, 0.5 absent
 * 8+ h = 1 present, 0 absent
 */
/**
 * FIXED: Calculate actual attendance - TRUST THE DATABASE, NO HARDCODED HOLIDAYS
 * Working hours = FIRST IN to LAST OUT
 * Less than 4h = 0 present, 1 absent
 * 4-8h = 0.5 present, 0.5 absent
 * 8+ h = 1 present, 0 absent
 */
async function calculateActualAttendance(employeeId, startDate, endDate) {
    const pool = require('../config/db');
    const holidays = await getHolidays(startDate, endDate);
    
    try {
        console.log(`\n🎯 CALCULATING ATTENDANCE for employee ${employeeId} from ${startDate} to ${endDate}`);
        console.log(`📅 Holidays from DB:`, holidays);
        
        // USE HOLIDAYS DIRECTLY FROM DATABASE - NO MODIFICATION
        const cleanedHolidays = [...holidays];
        
        console.log(`📅 Using holidays:`, cleanedHolidays);
        
        const [rawRecords] = await pool.execute(
            `SELECT 
                id,
                employee_id,
                punch_time,
                punch_type,
                DATE(punch_time) as punch_date,
                TIME(punch_time) as punch_time_only
            FROM employee_attendance 
            WHERE employee_id = ? 
            AND DATE(punch_time) BETWEEN ? AND ?
            ORDER BY DATE(punch_time), punch_time ASC`,
            [employeeId, startDate, endDate]
        );
        
        console.log(`📊 RAW RECORDS: Found ${rawRecords.length} total attendance records for employee ${employeeId}`);
        
        if (rawRecords.length === 0) {
            console.log(`⚠️ No attendance records found for employee ${employeeId} in date range`);
            
            let totalWeekdays = 0;
            const currentDate = new Date(startDate);
            const endDateObj = new Date(endDate);
            
            while (currentDate <= endDateObj) {
                const dateString = currentDate.toISOString().split('T')[0];
                const isWeekendDay = isWeekend(dateString);
                const isHoliday = cleanedHolidays.includes(dateString);
                
                if (!isWeekendDay && !isHoliday) {
                    totalWeekdays++;
                }
                currentDate.setDate(currentDate.getDate() + 1);
            }
            
            return {
                presentDays: 0,
                halfDays: 0,
                lateDays: 0,
                totalAbsentDays: totalWeekdays,
                totalWeekdays: totalWeekdays,
                extraIncentiveDays: 0,
                holidays: cleanedHolidays.length
            };
        }
        
        // Group by date
        const attendanceByDate = {};
        const datesWithAttendance = [];
        
        rawRecords.forEach(record => {
            let dateStr;
            if (record.punch_date instanceof Date) {
                const year = record.punch_date.getFullYear();
                const month = String(record.punch_date.getMonth() + 1).padStart(2, '0');
                const day = String(record.punch_date.getDate()).padStart(2, '0');
                dateStr = `${year}-${month}-${day}`;
            } else {
                dateStr = String(record.punch_date).substring(0, 10);
            }
            
            if (!attendanceByDate[dateStr]) {
                attendanceByDate[dateStr] = {
                    date: dateStr,
                    punches: []
                };
                datesWithAttendance.push(dateStr);
            }
            
            attendanceByDate[dateStr].punches.push({
                time: record.punch_time_only,
                type: record.punch_type,
                fullTime: record.punch_time
            });
        });
        
        // Sort punches for each date by time
        Object.keys(attendanceByDate).forEach(date => {
            attendanceByDate[date].punches.sort((a, b) => {
                return a.time.localeCompare(b.time);
            });
        });
        
        console.log(`📅 Unique dates with attendance: ${datesWithAttendance.join(', ')}`);
        
        let totalPresentDays = 0;
        let halfDayCount = 0;
        let lateDays = 0;
        let totalWeekdays = 0;
        
        const currentDate = new Date(startDate);
        const endDateObj = new Date(endDate);
        
        // Process each day
        while (currentDate <= endDateObj) {
            const year = currentDate.getFullYear();
            const month = String(currentDate.getMonth() + 1).padStart(2, '0');
            const day = String(currentDate.getDate()).padStart(2, '0');
            const dateString = `${year}-${month}-${day}`;
            
            const isWeekendDay = isWeekend(dateString);
            const isHoliday = cleanedHolidays.includes(dateString);
            const hasAttendance = attendanceByDate[dateString] !== undefined;
            
            const isRegularWeekday = (!isWeekendDay && !isHoliday);
            
            if (isRegularWeekday) {
                totalWeekdays++;
            }
            
            if (hasAttendance && isRegularWeekday) {
                const dayData = attendanceByDate[dateString];
                const punches = dayData.punches;
                
                console.log(`\n📅 PROCESSING ${dateString}: ${punches.length} punches`);
                
                // ============= FIXED: FIRST IN / LAST OUT LOGIC =============
                let workingHours = 0;
                
                // Find FIRST IN punch
                let firstInTime = null;
                for (const punch of punches) {
                    if (punch.type === 'IN') {
                        firstInTime = punch.time;
                        break;
                    }
                }
                
                // Find LAST OUT punch
                let lastOutTime = null;
                for (let i = punches.length - 1; i >= 0; i--) {
                    if (punches[i].type === 'OUT') {
                        lastOutTime = punches[i].time;
                        break;
                    }
                }
                
                // Calculate working hours if we have both IN and OUT
                if (firstInTime && lastOutTime) {
                    workingHours = calculateTimeDifferenceInMinutes(firstInTime, lastOutTime) / 60;
                    workingHours = parseFloat(workingHours.toFixed(2));
                    console.log(`   ✅ FIRST IN: ${firstInTime} → LAST OUT: ${lastOutTime} = ${workingHours} hours`);
                } else {
                    console.log(`   ❌ Could not find both IN and OUT punches`);
                }
                
                // Check if late (first punch of the day)
                const firstPunchTime = punches.length > 0 ? punches[0].time : null;
                if (firstPunchTime) {
                    const [hours, minutes] = firstPunchTime.split(':').map(Number);
                    if (hours > 8 || (hours === 8 && minutes > 14)) {
                        lateDays++;
                        console.log(`   ⏰ ${dateString}: LATE DAY (first punch at ${firstPunchTime})`);
                    }
                }
                
                // CORRECT HOUR THRESHOLDS
                if (workingHours < 4) {
                    console.log(`   ❌ ${dateString}: LESS THAN 4 HOURS = 0 PRESENT (${workingHours}h)`);
                } 
                else if (workingHours >= 4 && workingHours < 8) {
                    totalPresentDays += 0.5;
                    halfDayCount++;
                    console.log(`   ⚠️ ${dateString}: 4-8 HOURS = 0.5 PRESENT (${workingHours}h) - HALF DAY`);
                } 
                else if (workingHours >= 8) {
                    totalPresentDays += 1;
                    console.log(`   ✅ ${dateString}: 8+ HOURS = 1 PRESENT (${workingHours}h) - FULL DAY`);
                }
                
            } else if (hasAttendance && !isRegularWeekday) {
                console.log(`   📅 ${dateString}: Attendance on ${isHoliday ? 'holiday' : 'weekend'} - not counted in present days`);
            } else if (!hasAttendance && isRegularWeekday) {
                console.log(`   ❌ ${dateString}: NO ATTENDANCE - ABSENT`);
            }
            
            currentDate.setDate(currentDate.getDate() + 1);
        }
        
        const totalAbsentDays = totalWeekdays - totalPresentDays;
        
        console.log(`\n📈 FINAL ATTENDANCE SUMMARY for Employee ${employeeId}:`);
        console.log(`   Total Weekdays: ${totalWeekdays}`);
        console.log(`   Present Days: ${totalPresentDays.toFixed(2)}`);
        console.log(`   Half Days: ${halfDayCount}`);
        console.log(`   Late Days: ${lateDays}`);
        console.log(`   Absent Days: ${totalAbsentDays.toFixed(2)}`);
        console.log(`   Holidays in period: ${cleanedHolidays.length}`);
        console.log(`   Holiday list: ${cleanedHolidays.join(', ')}`);
        
        return {
            presentDays: parseFloat(totalPresentDays.toFixed(2)),
            halfDays: halfDayCount,
            lateDays: lateDays,
            totalAbsentDays: parseFloat(totalAbsentDays.toFixed(2)),
            totalWeekdays: totalWeekdays,
            extraIncentiveDays: 0,
            holidays: cleanedHolidays.length
        };
        
    } catch (error) {
        console.error('Error calculating attendance:', error);
        throw error;
    }
}
/**
 * Check if employee was late based on punch times
 */
function checkIfLate(attendanceRecord, dateString) {
    const firstPunchTime = attendanceRecord.first_punch;
    
    if (!firstPunchTime) {
        return false;
    }
    
    console.log(`   🔍 Checking late for ${dateString}: First punch at ${firstPunchTime}`);
    
    const [hours, minutes] = firstPunchTime.split(':').map(Number);
    
    // Late if first punch after 8:15 AM
    if (hours > 8 || (hours === 8 && minutes > 14)) {
        console.log(`   ❗ LATE: First punch at ${firstPunchTime} (after 8:15 AM)`);
        return true;
    }
    
    return false;
}

/**
 * Calculate total working days using store ID mapping
 */
async function calculateTotalWorkingDays(startDate, endDate, dailyIncentives = [], storeCode) {
    const holidays = await getHolidays(startDate, endDate);
    
    let weekdays = 0;
    let extraIncentiveDays = 0;
    const currentDate = new Date(startDate);
    const endDateObj = new Date(endDate);
    
    console.log(`\n🔍 ====== DEBUG calculateTotalWorkingDays ======`);
    console.log(`📅 Date Range: ${startDate} to ${endDate}`);
    console.log(`🏪 Store Code: "${storeCode}"`);
    console.log(`📊 Daily incentives count: ${dailyIncentives.length}`);
    
    // Get store ID for this store code
    const storeId = await getStoreIdFromCode(storeCode);
    
    if (!storeId) {
        console.log(`❌ ERROR: Could not find store_id for store code "${storeCode}"`);
        
        // Fallback: Count only weekdays without extra incentive days
        while (currentDate <= endDateObj) {
            const dateString = currentDate.toISOString().split('T')[0];
            const isWeekendDay = isWeekend(dateString);
            const isHoliday = holidays.includes(dateString);
            
            if (!isWeekendDay && !isHoliday) {
                weekdays++;
            }
            
            currentDate.setDate(currentDate.getDate() + 1);
        }
        
        const totalWorkingDays = weekdays;
        
        console.log(`\n📊 ====== FALLBACK SUMMARY for Store ${storeCode} ======`);
        console.log(`   Regular Weekdays: ${weekdays}`);
        console.log(`   Extra Incentive Days: ${extraIncentiveDays} (store mapping failed)`);
        console.log(`   Total Working Days: ${totalWorkingDays}`);
        console.log(`   Holidays: ${holidays.length}`);
        console.log(`========================================\n`);
        
        return {
            totalWorkingDays,
            weekdays,
            extraIncentiveDays,
            holidays: holidays.length
        };
    } else {
        console.log(`✅ Store code "${storeCode}" maps to store_id: ${storeId}`);
    }
    
    // Create a map of incentive "yes" days ONLY for this specific store
    const storeIncentiveYesDays = new Map();
    
    dailyIncentives.forEach(incentive => {
        const incentiveStoreId = incentive.store_id;
        
        if (incentive.incentive === 'yes') {
            const recordStoreIdNum = Number(incentiveStoreId);
            const targetStoreIdNum = Number(storeId);
            
            if (recordStoreIdNum === targetStoreIdNum) {
                storeIncentiveYesDays.set(incentive.date, true);
            }
        }
    });
    
    console.log(`🎯 Store ${storeCode} (ID: ${storeId}) has incentive YES on:`, Array.from(storeIncentiveYesDays.keys()));
    console.log(`   Total incentive YES days: ${storeIncentiveYesDays.size}`);
    
    // Reset currentDate for counting
    currentDate.setTime(new Date(startDate).getTime());
    
    // Count all dates in range
    while (currentDate <= endDateObj) {
        const dateString = currentDate.toISOString().split('T')[0];
        const isWeekendDay = isWeekend(dateString);
        const isHoliday = holidays.includes(dateString);
        const hasIncentiveForStore = storeIncentiveYesDays.has(dateString);
        
        // Check if it's a weekday and not a holiday
        if (!isWeekendDay && !isHoliday) {
            weekdays++;
        }
        
        // Check if this store has incentive "yes" for this date
        if (hasIncentiveForStore) {
            extraIncentiveDays++;
        }
        
        currentDate.setDate(currentDate.getDate() + 1);
    }
    
    const totalWorkingDays = weekdays + extraIncentiveDays;
    
    console.log(`\n📊 ====== FINAL SUMMARY for Store ${storeCode} (ID: ${storeId}) ======`);
    console.log(`   Regular Weekdays: ${weekdays}`);
    console.log(`   Extra Incentive Days: ${extraIncentiveDays}`);
    console.log(`   Total Working Days: ${totalWorkingDays}`);
    console.log(`   Holidays: ${holidays.length}`);
    console.log(`========================================\n`);
    
    return {
        totalWorkingDays,
        weekdays,
        extraIncentiveDays,
        holidays: holidays.length
    };
}

/**
 * Calculate incentive with proper absent day limits
 */
function calculateIncentive(lateDays, absentDays, baseIncentive = 4500) {
    console.log(`🎯 DEBUG INCENTIVE CALCULATION: Late Days: ${lateDays}, Absent Days: ${absentDays}, Base: ${baseIncentive}`);
    
    // BUSINESS RULE: If absent days > 2, NO INCENTIVE
    if (absentDays > 2) {
        console.log(`❌ EXCESSIVE ABSENCES: ${absentDays} > 2, no incentive`);
        return {
            lateDays,
            absentDays,
            baseIncentive,
            incentivePercentage: 0,
            incentiveAmount: 0,
            eligible: false,
            reason: 'EXCESSIVE_ABSENCES',
            details: `Employee has ${absentDays} absent days. Matrix only covers up to 2 absent days. No incentive eligible.`
        };
    }

    // BUSINESS RULE: If late days >= 7, NO INCENTIVE
    if (lateDays >= 7) {
        console.log(`❌ EXCESSIVE LATE DAYS: ${lateDays} >= 7, no incentive`);
        return {
            lateDays,
            absentDays,
            baseIncentive,
            incentivePercentage: 0,
            incentiveAmount: 0,
            eligible: false,
            reason: 'EXCESSIVE_LATE_DAYS',
            details: `Employee has ${lateDays} late days. Matrix shows 7+ late days = 0% incentive.`
        };
    }

    // Find the appropriate row (late days) based on matrix
    let lateKey;
    if (lateDays >= 6) {
        lateKey = 6;
    } else if (lateDays >= 5) {
        lateKey = 5;
    } else if (lateDays >= 3) {
        lateKey = 3;
    } else {
        lateKey = 0;
    }

    // Find the appropriate column (absent days)
    let absentKey;
    if (absentDays >= 2) absentKey = 2;
    else if (absentDays >= 1.5) absentKey = 1.5;
    else if (absentDays >= 1) absentKey = 1;
    else if (absentDays >= 0.5) absentKey = 0.5;
    else absentKey = 0;

    console.log(`🔍 Matrix Lookup: LateKey=${lateKey}, AbsentKey=${absentKey}`);

    // Get the incentive details from the matrix
    const incentiveDetails = INCENTIVE_MATRIX[lateKey][absentKey];
    
    // Calculate amount based on ADMIN-SET base incentive
    const incentiveAmount = (baseIncentive * incentiveDetails.percentage / 100);

    console.log(`💰 Incentive Result: ${incentiveDetails.percentage}% of ${baseIncentive} = ${incentiveAmount}`);

    return {
        lateDays,
        absentDays,
        baseIncentive,
        incentivePercentage: incentiveDetails.percentage,
        incentiveAmount: parseFloat(incentiveAmount.toFixed(2)),
        eligible: incentiveDetails.percentage > 0,
        reason: incentiveDetails.percentage > 0 ? 'ELIGIBLE' : 'NOT_ELIGIBLE_PER_MATRIX',
        details: `Late: ${lateDays} days, Absent: ${absentDays} days = ${incentiveDetails.percentage}% of ${baseIncentive} = ${incentiveAmount.toFixed(2)}`
    };
}

/**
 * Get advance salary from employee_advances table
 */
async function getAdvanceSalaryForDateRange(employeeId, startDate, endDate) {
    const pool = require('../config/db');
    
    try {
        const sql = `
            SELECT COALESCE(SUM(amount), 0) as total_advance
            FROM employee_advances 
            WHERE employee_id = ? 
            AND advance_date BETWEEN ? AND ?
        `;
        
        console.log('Fetching advance salary for employee:', employeeId);
        
        const [rows] = await pool.execute(sql, [employeeId, startDate, endDate]);
        
        const advanceAmount = parseFloat(rows[0]?.total_advance || 0);
        console.log(`Advance salary for employee ${employeeId}: ${advanceAmount}`);
        return advanceAmount;
    } catch (error) {
        console.error(`Error fetching advance salary for employee ${employeeId}:`, error);
        return 0;
    }
}

/**
 * Get daily incentives for date range
 */
async function getDailyIncentivesForDateRange(startDate, endDate) {
    try {
        const response = await axios.get(`http://localhost:5000/api/daily-incentive/range/${startDate}/${endDate}`);
        
        if (response.data.success) {
            console.log(`📅 API: Found ${response.data.data.length} daily incentive records for range ${startDate} to ${endDate}`);
            
            const formattedData = response.data.data.map(row => ({
                ...row,
                date: new Date(row.date).toISOString().split('T')[0]
            }));
            
            return formattedData;
        } else {
            console.log('❌ API returned error:', response.data.error);
            return [];
        }
    } catch (error) {
        console.error('Error fetching daily incentives for date range:', error.message);
        return [];
    }
}

// Helper function to get the last day of a month
function getLastDayOfMonth(monthString) {
    const [year, month] = monthString.split('-').map(Number);
    const lastDay = new Date(year, month, 0).getDate();
    return `${monthString}-${lastDay.toString().padStart(2, '0')}`;
}

/**
 * Get multiple employee incentives
 */
async function getMultipleEmployeeIncentives(employeeIds, month, baseIncentive = 5000) {
    const results = [];
    
    for (const employeeId of employeeIds) {
        try {
            const incentiveData = await getEmployeeIncentive(employeeId, month, baseIncentive);
            results.push(incentiveData);
        } catch (error) {
            console.error(`Error getting incentive for employee ${employeeId}:`, error);
            results.push({
                employeeId,
                error: error.message
            });
        }
    }
    
    return results;
}

/**
 * Get all employee IDs
 */
async function getAllEmployeeIds() {
    const pool = require('../config/db');
    
    try {
        const [rows] = await pool.execute(
            `SELECT e.employee_id 
             FROM employees e 
             WHERE e.status = "Active" AND e.employee_id IS NOT NULL
             ORDER BY e.employee_id`
        );
        
        return rows.map(row => row.employee_id);
    } catch (error) {
        console.error('Error getting all employee IDs:', error);
        throw error;
    }
}

/**
 * Get all employees incentives for a month
 */
async function getAllEmployeesIncentivesForMonth(month, baseIncentive = 5000) {
    try {
        const allEmployeeIds = await getAllEmployeeIds();
        return await getMultipleEmployeeIncentives(allEmployeeIds, month, baseIncentive);
    } catch (error) {
        console.error('Error getting incentives for all employees:', error);
        throw error;
    }
}

/**
 * Get employee incentive
 */
async function getEmployeeIncentive(employeeId, month, baseIncentive = 4500) {
    try {
        console.log(`\n🎯 ====== STARTING INCENTIVE CALCULATION FOR EMPLOYEE ${employeeId} ======`);
        
        // Get salary data for employee info and store code ONLY
        const salaryData = await calculateMonthlySalary(employeeId, month);
        console.log(`💰 Salary data loaded for ${salaryData.employeeName}:`);
        console.log(`   Store Code: ${salaryData.storeCode}`);
        
        // Calculate date range for the month
        const startDate = `${month}-01`;
        const endDate = getLastDayOfMonth(month);
        
        // Get daily incentives from API
        const dailyIncentives = await getDailyIncentivesForMonth(month);
        
        // Calculate total working days
        const workingDaysData = await calculateTotalWorkingDays(
            startDate, 
            endDate, 
            dailyIncentives, 
            salaryData.storeCode
        );
        
        // Calculate actual attendance
        const attendanceData = await calculateActualAttendance(employeeId, startDate, endDate);
        
        console.log(`\n📊 ATTENDANCE DATA:`);
        console.log(`   Present Days: ${attendanceData.presentDays}`);
        console.log(`   Half Days: ${attendanceData.halfDays}`);
        console.log(`   Late Days: ${attendanceData.lateDays}`);
        console.log(`   Absent Days: ${attendanceData.totalAbsentDays}`);
        
        // USE ATTENDANCE DATA for incentive calculation
        const incentiveData = calculateIncentive(
            attendanceData.lateDays,
            attendanceData.totalAbsentDays,
            baseIncentive
        );
        
        // Get advance salary for the month
        const advanceSalary = await getAdvanceSalaryForDateRange(employeeId, startDate, endDate);
        
        const netSalary = salaryData.netSalary || 0;
        const finalSalary = netSalary - advanceSalary;
        
        // Get hire date
        const pool = require('../config/db');
        const [hireRows] = await pool.execute(
            `SELECT hire_date FROM employees WHERE employee_id = ?`,
            [employeeId]
        );
        const hireDate = hireRows.length > 0 ? hireRows[0].hire_date : null;
        
        const result = {
            employeeId: salaryData.employeeId,
            employeeName: salaryData.employeeName,
            nicNumber: salaryData.nicNumber,
            personalId: salaryData.personalId,
            storeCode: salaryData.storeCode,
            storeName: salaryData.storeName,
            category: salaryData.category,
            gender: salaryData.gender,
            month: salaryData.month,
            presentDays: attendanceData.presentDays,
            halfDays: attendanceData.halfDays,
            lateDays: attendanceData.lateDays,
            absentDays: attendanceData.totalAbsentDays,
            totalWorkingDays: workingDaysData.totalWorkingDays,
            totalWeekdays: workingDaysData.weekdays,
            extraIncentiveDays: workingDaysData.extraIncentiveDays,
            holidays: workingDaysData.holidays,
            baseIncentive,
            incentivePercentage: incentiveData.incentivePercentage,
            incentiveAmount: incentiveData.incentiveAmount,
            eligible: incentiveData.eligible,
            reason: incentiveData.reason,
            details: incentiveData.details,
            salaryData: {
                totalBaseWage: salaryData.totalBaseWage || 0,
                totalOvertimePay: salaryData.totalOvertimePay || 0,
                totalLateDeduction: salaryData.totalLateDeduction || 0,
                netSalary: netSalary,
                advanceSalary: advanceSalary,
                finalSalary: finalSalary
            },
            hireDate: hireDate
        };
        
        console.log(`\n🎯 FINAL RESULT for ${salaryData.employeeName}:`);
        console.log(`   Present Days: ${result.presentDays}`);
        console.log(`   Half Days: ${result.halfDays}`);
        console.log(`   Absent Days: ${result.absentDays}`);
        console.log(`   Late Days: ${result.lateDays}`);
        console.log(`   Eligible: ${result.eligible}`);
        console.log(`   Incentive Amount: ${result.incentiveAmount}`);
        console.log(`   Reason: ${result.reason}`);
        
        return result;
    } catch (error) {
        console.error('Error calculating employee incentive:', error);
        throw error;
    }
}

/**
 * Get employee incentive for date range
 */
async function getEmployeeIncentiveForDateRange(employeeId, startDate, endDate, baseIncentive = 4500) {
    try {
        console.log(`\n🎯 ====== STARTING INCENTIVE CALCULATION FOR EMPLOYEE ${employeeId} ======`);
        
        const salaryData = await calculateDateRangeSalary(employeeId, startDate, endDate);
        console.log(`💰 Salary data loaded:`, {
            employeeName: salaryData.employeeName,
            storeCode: salaryData.storeCode
        });
        
        // Get daily incentives for date range
        const dailyIncentives = await getDailyIncentivesForDateRange(startDate, endDate);
        
        // Calculate total working days
        const workingDaysData = await calculateTotalWorkingDays(
            startDate, 
            endDate, 
            dailyIncentives, 
            salaryData.storeCode
        );
        
        // Calculate actual attendance for date range
        const attendanceData = await calculateActualAttendance(employeeId, startDate, endDate);
        
        // Use attendance data for incentive calculation
        const incentiveData = calculateIncentive(
            attendanceData.lateDays,
            attendanceData.totalAbsentDays,
            baseIncentive
        );
        
        // Get advance salary
        const advanceSalary = await getAdvanceSalaryForDateRange(employeeId, startDate, endDate);
        
        const netSalary = salaryData.netSalary || 0;
        const finalSalary = netSalary - advanceSalary;
        
        return {
            employeeId: salaryData.employeeId,
            employeeName: salaryData.employeeName,
            nicNumber: salaryData.nicNumber,
            personalId: salaryData.personalId,
            storeCode: salaryData.storeCode,
            storeName: salaryData.storeName,
            category: salaryData.category,
            gender: salaryData.gender,
            startDate,
            endDate,
            presentDays: attendanceData.presentDays,
            halfDays: attendanceData.halfDays,
            lateDays: attendanceData.lateDays,
            absentDays: attendanceData.totalAbsentDays,
            totalWorkingDays: workingDaysData.totalWorkingDays,
            totalDaysInRange: Math.ceil((new Date(endDate) - new Date(startDate)) / (1000 * 60 * 60 * 24)) + 1,
            totalWeekdays: workingDaysData.weekdays,
            extraIncentiveDays: workingDaysData.extraIncentiveDays,
            holidays: workingDaysData.holidays,
            baseIncentive,
            incentivePercentage: incentiveData.incentivePercentage,
            incentiveAmount: incentiveData.incentiveAmount,
            eligible: incentiveData.eligible,
            reason: incentiveData.reason,
            details: incentiveData.details,
            salaryData: {
                totalBaseWage: salaryData.totalBaseWage || 0,
                totalOvertimePay: salaryData.totalOvertimePay || 0,
                totalLateDeduction: salaryData.totalLateDeduction || 0,
                totalSalary: salaryData.totalSalary || 0,
                netSalary: netSalary,
                advanceSalary: advanceSalary,
                finalSalary: finalSalary
            }
        };
    } catch (error) {
        console.error('Error calculating employee incentive for date range:', error);
        throw error;
    }
}

// Export all functions
module.exports = {
    calculateIncentive,
    getEmployeeIncentive,
    getMultipleEmployeeIncentives,
    getEmployeeIncentiveForDateRange,
    getAllEmployeesIncentivesForMonth,
    getAllEmployeeIds,
    getAdvanceSalaryForDateRange,
    calculateTotalWorkingDays,
    calculateActualAttendance,
    getDailyIncentivesForMonth,
    getDailyIncentivesForDateRange,
    getStoreMapping,
    getStoreIdFromCode,
    getStoreCodeFromId,
    getStoreNameFromId,
    INCENTIVE_MATRIX
};