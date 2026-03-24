const odbc = require("odbc");
require("dotenv").config();

// Enhanced connection string with fallbacks
const sqlServerConfig = `
DRIVER={SQL Server};
SERVER=${process.env.SQL_SERVER_HOST},${process.env.SQL_SERVER_PORT};
DATABASE=${process.env.SQL_SERVER_DB};
UID=${process.env.SQL_SERVER_USER};
PWD=${process.env.SQL_SERVER_PASSWORD};
TrustServerCertificate=Yes;
Connection Timeout=30;
`;

let connection;
let isConnecting = false;
let connectionPromise = null;

async function getConnection() {
  // If we already have a connection, return it
  if (connection) {
    try {
      // Verify the connection is still alive with a simple query
      await connection.query("SELECT 1 as test");
      return connection;
    } catch (error) {
      console.log("Connection verification failed, reconnecting...");
      connection = null;
    }
  }
  
  // If we're already in the process of connecting, wait for that promise
  if (isConnecting && connectionPromise) {
    return connectionPromise;
  }
  
  // Create a new connection
  isConnecting = true;
  connectionPromise = new Promise(async (resolve, reject) => {
    try {
      console.log("Establishing new SQL Server connection...");
      const newConnection = await odbc.connect(sqlServerConfig);
      
      // ODBC connections don't have an 'on' method, so we can't set up error handlers
      // We'll rely on connection pooling and reconnection instead
      
      connection = newConnection;
      isConnecting = false;
      console.log("✅ Connected to SQL Server via ODBC");
      resolve(connection);
    } catch (err) {
      isConnecting = false;
      console.error("❌ Failed to connect SQL Server:", err.message);
      reject(err);
    }
  });
  
  return connectionPromise;
}

// Function to test the connection
async function testConnection() {
  try {
    const conn = await getConnection();
    const result = await conn.query("SELECT 1 as test_value");
    return result && result.length > 0;
  } catch (error) {
    console.error("Connection test failed:", error.message);
    return false;
  }
}

// Close connection function
async function closeConnection() {
  if (connection) {
    try {
      await connection.close();
      console.log("SQL Server connection closed");
    } catch (error) {
      console.error("Error closing connection:", error.message);
    } finally {
      connection = null;
    }
  }
}

// Simple query function that handles connection internally
async function executeQuery(sql, params = []) {
  try {
    const conn = await getConnection();
    const result = await conn.query(sql, params);
    return result;
  } catch (error) {
    console.error("Query execution failed:", error.message);
    throw error;
  }
}

module.exports = { 
  getConnection, 
  testConnection, 
  closeConnection,
  executeQuery
};