const pool = require('../config/db');

const getStoreEmployeesByDate = async (req, res) => {
    const { storeId, workDate } = req.params;

    try {
        const query = `
            WITH daily_attendance AS (
                SELECT 
                    ea.employee_id,
                    ea.punch_type,
                    ea.punch_time,
                    DATE(ea.punch_time) as punch_date
                FROM employee_attendance ea
                WHERE DATE(ea.punch_time) = ?
            ),
            attendance_summary AS (
                SELECT 
                    employee_id,
                    MIN(CASE WHEN punch_type = 'IN' THEN punch_time END) as first_in_time,
                    MAX(CASE WHEN punch_type = 'OUT' THEN punch_time END) as last_out_time
                FROM daily_attendance
                GROUP BY employee_id
            )
            SELECT 
                DISTINCT e.employee_id,
                e.first_name,
                e.last_name,
                COALESCE(ep.nic_number, 'N/A') as nic_number,
                COALESCE(ep.name_with_initials, CONCAT(e.first_name, ' ', e.last_name)) as employee_name,
                s.store_id,
                s.store_name,
                s.store_code,
                att.first_in_time,
                att.last_out_time,
                esa.assignment_date as special_assignment_date,
                esa.reason as assignment_reason,
                CASE 
                    WHEN esa.assignment_id IS NOT NULL THEN 'Special Assignment'
                    ELSE 'Default Store'
                END as assignment_type
            FROM employees e
            INNER JOIN attendance_summary att ON e.employee_id = att.employee_id
            LEFT JOIN employee_personal ep ON e.personal_id = ep.personal_id
            LEFT JOIN stores s ON e.store_id = s.store_id
            LEFT JOIN employee_store_assignments esa ON (
                e.employee_id = esa.employee_id 
                AND esa.store_id = ? 
                AND esa.assignment_date = ?
            )
            WHERE 
                att.first_in_time IS NOT NULL  -- Only include employees who punched IN
                AND (
                    -- Either they have a special assignment to this store on this date
                    (esa.assignment_id IS NOT NULL AND esa.store_id = ?)
                    OR 
                    -- Or their default store is this store
                    (e.store_id = ? AND esa.assignment_id IS NULL)
                )
            ORDER BY att.first_in_time ASC, e.first_name, e.last_name
        `;

        const [results] = await pool.execute(query, [
            workDate,          // for daily_attendance date filter
            parseInt(storeId), // for esa.store_id in JOIN
            workDate,          // for esa.assignment_date in JOIN
            parseInt(storeId), // for esa.store_id in WHERE
            parseInt(storeId)  // for e.store_id
        ]);

        // Format the results
        const formattedResults = results.map(employee => ({
            employee_id: employee.employee_id,
            employee_name: employee.employee_name,
            nic_number: employee.nic_number,
            store_id: employee.store_id,
            store_name: employee.store_name,
            store_code: employee.store_code,
            first_in_time: employee.first_in_time,
            last_out_time: employee.last_out_time,
            assignment_type: employee.assignment_type,
            assignment_reason: employee.assignment_reason,
            special_assignment_date: employee.special_assignment_date
        }));

        // Debug log to check what's being returned
        console.log('API Response - Total employees:', formattedResults.length);
        console.log('Sample employee with OUT time:', 
            formattedResults.find(emp => emp.last_out_time !== null) || 'No employees with OUT time found'
        );

        res.json({
            success: true,
            data: formattedResults,
            count: formattedResults.length,
            store_id: parseInt(storeId),
            work_date: workDate,
            summary: {
                total_employees: formattedResults.length,
                employees_with_out_time: formattedResults.filter(emp => emp.last_out_time !== null).length,
                employees_without_out_time: formattedResults.filter(emp => emp.last_out_time === null).length
            }
        });

    } catch (error) {
        console.error('Error fetching store employees for date:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error.message,
            sql: error.sql || 'No SQL available'
        });
    }
};

module.exports = {
    getStoreEmployeesByDate
};