// attendanceUtils.js - Corrected version with effective start time

/**
 * Check if arrival is late based on grace period
 * @param {Date} punchTime - The punch time
 * @returns {boolean} - True if late, false otherwise
 */
function checkLateArrival(punchTime) {
  const gracePeriodEnd = new Date(punchTime);
  gracePeriodEnd.setHours(8, 15, 0, 0); // 8:15 AM
  return punchTime > gracePeriodEnd;
}

/**
 * Check if arrival is early (before 8:00 AM)
 * @param {Date} punchTime - The punch time
 * @returns {boolean} - True if early, false otherwise
 */
function checkEarlyArrival(punchTime) {
  const workStartTime = new Date(punchTime);
  workStartTime.setHours(8, 0, 0, 0); // 8:00 AM
  return punchTime < workStartTime;
}

/**
 * Get the effective start time for salary calculation
 * If employee comes before 8:15 AM, use 8:00 AM as start time
 * @param {Date} punchTime - The actual punch time
 * @returns {Date} - Effective start time for calculation
 */
function getEffectiveStartTime(punchTime) {
  const gracePeriodEnd = new Date(punchTime);
  gracePeriodEnd.setHours(8, 15, 0, 0); // 8:15 AM

  // If employee comes before 8:15 AM, use 8:00 AM as start time
  if (punchTime <= gracePeriodEnd) {
    const effectiveStartTime = new Date(punchTime);
    effectiveStartTime.setHours(8, 0, 0, 0); // 08:00 AM
    return effectiveStartTime;
  }

  // Otherwise, use actual punch time
  return punchTime;
}

/**
 * Calculate how many minutes late the arrival was
 * @param {Date} punchTime - The punch time
 * @returns {number} - Minutes late
 */
function calculateLateMinutes(punchTime) {
  const gracePeriodEnd = new Date(punchTime);
  gracePeriodEnd.setHours(8, 15, 0, 0); // 8:15 AM
  if (punchTime > gracePeriodEnd) {
    const diffMs = punchTime - gracePeriodEnd;
    return Math.round(diffMs / (1000 * 60)); // Convert to minutes
  }
  return 0;
}

/**
 * Calculate how many minutes early the arrival was
 * @param {Date} punchTime - The punch time
 * @returns {number} - Minutes early
 */
function calculateEarlyMinutes(punchTime) {
  const workStartTime = new Date(punchTime);
  workStartTime.setHours(8, 0, 0, 0); // 8:00 AM
  if (punchTime < workStartTime) {
    const diffMs = workStartTime - punchTime;
    return Math.round(diffMs / (1000 * 60)); // Convert to minutes
  }
  return 0;
}

/**
 * Check if departure is early
 * @param {Date} punchTime - The punch time
 * @returns {boolean} - True if early departure, false otherwise
 */
function checkEarlyDeparture(punchTime) {
  const earlyDepartureStart = new Date(punchTime);
  earlyDepartureStart.setHours(15, 0, 0, 0); // 3:00 PM
  return punchTime < earlyDepartureStart;
}

/**
 * Calculate working hours between two timestamps
 * Uses effective start time if employee arrives before 8:15 AM
 * @param {Date} arrivalTime - Actual punch-in
 * @param {Date} departureTime - Actual punch-out
 * @param {Date|null} lunchStart - Optional lunch start
 * @param {Date|null} lunchEnd - Optional lunch end
 * @returns {number} - Working hours in decimal
 */
function calculateWorkingHours(arrivalTime, departureTime, lunchStart = null, lunchEnd = null) {
  const effectiveStart = getEffectiveStartTime(arrivalTime);

  if (lunchStart && lunchEnd) {
    const beforeLunch = (lunchStart - effectiveStart) / (1000 * 60 * 60);
    const afterLunch = (departureTime - lunchEnd) / (1000 * 60 * 60);
    return beforeLunch + afterLunch;
  } else {
    return (departureTime - effectiveStart) / (1000 * 60 * 60);
  }
}

/**
 * Calculate daily late deduction based only on working less than expected hours
 * @param {number} workingHours - Actual hours worked
 * @param {number} lateMinutes - Minutes late (not used in calculation, kept for compatibility)
 * @param {number} dailyWage - Employee's daily wage
 * @returns {number} - Late deduction amount
 */
function calculateDailyLateDeduction(workingHours, lateMinutes, dailyWage) {
  const expectedHours = 9; // Expected working hours per day
  const hourlyRate = dailyWage / expectedHours;
  let deduction = 0;

  // Deduction ONLY for working less than expected hours
  if (workingHours < expectedHours) {
    const missingHours = expectedHours - workingHours;
    deduction = missingHours * hourlyRate;
  }

  return Math.min(deduction, dailyWage);
}

/**
 * Get arrival status for display
 * @param {Date} punchTime - The punch time
 * @returns {string} - Arrival status
 */
function getArrivalStatus(punchTime) {
  if (checkEarlyArrival(punchTime)) return "Early (Before 8:00 AM)";
  if (checkLateArrival(punchTime)) return "Late (After 8:15 AM)";
  return "On Time (8:00-8:15 AM)";
}

/**
 * Calculate overtime hours
 * @param {number} workingHours - Total hours worked
 * @returns {number} - Overtime hours
 */
function calculateOvertimeHours(workingHours) {
  const regularHours = 9;
  return Math.max(0, workingHours - regularHours);
}

/**
 * Calculate overtime pay
 * @param {number} overtimeHours - Overtime hours worked
 * @param {number} otRate - Overtime rate per hour
 * @returns {number} - Overtime pay
 */
function calculateOvertimePay(overtimeHours, otRate) {
  return overtimeHours * otRate;
}

module.exports = {
  checkLateArrival,
  checkEarlyArrival,
  getEffectiveStartTime,
  calculateLateMinutes,
  calculateEarlyMinutes,
  checkEarlyDeparture,
  calculateWorkingHours,
  calculateDailyLateDeduction,
  getArrivalStatus,
  calculateOvertimeHours,
  calculateOvertimePay
};
