// salaryCalculationService.js - Add this function

const { calculateIncentive, filterWeekdays } = require('../utils/incentiveUtils');

/**
 * Calculate employee incentive for a period
 * @param {number} employeeId - Employee ID
 * @param {string} startDate - Start date
 * @param {string} endDate - End date
 * @param {Array} holidays - Array of holiday dates
 * @returns {Object} - Incentive calculation result
 */
async function calculateEmployeeIncentive(employeeId, startDate, endDate, holidays = []) {
    try {
        // Get attendance data for the period
        const salaryData = await calculateDateRangeSalary(employeeId, startDate, endDate);
        
        // Get all dates in the period
        const start = new Date(startDate);
        const end = new Date(endDate);
        const allDates = [];
        
        for (let date = new Date(start); date <= end; date.setDate(date.getDate() + 1)) {
            allDates.push(new Date(date));
        }
        
        // Filter to get only working weekdays
        const workingDays = filterWeekdays(allDates, holidays);
        const totalWorkingDays = workingDays.length;
        
        // Calculate late and absent days from salary breakdown
        let lateDays = 0;
        let absentDays = 0;
        
        salaryData.dailyBreakdown.forEach(day => {
            if (day.status === 'No records' || day.status === 'Incomplete records') {
                absentDays += 1;
            } else if (day.isLate) {
                lateDays += 1;
            }
        });
        
        // Calculate incentive
        const incentiveResult = calculateIncentive(lateDays, absentDays);
        
        return {
            employeeId: salaryData.employeeId,
            employeeName: salaryData.employeeName,
            nicNumber: salaryData.nicNumber,
            period: `${startDate} to ${endDate}`,
            totalWorkingDays,
            lateDays,
            absentDays,
            incentive: incentiveResult,
            salarySummary: {
                totalBaseWage: salaryData.totalBaseWage,
                totalOvertimePay: salaryData.totalOvertimePay,
                totalLateDeduction: salaryData.totalLateDeduction,
                netSalary: salaryData.netSalary
            }
        };
    } catch (error) {
        console.error('Error calculating incentive:', error);
        throw error;
    }
}