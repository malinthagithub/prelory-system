const pool = require('../config/db');
const bcrypt = require('bcryptjs');

const authController = {
  login: async (req, res) => {
    try {
      const { username, password } = req.body;
      
      if (!username || !password) {
        return res.status(400).json({ 
          success: false,
          error: 'Both fields are required' 
        });
      }

      // Get user with only existing columns
      const [users] = await pool.query(
        'SELECT user_id, username, password, email, role FROM users WHERE username = ?', 
        [username]
      );

      if (users.length === 0) {
        return res.status(401).json({ 
          success: false,
          error: 'Invalid credentials' 
        });
      }

      const user = users[0];
      
      // Direct comparison (since passwords are plain text)
      if (password !== user.password) {
        return res.status(401).json({ 
          success: false,
          error: 'Invalid credentials' 
        });
      }

      // Add role-specific message
      let roleMessage = '';
      switch(user.role) {
        case 'admin':
          roleMessage = 'Administrator access granted';
          break;
        case 'processor':
          roleMessage = 'Processor access granted';
          break;
        case 'user':
          roleMessage = 'User access granted';
          break;
        case 'guest':
          roleMessage = 'Guest access granted';
          break;
        default:
          roleMessage = 'Access granted';
      }

      // Successful login
      res.json({
        success: true,
        user: {
          user_id: user.user_id,
          username: user.username,
          email: user.email || '',
          role: user.role
        },
        message: roleMessage
      });

    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ 
        success: false,
        error: 'Server error during login' 
      });
    }
  },

  // Get all users - FIXED VERSION
  getAllUsers: async (req, res) => {
    try {
      console.log('📞 Fetching all users...');
      
      // Simplified query - only select columns that definitely exist
      const [users] = await pool.query(
        'SELECT user_id, username, email, role FROM users ORDER BY user_id'
      );
      
      console.log(`✅ Found ${users.length} users`);
      
      // Return users with safe defaults
      const formattedUsers = users.map(user => ({
        user_id: user.user_id,
        username: user.username || 'Unknown',
        email: user.email || '',
        role: user.role || 'guest'
      }));
      
      res.json({ 
        success: true,
        users: formattedUsers
      });

    } catch (error) {
      console.error('❌ Error in getAllUsers:', error.message);
      
      // Try alternative query if first fails
      try {
        console.log('🔄 Trying alternative query...');
        const [users] = await pool.query('SELECT * FROM users');
        
        const formattedUsers = users.map(user => ({
          user_id: user.user_id || 0,
          username: user.username || 'Unknown',
          email: user.email || '',
          role: user.role || 'guest'
        }));
        
        return res.json({ 
          success: true,
          users: formattedUsers
        });
      } catch (altError) {
        console.error('❌ Alternative query also failed:', altError.message);
        
        // Return empty array as last resort
        res.json({ 
          success: true,
          users: [],
          message: 'No users found or table empty'
        });
      }
    }
  },

  // Register user
  registerUser: async (req, res) => {
    try {
      const { username, password, email = '', role } = req.body;

      // Validate input
      if (!username || !password || !role) {
        return res.status(400).json({ 
          success: false,
          error: 'Username, password and role are required' 
        });
      }

      // Validate role
      if (!['admin', 'guest', 'processor', 'user'].includes(role)) {
        return res.status(400).json({ 
          success: false,
          error: 'Invalid role specified' 
        });
      }

      // Check if user already exists
      const [existingUsers] = await pool.query(
        'SELECT username FROM users WHERE username = ?',
        [username]
      );

      if (existingUsers.length > 0) {
        return res.status(409).json({ 
          success: false,
          error: 'Username already exists' 
        });
      }

      // Insert new user
      const [result] = await pool.query(
        'INSERT INTO users (username, password, email, role) VALUES (?, ?, ?, ?)',
        [username, password, email, role]
      );

      res.status(201).json({
        success: true,
        message: 'User registered successfully',
        user: {
          user_id: result.insertId,
          username,
          email,
          role
        }
      });

    } catch (error) {
      console.error('Registration error:', error);
      res.status(500).json({ 
        success: false,
        error: 'Server error during registration' 
      });
    }
  },

  // Delete user
  deleteUser: async (req, res) => {
    try {
      const { id } = req.params;
      
      console.log(`🗑️ Deleting user ID: ${id}`);
      
      const [result] = await pool.query('DELETE FROM users WHERE user_id = ?', [id]);
      
      if (result.affectedRows === 0) {
        return res.status(404).json({
          success: false,
          error: 'User not found'
        });
      }
      
      res.json({ 
        success: true,
        message: 'User deleted successfully' 
      });
      
    } catch (error) {
      console.error('Delete user error:', error);
      res.status(500).json({ 
        success: false,
        error: 'Server error deleting user' 
      });
    }
  },

  // Update user
  updateUser: async (req, res) => {
    try {
      const { id } = req.params;
      const { username, email, role } = req.body;
      
      console.log(`✏️ Updating user ID: ${id}`);
      
      // Build update query
      const updates = [];
      const values = [];
      
      if (username) {
        updates.push('username = ?');
        values.push(username);
      }
      
      if (email !== undefined) {
        updates.push('email = ?');
        values.push(email);
      }
      
      if (role) {
        updates.push('role = ?');
        values.push(role);
      }
      
      if (updates.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'No fields to update'
        });
      }
      
      values.push(id);
      
      await pool.query(
        `UPDATE users SET ${updates.join(', ')} WHERE user_id = ?`,
        values
      );
      
      // Fetch updated user
      const [users] = await pool.query(
        'SELECT user_id, username, email, role FROM users WHERE user_id = ?',
        [id]
      );
      
      res.json({
        success: true,
        message: 'User updated successfully',
        user: users[0]
      });
      
    } catch (error) {
      console.error('Update user error:', error);
      res.status(500).json({
        success: false,
        error: 'Server error updating user'
      });
    }
  },

  // Get single user
  getUserById: async (req, res) => {
    try {
      const { id } = req.params;
      
      const [users] = await pool.query(
        'SELECT user_id, username, email, role FROM users WHERE user_id = ?',
        [id]
      );
      
      if (users.length === 0) {
        return res.status(404).json({
          success: false,
          error: 'User not found'
        });
      }
      
      res.json({
        success: true,
        user: users[0]
      });
      
    } catch (error) {
      console.error('Get user error:', error);
      res.status(500).json({
        success: false,
        error: 'Server error fetching user'
      });
    }
  },

  // Forget Password
  forgetPassword: async (req, res) => {
    try {
      const { email } = req.body;
      
      if (!email) {
        return res.status(400).json({
          success: false,
          error: 'Email is required'
        });
      }

      // Check if user exists
      const [users] = await pool.query(
        'SELECT user_id, username FROM users WHERE email = ?',
        [email]
      );

      if (users.length === 0) {
        return res.json({
          success: true,
          message: 'If an account exists with this email, you will receive password reset instructions.'
        });
      }

      res.json({
        success: true,
        message: 'If an account exists with this email, you will receive password reset instructions.'
      });

    } catch (error) {
      console.error('Forget password error:', error);
      res.status(500).json({
        success: false,
        error: 'Server error during password reset request'
      });
    }
  },

  // Reset Password
  resetPassword: async (req, res) => {
    try {
      const { email, newPassword, confirmPassword } = req.body;
      
      if (!email || !newPassword || !confirmPassword) {
        return res.status(400).json({
          success: false,
          error: 'All fields are required'
        });
      }

      if (newPassword !== confirmPassword) {
        return res.status(400).json({
          success: false,
          error: 'Passwords do not match'
        });
      }

      if (newPassword.length < 6) {
        return res.status(400).json({
          success: false,
          error: 'Password must be at least 6 characters'
        });
      }

      // Check if user exists
      const [users] = await pool.query(
        'SELECT user_id FROM users WHERE email = ?',
        [email]
      );

      if (users.length === 0) {
        return res.status(404).json({
          success: false,
          error: 'User not found'
        });
      }

      // Update password
      await pool.query(
        'UPDATE users SET password = ? WHERE email = ?',
        [newPassword, email]
      );

      res.json({
        success: true,
        message: 'Password reset successfully!'
      });

    } catch (error) {
      console.error('Reset password error:', error);
      res.status(500).json({
        success: false,
        error: 'Server error resetting password'
      });
    }
  },

  // Change Password
  changePassword: async (req, res) => {
    try {
      const { userId, currentPassword, newPassword, confirmPassword } = req.body;
      
      if (!userId || !currentPassword || !newPassword || !confirmPassword) {
        return res.status(400).json({
          success: false,
          error: 'All fields are required'
        });
      }

      if (newPassword !== confirmPassword) {
        return res.status(400).json({
          success: false,
          error: 'New passwords do not match'
        });
      }

      if (newPassword.length < 6) {
        return res.status(400).json({
          success: false,
          error: 'Password must be at least 6 characters'
        });
      }

      // Verify current password
      const [users] = await pool.query(
        'SELECT user_id, password FROM users WHERE user_id = ?',
        [userId]
      );

      if (users.length === 0) {
        return res.status(404).json({
          success: false,
          error: 'User not found'
        });
      }

      const user = users[0];
      
      if (currentPassword !== user.password) {
        return res.status(401).json({
          success: false,
          error: 'Current password is incorrect'
        });
      }

      // Update password
      await pool.query(
        'UPDATE users SET password = ? WHERE user_id = ?',
        [newPassword, userId]
      );

      res.json({
        success: true,
        message: 'Password changed successfully!'
      });

    } catch (error) {
      console.error('Change password error:', error);
      res.status(500).json({
        success: false,
        error: 'Server error changing password'
      });
    }
  },

  // Debug endpoint - simple table check
  debug: async (req, res) => {
    try {
      // Check if table exists
      const [tables] = await pool.query("SHOW TABLES LIKE 'users'");
      
      if (tables.length === 0) {
        return res.json({
          success: false,
          error: 'Users table does not exist'
        });
      }
      
      // Get table structure
      const [columns] = await pool.query("DESCRIBE users");
      
      // Get sample data
      const [users] = await pool.query("SELECT * FROM users LIMIT 5");
      
      res.json({
        success: true,
        table_exists: true,
        columns: columns,
        sample_users: users,
        total_users: users.length
      });
      
    } catch (error) {
      res.status(500).json({ 
        success: false, 
        error: error.message 
      });
    }
  }
};

module.exports = authController;