require('dotenv').config();

console.log('=== SQL Server Connection Debugger ===');
console.log('Environment variables:');
console.log('  SQL_SERVER_HOST:', process.env.SQL_SERVER_HOST);
console.log('  SQL_SERVER_PORT:', process.env.SQL_SERVER_PORT);
console.log('  SQL_SERVER_DB:', process.env.SQL_SERVER_DB);
console.log('  SQL_SERVER_USER:', process.env.SQL_SERVER_USER);
console.log('  SQL_SERVER_PASSWORD:', process.env.SQL_SERVER_PASSWORD ? '*** (set)' : 'NOT SET');

// Test basic connectivity first
const net = require('net');

console.log('\n=== Testing basic network connectivity ===');
const socket = new net.Socket();
const host = process.env.SQL_SERVER_HOST;
const port = parseInt(process.env.SQL_SERVER_PORT) || 1433;

socket.setTimeout(5000);
socket.on('connect', () => {
    console.log(`✅ Successfully connected to ${host}:${port}`);
    socket.destroy();
});

socket.on('timeout', () => {
    console.log(`❌ Connection timeout to ${host}:${port}`);
    socket.destroy();
});

socket.on('error', (err) => {
    console.log(`❌ Network error connecting to ${host}:${port}:`, err.message);
});

socket.on('close', () => {
    console.log('Connection closed');
    // Now test with the SQL driver
    testWithSqlDriver();
});

console.log(`Testing connection to ${host}:${port}...`);
socket.connect(port, host);

function testWithSqlDriver() {
    console.log('\n=== Testing with SQL Driver ===');
    const sql = require('mssql/msnodesqlv8');
    
    const config = {
        server: process.env.SQL_SERVER_HOST,
        port: parseInt(process.env.SQL_SERVER_PORT) || 1433,
        database: process.env.SQL_SERVER_DB,
        user: process.env.SQL_SERVER_USER,
        password: process.env.SQL_SERVER_PASSWORD,
        options: {
            trustedConnection: false,
            enableArithAbort: true,
            encrypt: false,
            trustServerCertificate: true
        },
        connectionTimeout: 10000,
        requestTimeout: 10000
    };

    // Add custom error handler to catch issues
    process.on('uncaughtException', (err) => {
        console.error('Uncaught Exception:', err.message);
        if (err.stack) {
            console.error('Stack:', err.stack);
        }
    });

    process.on('unhandledRejection', (reason, promise) => {
        console.error('Unhandled Rejection at:', promise, 'reason:', reason);
    });

    console.log('Attempting SQL connection...');
    
    sql.connect(config).then(pool => {
        console.log('✅ SQL Server connected successfully!');
        
        // Test a simple query
        return pool.request().query('SELECT @@VERSION as version')
            .then(result => {
                console.log('✅ Query executed successfully');
                console.log('SQL Server version:', result.recordset[0].version.substring(0, 100) + '...');
                return sql.close();
            });
    }).catch(err => {
        console.error('❌ SQL Connection failed');
        
        // Try to extract more information from the error
        try {
            console.error('Error message:', err.message);
            console.error('Error code:', err.code);
            
            // Try to stringify the error to see all properties
            const errorStr = JSON.stringify(err, Object.getOwnPropertyNames(err), 2);
            console.error('Full error details:', errorStr);
        } catch (stringifyError) {
            console.error('Could not stringify error, trying toString():', err.toString());
            
            // Last resort - inspect the error object properties
            console.error('Error properties:');
            for (let prop in err) {
                if (err.hasOwnProperty(prop)) {
                    console.error(`  ${prop}:`, err[prop]);
                }
            }
        }
        
        // Provide specific troubleshooting based on common issues
        console.log('\n🔧 Troubleshooting steps:');
        console.log('1. Verify SQL Server is running on 192.168.0.98:1433');
        console.log('2. Check if the user "TeaHRUser" exists in SQL Server');
        console.log('3. Verify the password is correct');
        console.log('4. Ensure SQL Server authentication is enabled (not just Windows auth)');
        console.log('5. Check if the database "cenmetrix_Suprema" exists');
        console.log('6. Verify the user has permissions to access the database');
        console.log('7. Check firewall settings on the SQL Server');
        
        // Test with a simpler connection string
        console.log('\n🧪 Testing with simplified connection string...');
        testSimplifiedConnection();
    });
}

function testSimplifiedConnection() {
    const sql = require('mssql/msnodesqlv8');
    
    // Try a simpler connection approach
    const connectionString = 
        `Driver={SQL Server Native Client 11.0};` +
        `Server=${process.env.SQL_SERVER_HOST},${process.env.SQL_SERVER_PORT};` +
        `Database=${process.env.SQL_SERVER_DB};` +
        `Uid=${process.env.SQL_SERVER_USER};` +
        `Pwd=${process.env.SQL_SERVER_PASSWORD};` +
        `Trusted_Connection=no;`;
    
    console.log('Trying connection string:', connectionString.replace(process.env.SQL_SERVER_PASSWORD, '***'));
    
    sql.connect(connectionString).then(() => {
        console.log('✅ Success with simplified connection string!');
        return sql.close();
    }).catch(err => {
        console.error('❌ Simplified connection also failed:', err.message);
    });
}