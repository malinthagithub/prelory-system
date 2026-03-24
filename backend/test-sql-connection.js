require('dotenv').config();
const sql = require('mssql/msnodesqlv8');

console.log('Testing SQL Server connection...');
console.log('Environment variables:');
console.log('  SQL_SERVER_HOST:', process.env.SQL_SERVER_HOST);
console.log('  SQL_SERVER_PORT:', process.env.SQL_SERVER_PORT);
console.log('  SQL_SERVER_DB:', process.env.SQL_SERVER_DB);
console.log('  SQL_SERVER_USER:', process.env.SQL_SERVER_USER);
console.log('  SQL_SERVER_PASSWORD:', process.env.SQL_SERVER_PASSWORD ? '*** (set)' : 'NOT SET');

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

async function testConnection() {
    try {
        console.log('\nAttempting connection...');
        await sql.connect(config);
        console.log('✅ Connected successfully!');
        
        // Test a simple query
        const result = await sql.query('SELECT @@VERSION as version');
        console.log('✅ Query executed successfully');
        console.log('SQL Server version:', result.recordset[0].version.substring(0, 100) + '...');
        
        await sql.close();
        console.log('Connection closed');
    } catch (err) {
        console.error('❌ Connection failed:');
        console.error('Message:', err.message);
        console.error('Code:', err.code);
        if (err.number) console.error('SQL Error Number:', err.number);
        if (err.stack) console.error('Stack trace:', err.stack.split('\n')[0]);
        
        // Common error solutions
        console.log('\n💡 Troubleshooting tips:');
        if (err.code === 'ELOGIN') {
            console.log('1. Check your username and password');
            console.log('2. Verify SQL Server authentication mode allows SQL auth');
        } else if (err.code === 'ESOCKET') {
            console.log('1. Check if SQL Server is running');
            console.log('2. Verify hostname and port are correct');
            console.log('3. Check firewall settings');
        } else if (err.message.includes('Cannot find server')) {
            console.log('1. Check the server hostname');
            console.log('2. Try using IP address instead of hostname');
            console.log('3. Check if SQL Server Browser service is running');
        }
    }
}

testConnection();