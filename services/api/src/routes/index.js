/**
 * API Routes
 * Define all HTTP endpoints for the CryptoPulse API
 */

import express from 'express';
import userController from '../controllers/user.controller.js';
import { telegramAuth, optionalTelegramAuth, createRateLimiter } from '../middleware/telegramAuth.js';

const router = express.Router();

// Health check (no auth required)
router.get('/health', userController.healthCheck);

// User profile endpoints (require Telegram auth)
router.get('/user/profile', telegramAuth, userController.getProfile);

// Alert endpoints (require Telegram auth)
const alertRateLimiter = createRateLimiter({ windowMs: 60000, maxRequests: 30 });

router.get('/user/alerts', telegramAuth, userController.getAlerts);
router.post('/user/alerts', telegramAuth, alertRateLimiter, userController.createAlert);
router.put('/user/alerts/:alertId', telegramAuth, alertRateLimiter, userController.updateAlert);
router.delete('/user/alerts/:alertId', telegramAuth, userController.deleteAlert);
router.patch('/user/alerts/:alertId/toggle', telegramAuth, userController.toggleAlert);

// Wallet endpoints
router.post('/user/wallet', telegramAuth, userController.linkWallet);

// Preferences endpoints
router.patch('/user/preferences', telegramAuth, userController.updatePreferences);

// Tier information
router.get('/user/tier-limits', telegramAuth, userController.getTierLimits);

export default router;
