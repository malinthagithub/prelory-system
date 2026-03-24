const express = require('express');
const router = express.Router();
const employeeStoreAssignmentController = require('../controllers/employeeStoreAssignmentController');

// Add new store assignment
router.post('/assignments', employeeStoreAssignmentController.addAssignment);

// Get available stores and employees
router.get('/available-data', employeeStoreAssignmentController.getAvailableData);

// Get all assignments for a specific employee
router.get('/assignments/employee/:employeeId', employeeStoreAssignmentController.getAssignmentsByEmployee);

// Get current assignment for a specific employee
router.get('/assignments/employee/:employeeId/current', employeeStoreAssignmentController.getCurrentAssignment);

// Get all assignments with details
router.get('/assignments', employeeStoreAssignmentController.getAllAssignments);

// Update store assignment
router.put('/assignments/:assignmentId', employeeStoreAssignmentController.updateAssignment);

// Delete store assignment
router.delete('/assignments/:assignmentId', employeeStoreAssignmentController.deleteAssignment);

module.exports = router;