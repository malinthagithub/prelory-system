const axios = require('axios');

/**
 * Get daily incentive data for a specific store and month from API
 * @param {string} store_id - Store ID
 * @param {string} month - Month in format YYYY-MM
 * @returns {Array} - Array of daily incentive records
 */
async function getDailyIncentivesForStoreMonth(store_id, month) {
    try {
        const [year, monthNum] = month.split('-');
        const response = await axios.get(`http://localhost:5000/api/daily-incentive/store/${store_id}/month/${year}/${monthNum}`);
        
        if (response.data.success) {
            console.log(`📅 API: Found ${response.data.data.length} daily incentive records for store ${store_id} in ${month}`);
            
            // Format dates to handle timezone issues
            const formattedData = response.data.data.map(row => {
                const date = new Date(row.date);
                const year = date.getFullYear();
                const month = String(date.getMonth() + 1).padStart(2, '0');
                const day = String(date.getDate()).padStart(2, '0');
                const formattedDate = `${year}-${month}-${day}`;
                
                console.log(`   📊 Store: ${row.store_id}, Date: ${formattedDate}, Incentive: ${row.incentive}`);
                
                return {
                    ...row,
                    date: formattedDate
                };
            });
            
            return formattedData;
        } else {
            console.log(`❌ API returned error for store ${store_id}:`, response.data.error);
            return [];
        }
    } catch (error) {
        console.error(`Error fetching daily incentives for store ${store_id}:`, error.message);
        return [];
    }
}

/**
 * Get daily incentive data for multiple stores in a month
 * @param {Array} store_ids - Array of store IDs
 * @param {string} month - Month in format YYYY-MM
 * @returns {Object} - Object with store_id as keys and incentive arrays as values
 */
async function getDailyIncentivesForMultipleStores(store_ids, month) {
    try {
        const allIncentives = {};
        
        // Fetch incentives for each store
        for (const store_id of store_ids) {
            const storeIncentives = await getDailyIncentivesForStoreMonth(store_id, month);
            allIncentives[store_id] = storeIncentives;
        }
        
        console.log(`📅 API: Fetched incentives for ${store_ids.length} stores in ${month}`);
        return allIncentives;
    } catch (error) {
        console.error('Error fetching incentives for multiple stores:', error.message);
        return {};
    }
}

/**
 * Get daily incentive data for a store in date range
 * @param {string} store_id - Store ID
 * @param {string} startDate - Start date (YYYY-MM-DD)
 * @param {string} endDate - End date (YYYY-MM-DD)
 * @returns {Array} - Array of daily incentive records
 */
async function getDailyIncentivesForStoreDateRange(store_id, startDate, endDate) {
    try {
        // For date range, fetch month data and filter
        const startMonth = startDate.substring(0, 7);
        const endMonth = endDate.substring(0, 7);
        
        let allIncentives = [];
        
        if (startMonth === endMonth) {
            // Same month - fetch once
            allIncentives = await getDailyIncentivesForStoreMonth(store_id, startMonth);
        } else {
            // Multiple months - fetch each month
            const months = getMonthsInRange(startDate, endDate);
            for (const month of months) {
                const monthIncentives = await getDailyIncentivesForStoreMonth(store_id, month);
                allIncentives = [...allIncentives, ...monthIncentives];
            }
        }
        
        // Filter by date range
        const filteredIncentives = allIncentives.filter(incentive => {
            const incentiveDate = incentive.date;
            return incentiveDate >= startDate && incentiveDate <= endDate;
        });
        
        console.log(`📅 API: Found ${filteredIncentives.length} daily incentive records for store ${store_id} from ${startDate} to ${endDate}`);
        return filteredIncentives;
    } catch (error) {
        console.error('Error fetching daily incentives for date range:', error);
        return [];
    }
}

/**
 * Helper function to get all months in a date range
 */
function getMonthsInRange(startDate, endDate) {
    const months = [];
    const start = new Date(startDate);
    const end = new Date(endDate);
    
    const current = new Date(start);
    current.setDate(1);
    
    while (current <= end) {
        const year = current.getFullYear();
        const month = String(current.getMonth() + 1).padStart(2, '0');
        months.push(`${year}-${month}`);
        current.setMonth(current.getMonth() + 1);
    }
    
    return months;
}

module.exports = {
    getDailyIncentivesForStoreMonth,
    getDailyIncentivesForMultipleStores,
    getDailyIncentivesForStoreDateRange
};