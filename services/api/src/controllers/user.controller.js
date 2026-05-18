/**
 * User Controller
 * HTTP request handlers for user and alert endpoints
 */

import userService from '../services/user.service.js';
import { HTTP_STATUS } from '../../../../shared/constants/index.js';
import pino from 'pino';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info'
});

class UserController {
  /**
   * Get user profile
   * GET /api/user/profile
   */
  async getProfile(req, res) {
    try {
      const telegramId = req.telegramUser.id;

      const profile = await userService.getUserProfile(telegramId);

      res.json({
        success: true,
        data: profile
      });

    } catch (error) {
      logger.error({ error: error.message }, 'Error getting user profile');

      res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Get user's alerts
   * GET /api/user/alerts
   */
  async getAlerts(req, res) {
    try {
      const telegramId = req.telegramUser.id;

      const alerts = await userService.getUserAlerts(telegramId);

      res.json({
        success: true,
        data: alerts,
        count: alerts.length
      });

    } catch (error) {
      logger.error({ error: error.message }, 'Error getting user alerts');

      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Create a new alert
   * POST /api/user/alerts
   * Body: { tokenAddress, tokenSymbol, threshold, chain, alertType, targetWallet }
   */
  async createAlert(req, res) {
    try {
      const telegramId = req.telegramUser.id;

      const alert = await userService.createAlert(telegramId, req.body);

      res.status(HTTP_STATUS.CREATED).json({
        success: true,
        data: alert,
        message: 'Alert created successfully'
      });

    } catch (error) {
      logger.error({ error: error.message }, 'Error creating alert');

      const status = error.message.includes('limit') || error.message.includes('available')
        ? HTTP_STATUS.FORBIDDEN
        : HTTP_STATUS.BAD_REQUEST;

      res.status(status).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Update an alert
   * PUT /api/user/alerts/:alertId
   */
  async updateAlert(req, res) {
    try {
      const telegramId = req.telegramUser.id;
      const { alertId } = req.params;

      const alert = await userService.updateAlert(telegramId, alertId, req.body);

      res.json({
        success: true,
        data: alert,
        message: 'Alert updated successfully'
      });

    } catch (error) {
      logger.error({ error: error.message }, 'Error updating alert');

      const status = error.message === 'Alert not found'
        ? HTTP_STATUS.NOT_FOUND
        : HTTP_STATUS.BAD_REQUEST;

      res.status(status).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Delete an alert
   * DELETE /api/user/alerts/:alertId
   */
  async deleteAlert(req, res) {
    try {
      const telegramId = req.telegramUser.id;
      const { alertId } = req.params;

      const result = await userService.deleteAlert(telegramId, alertId);

      res.json({
        success: true,
        data: result,
        message: 'Alert deleted successfully'
      });

    } catch (error) {
      logger.error({ error: error.message }, 'Error deleting alert');

      const status = error.message === 'Alert not found'
        ? HTTP_STATUS.NOT_FOUND
        : HTTP_STATUS.BAD_REQUEST;

      res.status(status).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Toggle alert active status
   * PATCH /api/user/alerts/:alertId/toggle
   */
  async toggleAlert(req, res) {
    try {
      const telegramId = req.telegramUser.id;
      const { alertId } = req.params;

      const alert = await userService.toggleAlert(telegramId, alertId);

      res.json({
        success: true,
        data: alert,
        message: `Alert ${alert.isActive ? 'enabled' : 'disabled'}`
      });

    } catch (error) {
      logger.error({ error: error.message }, 'Error toggling alert');

      const status = error.message === 'Alert not found'
        ? HTTP_STATUS.NOT_FOUND
        : HTTP_STATUS.BAD_REQUEST;

      res.status(status).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Link wallet address
   * POST /api/user/wallet
   * Body: { walletAddress }
   */
  async linkWallet(req, res) {
    try {
      const telegramId = req.telegramUser.id;
      const { walletAddress } = req.body;

      if (!walletAddress) {
        return res.status(HTTP_STATUS.BAD_REQUEST).json({
          success: false,
          error: 'walletAddress is required'
        });
      }

      const result = await userService.linkWallet(telegramId, walletAddress);

      res.json({
        success: true,
        data: result,
        message: 'Wallet linked successfully'
      });

    } catch (error) {
      logger.error({ error: error.message }, 'Error linking wallet');

      res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Update user preferences
   * PATCH /api/user/preferences
   * Body: { defaultChains, currency, timezone, language }
   */
  async updatePreferences(req, res) {
    try {
      const telegramId = req.telegramUser.id;

      const preferences = await userService.updatePreferences(telegramId, req.body);

      res.json({
        success: true,
        data: preferences,
        message: 'Preferences updated successfully'
      });

    } catch (error) {
      logger.error({ error: error.message }, 'Error updating preferences');

      res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Get tier limits
   * GET /api/user/tier-limits
   */
  async getTierLimits(req, res) {
    try {
      const telegramId = req.telegramUser.id;

      const limits = await userService.getTierLimits(telegramId);

      res.json({
        success: true,
        data: limits
      });

    } catch (error) {
      logger.error({ error: error.message }, 'Error getting tier limits');

      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Health check endpoint
   * GET /api/health
   */
  async healthCheck(req, res) {
    const checks = {
      redis: req.redis?.getStatus?.() || { connected: false },
      database: { connected: req.mongoose?.connection?.readyState === 1 }
    };

    const isHealthy = Object.values(checks).every(c => c.connected || c.isConnected);

    res.status(isHealthy ? HTTP_STATUS.OK : HTTP_STATUS.SERVICE_UNAVAILABLE).json({
      success: isHealthy,
      data: checks,
      timestamp: new Date().toISOString()
    });
  }
}

export default new UserController();
