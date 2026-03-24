const express = require("express");
const router = express.Router();
const {
  testQuery,
  getTables,
  getTablesAlt,
  getTableColumns,
  getTableData,
  getDatabaseInfo
} = require("../controllers/sqlServerController");

// Test connection
router.get("/test", testQuery);

// Get all tables
router.get("/tables", getTables);

// Alternative get tables
router.get("/tables-alt", getTablesAlt);

// Get columns of a table
router.get("/tables/:tableName/columns", getTableColumns);

// Get data of a table with pagination
router.get("/tables/:tableName/data", getTableData);

// Get database info
router.get("/info", getDatabaseInfo);

module.exports = router;
