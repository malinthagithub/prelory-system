const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');

// Public routes
router.post('/login', authController.login);
router.get('/debug', authController.debug);

// Temporarily remove authentication for testing
router.get('/users', authController.getAllUsers);
router.post('/register', authController.registerUser);
router.delete('/users/:id', authController.deleteUser);
router.post('/forget-password', authController.forgetPassword);
router.post('/reset-password', authController.resetPassword);
router.post('/change-password', authController.changePassword);
module.exports = router;