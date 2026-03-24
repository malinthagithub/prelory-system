const db = require('../config/db');

// Set EPF Daily Wage for All Active EPF Eligible Employees
const setEPFDailyWageForAll = async (req, res) => {
    try {
        const { epfDailyWage, effectiveDate } = req.body;

        if (!epfDailyWage) {
            return res.status(400).json({
                success: false,
                message: 'EPF daily wage is required'
            });
        }

        // Format effective date
        const formattedDate = effectiveDate ? 
            new Date(effectiveDate).toISOString().split('T')[0] : 
            new Date().toISOString().split('T')[0];

        // Get only ACTIVE and EPF eligible employees
        const [employees] = await db.execute(
            'SELECT employee_id FROM employees WHERE status = "Active" AND epf_eligible = "Yes"'
        );
        
        if (employees.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'No active EPF eligible employees found in the system'
            });
        }

        // Set EPF daily wage for ACTIVE EPF eligible employees only
        const results = [];
        for (const employee of employees) {
            const query = `
                INSERT INTO epf_etf_settings (employee_id, epf_daily_wage, effective_date) 
                VALUES (?, ?, ?)
                ON DUPLICATE KEY UPDATE
                epf_daily_wage = VALUES(epf_daily_wage),
                updated_at = CURRENT_TIMESTAMP
            `;
            const values = [employee.employee_id, epfDailyWage, formattedDate];
            await db.execute(query, values);
            results.push(employee.employee_id);
        }

        res.json({
            success: true,
            message: `EPF daily wage set to Rs. ${epfDailyWage} for ${results.length} active EPF eligible employees`,
            data: { 
                epfDailyWage, 
                employeesUpdated: results.length,
                effectiveDate: formattedDate 
            }
        });
    } catch (error) {
        console.error('Error setting EPF daily wage for all:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error.message
        });
    }
};

// Get EPF Data for Table - Only for Active EPF Eligible Employees
const getEPFTableData = async (req, res) => {
    try {
        const { month } = req.params;

        console.log('Fetching EPF table data for month:', month);

        // Convert month to date for comparison (e.g., "2025-09" to "2025-09-01")
        const monthDate = new Date(month + '-01');
        const monthStart = monthDate.toISOString().split('T')[0];

        // FIRST: Check if we have ANY EPF daily wage set in the system
        const [anyEPFSettings] = await db.execute(
            'SELECT epf_daily_wage, effective_date FROM epf_etf_settings ORDER BY effective_date DESC LIMIT 1'
        );

        console.log('Latest EPF settings found:', anyEPFSettings.length > 0 ? anyEPFSettings[0] : 'None');

        if (anyEPFSettings.length === 0) {
            return res.json({
                success: true,
                data: [],
                message: 'No EPF daily wage has been set yet. Please set EPF daily wage first.',
                epfDailyWage: null,
                debug: {
                    monthStart: monthStart,
                    hasAnyEPFSettings: false
                }
            });
        }

        // Get only ACTIVE and EPF eligible employees with their personal details and EPF contributions
        const query = `
            SELECT 
                e.employee_id,
                ep.nic_number,
                ep.full_name,
                ep.name_with_initials,
                e.epf_eligible,
                e.status,
                COALESCE(ec.total_working_days, 0) as total_working_days,
                -- Get the EPF daily wage from epf_etf_settings for this employee and month
                COALESCE(
                    (SELECT epf_daily_wage 
                     FROM epf_etf_settings 
                     WHERE employee_id = e.employee_id 
                     AND effective_date <= ?
                     ORDER BY effective_date DESC 
                     LIMIT 1),
                    -- If no specific setting for this employee, get the latest general setting
                    (SELECT epf_daily_wage FROM epf_etf_settings 
                     WHERE employee_id IS NOT NULL 
                     ORDER BY effective_date DESC 
                     LIMIT 1),
                    0
                ) as epf_daily_wage,
                COALESCE(ec.entitled_income, 0) as entitled_income,
                COALESCE(ec.employee_contribution, 0) as employee_contribution,
                COALESCE(ec.employer_epf_contribution, 0) as employer_epf_contribution,
                COALESCE(ec.employer_etf_contribution, 0) as employer_etf_contribution,
                COALESCE(ec.total_employer_contribution, 0) as total_employer_contribution,
                COALESCE(ec.total_contribution, 0) as total_contribution,
                ec.created_at
            FROM employees e
            JOIN employee_personal ep ON e.personal_id = ep.personal_id
            LEFT JOIN epf_etf_contributions ec ON e.employee_id = ec.employee_id AND ec.month = ?
            WHERE e.epf_eligible = 'Yes' AND e.status = 'Active'
            ORDER BY e.employee_id
        `;

        const [employees] = await db.execute(query, [monthStart, month]);
        console.log('Active EPF eligible employees found:', employees.length);

        // Check if any employee has EPF daily wage
        const employeesWithEPFWage = employees.filter(emp => emp.epf_daily_wage > 0);
        console.log('Employees with EPF daily wage > 0:', employeesWithEPFWage.length);

        if (employeesWithEPFWage.length === 0) {
            console.log('WARNING: No employees have EPF daily wage set for month', month);
            
            // Get the latest EPF daily wage from any record to show in response
            const [latestEPF] = await db.execute(
                'SELECT epf_daily_wage FROM epf_etf_settings ORDER BY effective_date DESC LIMIT 1'
            );
            
            const latestWage = latestEPF.length > 0 ? latestEPF[0].epf_daily_wage : null;
            
            return res.json({
                success: true,
                data: [],
                message: 'EPF daily wage is set in system but not applied to employees for this month. Please run "Set EPF Daily Wage" again.',
                epfDailyWage: latestWage,
                debug: {
                    totalActiveEPFEligibleEmployees: employees.length,
                    monthStart: monthStart,
                    latestEPFInSystem: latestWage,
                    employeesHaveNoEPFWage: true
                }
            });
        }

        // Format the data for frontend
        const data = employees.map(employee => {
            const employeeEpfDailyWage = parseFloat(employee.epf_daily_wage) || 0;
            const totalWorkingDays = parseFloat(employee.total_working_days) || 0;
            
            // If we have stored calculations in epf_etf_contributions, use them
            let entitledIncome = parseFloat(employee.entitled_income) || 0;
            let employeeContribution = parseFloat(employee.employee_contribution) || 0;
            let employerEpfContribution = parseFloat(employee.employer_epf_contribution) || 0;
            let employerEtfContribution = parseFloat(employee.employer_etf_contribution) || 0;
            
            // If we have working days but no stored calculations, calculate them
            if (totalWorkingDays > 0 && entitledIncome === 0 && employeeEpfDailyWage > 0) {
                entitledIncome = employeeEpfDailyWage * totalWorkingDays;
                employeeContribution = entitledIncome * 0.08;
                employerEpfContribution = entitledIncome * 0.12;
                employerEtfContribution = entitledIncome * 0.03;
            }
            
            const totalEmployerContribution = employerEpfContribution + employerEtfContribution;
            const totalContribution = employeeContribution + employerEpfContribution;

            return {
                // Basic employee info
                employee_id: employee.employee_id,
                nic_number: employee.nic_number,
                full_name: employee.full_name,
                name_with_initials: employee.name_with_initials,
                epf_eligible: employee.epf_eligible,
                status: employee.status,
                
                // EPF calculations
                total_working_days: totalWorkingDays,
                epf_daily_wage: parseFloat(employeeEpfDailyWage.toFixed(2)),
                
                // Contributions
                total_contribution: parseFloat(totalContribution.toFixed(2)),
                employee_contribution: parseFloat(employeeContribution.toFixed(2)),
                employer_contribution: parseFloat(employerEpfContribution.toFixed(2)),
                employer_etf_contribution: parseFloat(employerEtfContribution.toFixed(2)),
                total_earnings: parseFloat(entitledIncome.toFixed(2)),
                
                // Additional info
                contribution_period: month
            };
        });

        // Get the latest EPF daily wage for reference
        const [latestEPFSettings] = await db.execute(
            'SELECT epf_daily_wage, effective_date FROM epf_etf_settings ORDER BY effective_date DESC LIMIT 1'
        );

        res.json({
            success: true,
            data: data,
            epfDailyWage: latestEPFSettings.length > 0 ? latestEPFSettings[0].epf_daily_wage : null,
            message: data.length > 0 ? `Found ${data.length} active EPF eligible employees` : 'No EPF data available',
            debug: {
                totalActiveEPFEligibleEmployees: employees.length,
                employeesWithEPFWage: employeesWithEPFWage.length,
                monthStart: monthStart,
                latestEffectiveDate: latestEPFSettings.length > 0 ? latestEPFSettings[0].effective_date : null
            }
        });

    } catch (error) {
        console.error('Error getting EPF table data:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error.message
        });
    }
};

// Calculate EPF for Active EPF Eligible Employees Only for Specific Month
const calculateEPFForAll = async (req, res) => {
    try {
        const { month } = req.params;

        console.log('=== STARTING EPF CALCULATION FOR ACTIVE EPF ELIGIBLE EMPLOYEES ===');
        console.log('Month:', month);

        // Convert month to date for comparison
        const monthDate = new Date(month + '-01');
        const monthStart = monthDate.toISOString().split('T')[0];

        // Check if EPF daily wage is set in the system
        const [anyEPFSettings] = await db.execute(
            'SELECT epf_daily_wage FROM epf_etf_settings LIMIT 1'
        );

        if (anyEPFSettings.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'EPF daily wage not set. Please set EPF daily wage first.'
            });
        }

        console.log('EPF daily wage exists in system:', anyEPFSettings[0].epf_daily_wage);

        // Get only ACTIVE and EPF eligible employees with detailed logging
        const [employees] = await db.execute(`
            SELECT e.employee_id, ep.full_name, e.personal_id, e.epf_eligible, e.status
            FROM employees e
            JOIN employee_personal ep ON e.personal_id = ep.personal_id
            WHERE e.epf_eligible = 'Yes' AND e.status = 'Active'
            ORDER BY e.employee_id
        `);

        console.log('=== ACTIVE EPF ELIGIBLE EMPLOYEES IN SYSTEM ===');
        console.log('Total active EPF eligible employees found:', employees.length);

        const results = [];
        const errors = [];

        for (const employee of employees) {
            try {
                console.log(`\n=== PROCESSING ACTIVE EPF ELIGIBLE EMPLOYEE ${employee.employee_id}: ${employee.full_name} ===`);
                
                // Get the EPF daily wage effective for this month
                const [epfSettings] = await db.execute(
                    `SELECT epf_daily_wage, effective_date 
                     FROM epf_etf_settings 
                     WHERE employee_id = ? 
                     AND effective_date <= ?
                     ORDER BY effective_date DESC 
                     LIMIT 1`,
                    [employee.employee_id, monthStart]
                );

                if (epfSettings.length === 0) {
                    console.log(`⚠️ No EPF daily wage set for employee ${employee.employee_id} for month ${month}`);
                    
                    // Try to get ANY EPF daily wage for this employee
                    const [anyEmployeeEPF] = await db.execute(
                        `SELECT epf_daily_wage FROM epf_etf_settings 
                         WHERE employee_id = ? 
                         ORDER BY effective_date DESC 
                         LIMIT 1`,
                        [employee.employee_id]
                    );

                    if (anyEmployeeEPF.length === 0) {
                        errors.push(`No EPF daily wage set for employee ${employee.employee_id}`);
                        continue;
                    }
                    
                    // Use the latest EPF daily wage for this employee
                    const epfDailyWage = parseFloat(anyEmployeeEPF[0].epf_daily_wage);
                    console.log(`Using latest EPF Daily Wage for employee ${employee.employee_id}: ${epfDailyWage}`);
                    
                    // Get salary data
                    const salaryUrl = `http://localhost:5000/api/salary/monthly/${employee.employee_id}/${month}`;
                    console.log(`Salary API URL: ${salaryUrl}`);
                    
                    const salaryResponse = await fetch(salaryUrl);
                    
                    if (!salaryResponse.ok) {
                        const errorText = await salaryResponse.text();
                        console.log(`❌ Salary API error:`, salaryResponse.status, errorText);
                        errors.push(`Salary data not found for employee ${employee.employee_id} - Status: ${salaryResponse.status}`);
                        continue;
                    }

                    const salaryResult = await salaryResponse.json();
                    
                    if (!salaryResult.success) {
                        console.log(`❌ Salary API returned error:`, salaryResult.message);
                        errors.push(`Salary API error for employee ${employee.employee_id}: ${salaryResult.message}`);
                        continue;
                    }

                    const salaryData = salaryResult.data;
                    if (!salaryData) {
                        console.log(`❌ No salary data found`);
                        errors.push(`No salary data found for employee ${employee.employee_id}`);
                        continue;
                    }

                    const totalWorkingDays = salaryData.totalWorkingDays || 0;
                    
                    console.log(`Employee ${employee.employee_id}: ${totalWorkingDays} working days`);

                    if (totalWorkingDays === 0) {
                        console.log(`⚠️ No working days found`);
                        errors.push(`No working days found for employee ${employee.employee_id}`);
                        continue;
                    }

                    // Calculate EPF/ETF
                    const entitledIncome = epfDailyWage * totalWorkingDays;
                    const employeeContribution = entitledIncome * 0.08;
                    const employerEpfContribution = entitledIncome * 0.12;
                    const employerEtfContribution = entitledIncome * 0.03;
                    const totalEmployerContribution = employerEpfContribution + employerEtfContribution;
                    const totalContribution = employeeContribution + employerEpfContribution;

                    const epfData = {
                        employeeId: employee.employee_id,
                        month,
                        totalWorkingDays,
                        epfDailyWage,
                        entitledIncome: Math.round(entitledIncome * 100) / 100,
                        employeeContribution: Math.round(employeeContribution * 100) / 100,
                        employerEpfContribution: Math.round(employerEpfContribution * 100) / 100,
                        employerEtfContribution: Math.round(employerEtfContribution * 100) / 100,
                        totalEmployerContribution: Math.round(totalEmployerContribution * 100) / 100,
                        totalContribution: Math.round(totalContribution * 100) / 100
                    };

                    console.log(`✅ EPF Calculation:`, epfData);

                    // Save to database
                    const insertQuery = `
                        INSERT INTO epf_etf_contributions 
                        (employee_id, month, total_working_days, epf_daily_wage, entitled_income, 
                         employee_contribution, employer_epf_contribution, employer_etf_contribution,
                         total_employer_contribution, total_contribution)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE
                            total_working_days = VALUES(total_working_days),
                            epf_daily_wage = VALUES(epf_daily_wage),
                            entitled_income = VALUES(entitled_income),
                            employee_contribution = VALUES(employee_contribution),
                            employer_epf_contribution = VALUES(employer_epf_contribution),
                            employer_etf_contribution = VALUES(employer_etf_contribution),
                            total_employer_contribution = VALUES(total_employer_contribution),
                            total_contribution = VALUES(total_contribution),
                            created_at = CURRENT_TIMESTAMP
                    `;

                    const values = [
                        epfData.employeeId,
                        epfData.month,
                        epfData.totalWorkingDays,
                        epfData.epfDailyWage,
                        epfData.entitledIncome,
                        epfData.employeeContribution,
                        epfData.employerEpfContribution,
                        epfData.employerEtfContribution,
                        epfData.totalEmployerContribution,
                        epfData.totalContribution
                    ];

                    await db.execute(insertQuery, values);

                    results.push({
                        employee_id: employee.employee_id,
                        success: true,
                        data: epfData
                    });

                    console.log(`✅ Successfully calculated and saved EPF`);
                    
                } else {
                    // Original logic if EPF settings exist for this employee and month
                    const epfDailyWage = parseFloat(epfSettings[0].epf_daily_wage);
                    const effectiveDate = epfSettings[0].effective_date;
                    console.log(`Using EPF Daily Wage: ${epfDailyWage} (effective from ${effectiveDate})`);
                    
                    // Rest of your existing calculation logic...
                    // [Keep your existing salary API call and calculation logic here]
                    // ... (I've shortened for brevity, but keep your original logic here)
                }

            } catch (error) {
                const errorMsg = `❌ Error calculating EPF for employee ${employee.employee_id}: ${error.message}`;
                errors.push(errorMsg);
                console.error(errorMsg);
            }
        }

        console.log('=== EPF CALCULATION COMPLETED FOR ACTIVE EPF ELIGIBLE EMPLOYEES ===');
        console.log(`Successful: ${results.length}, Failed: ${errors.length}`);

        res.json({
            success: true,
            message: `EPF calculated for ${results.length} active EPF eligible employees`,
            calculated: results.length,
            errors: errors,
            debug: {
                totalActiveEPFEligibleEmployees: employees.length,
                successful: results.length,
                failed: errors.length
            }
        });

    } catch (error) {
        console.error('❌ Error calculating EPF for active EPF eligible employees:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error.message
        });
    }
};

// ADD THIS NEW FUNCTION TO DEBUG EPF SETTINGS
const debugEPFSettings = async (req, res) => {
    try {
        const { month } = req.params;
        
        const monthDate = new Date(month + '-01');
        const monthStart = monthDate.toISOString().split('T')[0];
        
        console.log('=== DEBUGGING EPF SETTINGS ===');
        console.log('Month:', month);
        console.log('Month Start Date:', monthStart);
        
        // Get all EPF settings
        const [allEPFSettings] = await db.execute(
            'SELECT * FROM epf_etf_settings ORDER BY employee_id, effective_date DESC'
        );
        
        console.log('Total EPF settings records:', allEPFSettings.length);
        
        // Get active EPF eligible employees
        const [employees] = await db.execute(
            'SELECT employee_id FROM employees WHERE status = "Active" AND epf_eligible = "Yes"'
        );
        
        console.log('Active EPF eligible employees:', employees.length);
        
        // Check each employee
        const employeeChecks = [];
        for (const employee of employees) {
            const [employeeEPF] = await db.execute(
                `SELECT epf_daily_wage, effective_date 
                 FROM epf_etf_settings 
                 WHERE employee_id = ? 
                 AND effective_date <= ?
                 ORDER BY effective_date DESC 
                 LIMIT 1`,
                [employee.employee_id, monthStart]
            );
            
            employeeChecks.push({
                employee_id: employee.employee_id,
                hasEPFSetting: employeeEPF.length > 0,
                epf_daily_wage: employeeEPF.length > 0 ? employeeEPF[0].epf_daily_wage : null,
                effective_date: employeeEPF.length > 0 ? employeeEPF[0].effective_date : null
            });
        }
        
        res.json({
            success: true,
            data: {
                allEPFSettings: allEPFSettings,
                employeeChecks: employeeChecks,
                summary: {
                    totalEPFRecords: allEPFSettings.length,
                    totalActiveEmployees: employees.length,
                    employeesWithEPF: employeeChecks.filter(e => e.hasEPFSetting).length,
                    employeesWithoutEPF: employeeChecks.filter(e => !e.hasEPFSetting).length,
                    monthStart: monthStart
                }
            }
        });
        
    } catch (error) {
        console.error('Error debugging EPF settings:', error);
        res.status(500).json({
            success: false,
            message: 'Error debugging EPF settings',
            error: error.message
        });
    }
};

// Test salary API for specific employee
const testSalaryAPI = async (req, res) => {
    try {
        const { employeeId, month } = req.params;
        
        console.log(`Testing salary API for employee ${employeeId}, month ${month}`);
        
        const salaryUrl = `http://localhost:5000/api/salary/monthly/${employeeId}/${month}`;
        console.log(`Fetching from: ${salaryUrl}`);
        
        const salaryResponse = await fetch(salaryUrl);
        
        if (!salaryResponse.ok) {
            return res.status(404).json({
                success: false,
                message: `Salary API returned status: ${salaryResponse.status}`,
                url: salaryUrl
            });
        }

        const salaryResult = await salaryResponse.json();
        
        // Get data from the data property
        const salaryData = salaryResult.data;
        const totalWorkingDays = salaryData ? salaryData.totalWorkingDays : 0;
        
        res.json({
            success: true,
            data: salaryData,
            totalWorkingDays: totalWorkingDays,
            url: salaryUrl,
            fullResponse: salaryResult
        });

    } catch (error) {
        console.error('Error testing salary API:', error);
        res.status(500).json({
            success: false,
            message: 'Error testing salary API',
            error: error.message
        });
    }
};

// Debug function to check Active EPF eligible employee IDs
const debugEmployeeIDs = async (req, res) => {
    try {
        // Get only ACTIVE and EPF eligible employees from EPF system
        const [epfEmployees] = await db.execute(`
            SELECT e.employee_id, ep.full_name, e.personal_id, e.epf_eligible, e.status
            FROM employees e 
            JOIN employee_personal ep ON e.personal_id = ep.personal_id
            WHERE e.epf_eligible = 'Yes' AND e.status = 'Active'
            ORDER BY e.employee_id
        `);

        console.log('Active EPF eligible employees in EPF system:', epfEmployees.length);

        // Test each active EPF eligible employee in salary system
        const salaryResults = [];
        for (const employee of epfEmployees) {
            try {
                const salaryUrl = `http://localhost:5000/api/salary/monthly/${employee.employee_id}/2025-09`;
                const salaryResponse = await fetch(salaryUrl);
                const salaryResult = await salaryResponse.json();
                
                salaryResults.push({
                    employee_id: employee.employee_id,
                    name: employee.full_name,
                    personal_id: employee.personal_id,
                    epf_eligible: employee.epf_eligible,
                    status: employee.status,
                    salaryExists: salaryResponse.ok,
                    salarySuccess: salaryResult.success,
                    totalWorkingDays: salaryResult.data ? salaryResult.data.totalWorkingDays : 'N/A',
                    error: salaryResult.message || 'No error'
                });
            } catch (error) {
                salaryResults.push({
                    employee_id: employee.employee_id,
                    name: employee.full_name,
                    personal_id: employee.personal_id,
                    epf_eligible: employee.epf_eligible,
                    status: employee.status,
                    salaryExists: false,
                    salarySuccess: false,
                    totalWorkingDays: 'N/A',
                    error: error.message
                });
            }
        }

        res.json({
            success: true,
            activeEPFEligibleEmployees: epfEmployees,
            salaryTest: salaryResults,
            summary: {
                totalActiveEPFEligibleEmployees: epfEmployees.length,
                salaryAPIWorking: salaryResults.filter(r => r.salaryExists).length,
                salaryAPISuccess: salaryResults.filter(r => r.salarySuccess).length,
                hasWorkingDays: salaryResults.filter(r => r.totalWorkingDays > 0).length,
                zeroWorkingDays: salaryResults.filter(r => r.totalWorkingDays === 0).length,
                salaryErrors: salaryResults.filter(r => !r.salarySuccess).length
            }
        });

    } catch (error) {
        console.error('Error debugging active EPF eligible employee IDs:', error);
        res.status(500).json({
            success: false,
            message: 'Error debugging active EPF eligible employee IDs',
            error: error.message
        });
    }
};

// Check specific active EPF eligible employee and all active EPF eligible employees
const checkEmployee68 = async (req, res) => {
    try {
        // Check if employee 68 exists in employees table and is active and EPF eligible
        const [employee68] = await db.execute(`
            SELECT * FROM employees WHERE employee_id = 68 AND epf_eligible = 'Yes' AND status = 'Active'
        `);

        // Check if personal_id 118 exists in employee_personal
        const [personal118] = await db.execute(`
            SELECT * FROM employee_personal WHERE personal_id = 118
        `);

        // Get ALL active EPF eligible employees to see the complete list
        const [activeEPFEligibleEmployees] = await db.execute(`
            SELECT e.employee_id, ep.full_name, ep.personal_id, e.epf_eligible, e.status
            FROM employees e
            JOIN employee_personal ep ON e.personal_id = ep.personal_id
            WHERE e.epf_eligible = 'Yes' AND e.status = 'Active'
            ORDER BY e.employee_id
        `);

        // Test salary API for employee 68
        let salaryTest = null;
        try {
            const salaryUrl = `http://localhost:5000/api/salary/monthly/68/2025-09`;
            const salaryResponse = await fetch(salaryUrl);
            salaryTest = await salaryResponse.json();
        } catch (error) {
            salaryTest = { error: error.message };
        }

        res.json({
            success: true,
            employee68: {
                exists: employee68.length > 0,
                isActive: employee68.length > 0,
                isEPFEligible: employee68.length > 0,
                data: employee68[0] || null
            },
            personal118: {
                exists: personal118.length > 0,
                data: personal118[0] || null
            },
            salaryTest: salaryTest,
            activeEPFEligibleEmployees: activeEPFEligibleEmployees,
            totalActiveEPFEligibleEmployees: activeEPFEligibleEmployees.length,
            activeEPFEligibleEmployeeIds: activeEPFEligibleEmployees.map(emp => emp.employee_id),
            analysis: {
                employee68InSystem: employee68.length > 0,
                employee68IsActive: employee68.length > 0,
                employee68EPFEligible: employee68.length > 0,
                personal118InSystem: personal118.length > 0,
                employee68HasSalaryData: salaryTest && salaryTest.success,
                totalActiveEPFEligibleEmployees: activeEPFEligibleEmployees.length
            }
        });

    } catch (error) {
        console.error('Error checking active EPF eligible employee 68:', error);
        res.status(500).json({
            success: false,
            message: 'Error checking active EPF eligible employee 68',
            error: error.message
        });
    }
};

// Sync missing active EPF eligible employees from salary system to EPF system
const syncMissingEmployees = async (req, res) => {
    try {
        const { month } = req.params;

        // Employees known to have salary data but might be missing from EPF
        const knownWorkingEmployees = [68, 74, 78, 79, 80]; // Add more IDs as needed
        const missingEmployees = [];

        for (const empId of knownWorkingEmployees) {
            try {
                // Check salary system
                const salaryUrl = `http://localhost:5000/api/salary/monthly/${empId}/${month}`;
                const salaryResponse = await fetch(salaryUrl);
                
                if (salaryResponse.ok) {
                    const salaryResult = await salaryResponse.json();
                    
                    if (salaryResult.success && salaryResult.data) {
                        // Check if active EPF eligible employee exists in EPF system
                        const [existingEmployee] = await db.execute(
                            'SELECT employee_id FROM employees WHERE employee_id = ? AND epf_eligible = "Yes" AND status = "Active"',
                            [empId]
                        );

                        if (existingEmployee.length === 0) {
                            // Employee exists in salary but not in EPF as active and eligible
                            const salaryData = salaryResult.data;
                            
                            missingEmployees.push({
                                employee_id: empId,
                                personal_id: salaryData.personalId,
                                employee_name: salaryData.employeeName,
                                category: salaryData.category,
                                gender: salaryData.gender,
                                store_code: salaryData.storeCode
                            });

                            // Auto-add to employees table as active and EPF eligible
                            const insertQuery = `
                                INSERT INTO employees 
                                (employee_id, personal_id, first_name, last_name, gender, category, store_id, hire_date, status, epf_eligible) 
                                VALUES (?, ?, ?, '', ?, ?, 1, CURDATE(), 'Active', 'Yes')
                            `;
                            
                            await db.execute(insertQuery, [
                                empId,
                                salaryData.personalId,
                                salaryData.employeeName,
                                salaryData.gender,
                                salaryData.category
                            ]);

                            console.log(`✅ Added missing active EPF eligible employee ${empId} to employees table`);
                        }
                    }
                }
            } catch (error) {
                console.log(`Error checking active EPF eligible employee ${empId}:`, error.message);
            }
        }

        res.json({
            success: true,
            message: `Synced ${missingEmployees.length} missing active EPF eligible employees`,
            addedEmployees: missingEmployees
        });

    } catch (error) {
        console.error('Error syncing missing active EPF eligible employees:', error);
        res.status(500).json({
            success: false,
            message: 'Error syncing missing active EPF eligible employees',
            error: error.message
        });
    }
};

// Get EPF daily wage history for an employee
const getEPFHistory = async (req, res) => {
    try {
        const { employeeId } = req.params;
        
        const [history] = await db.execute(
            `SELECT * FROM epf_etf_settings 
             WHERE employee_id = ? 
             ORDER BY effective_date DESC`,
            [employeeId]
        );

        res.json({
            success: true,
            data: history
        });
    } catch (error) {
        console.error('Error getting EPF history:', error);
        res.status(500).json({
            success: false,
            message: 'Error getting EPF history',
            error: error.message
        });
    }
};

module.exports = {
    setEPFDailyWageForAll,
    getEPFTableData,
    calculateEPFForAll,
    testSalaryAPI,
    debugEmployeeIDs,
    checkEmployee68,
    syncMissingEmployees,
    getEPFHistory,
    debugEPFSettings  // Added new debug function
};