// sqlserver_odbc.js
const odbc = require('odbc');

const config = `
  DRIVER={SQL Server};
  SERVER=192.168.0.98,1433;
  DATABASE=cenmetrix_Suprema;
  UID=TeaHRUser;
  PWD=DfccT77#;
`;

async function main() {
  let connection;
  try {
    connection = await odbc.connect(config);
    console.log("✅ Connected to SQL Server via ODBC!");

    // Test query with safe alias
    const testResult = await connection.query('SELECT GETDATE() AS [current_time]');
    console.log("Current SQL Server date/time:", testResult[0].current_time);

    // List all tables
    const tables = await connection.query(`
      SELECT TABLE_NAME
      FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_TYPE = 'BASE TABLE'
    `);

    for (const table of tables) {
      const tableName = table.TABLE_NAME;
      console.log(`\nTable: ${tableName}`);

      // Get columns (escape table name)
      const columns = await connection.query(`
        SELECT COLUMN_NAME, DATA_TYPE
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_NAME = '${tableName.replace("'", "''")}'
      `);
      console.log("Columns:");
      columns.forEach(col => {
        console.log(` - ${col.COLUMN_NAME} (${col.DATA_TYPE})`);
      });

      // Top 10 rows (escape table name)
      const rows = await connection.query(`SELECT TOP 10 * FROM [${tableName}]`);
      console.log("\nTop 10 rows:");
      rows.forEach(row => {
        console.log(row);
      });
    }

  } catch (err) {
    console.error("❌ SQL Server ODBC Error:", err);
  } finally {
    if (connection) await connection.close();
    console.log("Connection closed.");
  }
}

main();
