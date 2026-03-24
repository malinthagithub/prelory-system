const { getConnection } = require("../config/sqlServerDb");

// Simple test query
async function testQuery(req, res) {
  try {
    const conn = await getConnection();
    
    // Use a simpler query that's guaranteed to work
    const result = await conn.query("SELECT 1 as test_value");
    
    res.json({
      success: true,
      message: "SQL Server connection test successful",
      data: result
    });
  } catch (err) {
    console.error("Test query failed:", err.message || err);
    
    // More detailed error information
    res.status(500).json({ 
      success: false,
      error: err.message || "Test query failed",
      details: "Check if the database is accessible and credentials are correct"
    });
  }
}

// List all tables using INFORMATION_SCHEMA (more reliable)
async function getTables(req, res) {
  try {
    const conn = await getConnection();

    const result = await conn.query(
      `SELECT TABLE_NAME 
       FROM INFORMATION_SCHEMA.TABLES 
       WHERE TABLE_TYPE = 'BASE TABLE' 
       ORDER BY TABLE_NAME`
    );

    res.json({
      success: true,
      tables: result
    });
  } catch (err) {
    console.error("Error fetching tables:", err.message || err);
    res.status(500).json({ 
      success: false,
      error: err.message || "Failed to fetch tables" 
    });
  }
}

// Alternative method to get tables using sys.tables
async function getTablesAlt(req, res) {
  try {
    const conn = await getConnection();

    const result = await conn.query(
      `SELECT name AS TABLE_NAME FROM sys.tables ORDER BY name`
    );

    res.json({
      success: true,
      tables: result
    });
  } catch (err) {
    console.error("Error fetching tables (alt method):", err.message || err);
    res.status(500).json({ 
      success: false,
      error: err.message || "Failed to fetch tables" 
    });
  }
}

// List all columns for a table using INFORMATION_SCHEMA
async function getTableColumns(req, res) {
  try {
    const { tableName } = req.params;
    const conn = await getConnection();

    const sql = `
      SELECT 
        COLUMN_NAME,
        DATA_TYPE,
        CHARACTER_MAXIMUM_LENGTH AS MAX_LENGTH,
        IS_NULLABLE
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_NAME = ?
      ORDER BY ORDINAL_POSITION
    `;

    const result = await conn.query(sql, [tableName]);
    
    res.json({
      success: true,
      table: tableName,
      columns: result
    });
  } catch (err) {
    console.error("Error fetching columns:", err.message || err);
    res.status(500).json({ 
      success: false,
      error: err.message || "Failed to fetch columns" 
    });
  }
}

// Get table data with pagination
async function getTableData(req, res) {
  try {
    const { tableName } = req.params;
    const { page = 1, limit = 10 } = req.query;
    const offset = (page - 1) * limit;
    
    const conn = await getConnection();

    // First get total count
    const countResult = await conn.query(
      `SELECT COUNT(*) as total FROM [${tableName}]`
    );
    const total = countResult[0]?.total || 0;

    // Then get paginated data
    let dataResult;
    if (parseInt(limit) > 0) {
      dataResult = await conn.query(
        `SELECT TOP ${limit} * FROM [${tableName}] ORDER BY (SELECT NULL)`
      );
    } else {
      dataResult = await conn.query(`SELECT * FROM [${tableName}]`);
    }

    res.json({
      success: true,
      data: dataResult,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (err) {
    console.error("Error fetching table data:", err.message || err);
    res.status(500).json({ 
      success: false,
      error: err.message || "Failed to fetch table data" 
    });
  }
}

// Get database info
async function getDatabaseInfo(req, res) {
  try {
    const conn = await getConnection();
    
    const queries = [
      conn.query("SELECT @@VERSION as version"),
      conn.query("SELECT DB_NAME() as current_database"),
      conn.query("SELECT COUNT(*) as table_count FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE'")
    ];
    
    const results = await Promise.all(queries);
    
    res.json({
      success: true,
      info: {
        version: results[0][0]?.version,
        currentDatabase: results[1][0]?.current_database,
        tableCount: results[2][0]?.table_count
      }
    });
  } catch (err) {
    console.error("Error getting database info:", err.message || err);
    res.status(500).json({ 
      success: false,
      error: err.message || "Failed to get database info" 
    });
  }
}

module.exports = { 
  testQuery,
  getTables, 
  getTablesAlt,
  getTableColumns, 
  getTableData,
  getDatabaseInfo,
  
};