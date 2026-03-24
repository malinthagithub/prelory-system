const express = require("express");
const router = express.Router();
const employeeController = require("../controllers/employeeController");
const { updateCategoryAndStore } = require("../controllers/employeeUpdateController");
// CRUD Routes
router.post("/", employeeController.submitEmployeeForApproval); // Now submits for approval
// router.post("/direct", employeeController.createEmployee); // Optional: direct creation for admin
router.post("/admin-direct", employeeController.createEmployeeDirect);

// New approval routes
router.get("/pending", employeeController.getPendingEmployees);
router.get("/pending/:id", employeeController.getPendingEmployeeById);
router.post("/pending/:id/approve", employeeController.approveEmployee);
router.post("/pending/:id/reject", employeeController.rejectEmployee);
       // Create employee
router.get("/", employeeController.getAllEmployees);        // Get all employees
router.get("/:id", employeeController.getEmployeeById);     // Get single employee
router.put("/:id", employeeController.updateEmployee);      // Update employee (category, store_id, etc.)
router.delete("/:id", employeeController.deleteEmployee);   // Delete employee
router.get("/stores/all", employeeController.getAllStores);
// (Optional) Get all stores (for dropdown in frontend)
router.get('/search', employeeController.searchEmployeesByNIC);
router.get('/filter', employeeController.filterEmployees);
// NEW ROUTE: Add this line for introducer search
router.get('/search-by-nic/:nic', employeeController.searchEmployeeByNIC);
router.put("/:id/category-store", updateCategoryAndStore);
// GET /api/employees/store/:storeId - Get employees by store
// Employee photo management routes
router.put('/:id/photo', employeeController.updateEmployeePhoto);
router.delete('/:id/photo', employeeController.deleteEmployeePhoto);
router.get('/:id/photo', employeeController.getEmployeePhoto);
router.get('/:id/photo-info', employeeController.getEmployeePhotoInfo);
router.patch('/:id/epf', employeeController.updateEPFStatus);
router.get('/epf/eligible/:epf_eligible', employeeController.getEmployeesByEPFEligibility);
router.get('/epf/report', employeeController.getEPFReport);
module.exports = router;
