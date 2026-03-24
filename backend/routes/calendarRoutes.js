const express = require('express');
const router = express.Router();
const calendarController = require('../controllers/calendarController');

// Public routes
router.get('/holidays', calendarController.getHolidays);
router.get('/holidays/:year', calendarController.getHolidays);
router.get('/holiday/:date', calendarController.getHolidayDetails);
router.get('/check-working-day/:date', calendarController.checkWorkingDay);
router.get('/working-days', calendarController.getWorkingDays);
router.get('/calendar-view/:year/:month', calendarController.getCalendarView);

// Admin routes
router.post('/holidays/sync', calendarController.syncHolidays);
router.post('/overrides', calendarController.addOverride);
router.put('/overrides/:date', calendarController.updateOverride);
router.delete('/overrides/:date', calendarController.deleteOverride);
router.put('/working-days/:dayName', calendarController.updateWorkingDay);

module.exports = router;