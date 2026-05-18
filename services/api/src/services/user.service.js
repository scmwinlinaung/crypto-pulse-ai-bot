/**
 * User Service
 * Business logic layer for user and alert operations
 */

import userRepository from '../repositories/user.repository.js';
import redisManager from '../config/redis.js';
import { PREMIUM_TIERS, TIER_LIMITS, REDIS_KEYS } from '../../../../shared/constants/index.js';
import pino from 'pino';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info'
});

class UserService {
  /**
   * Get or create user from Telegram data
   */
  async getOrCreateUser(telegramData) {
    const user = await userRepository.findOrCreate(telegramData);

    // Cache user alerts in Redis for O(1) lookup
    await this._cacheUserAlerts(user);

    return user;
  }

  /**
   * Get user profile
   */
  async getUserProfile(telegramId) {
    const user = await userRepository.findByTelegramId(telegramId);

    if (!user) {
      throw new Error('User not found');
    }

    return {
      telegramId: user.telegramId,
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      walletAddress: user.walletAddress,
      premiumTier: user.premiumTier,
      premiumExpiresAt: user.premiumExpiresAt,
      isPremium: user.isPremium,
      activeAlertsCount: user.activeAlertsCount,
      preferences: user.preferences
    };
  }

  /**
   * Get user's alerts
   */
  async getUserAlerts(telegramId) {
    const user = await userRepository.findByTelegramId(telegramId);

    if (!user) {
      throw new Error('User not found');
    }

    return user.alerts;
  }

  /**
   * Create a new alert
   */
  async createAlert(telegramId, alertData) {
    // Validate alert data
    this._validateAlertData(alertData);

    const user = await userRepository.findByTelegramId(telegramId);
    if (!user) {
      throw new Error('User not found');
    }

    // Check tier limits for chain access
    const tierConfig = TIER_LIMITS[user.premiumTier];
    if (!tierConfig.chains.includes(alertData.chain)) {
      throw new Error(`Chain '${alertData.chain}' not available for ${user.premiumTier} tier`);
    }

    // Create alert
    const alert = await userRepository.addAlert(telegramId, {
      tokenAddress: alertData.tokenAddress || null,
      tokenSymbol: alertData.tokenSymbol,
      threshold: alertData.threshold,
      chain: alertData.chain,
      alertType: alertData.alertType || 'whale_transfer',
      targetWallet: alertData.targetWallet || null,
      isActive: true,
      notifications: {
        enabled: true,
        silent: false
      }
    });

    // Update Redis cache
    await this._cacheUserAlerts(user);

    return alert;
  }

  /**
   * Update an alert
   */
  async updateAlert(telegramId, alertId, updates) {
    // Validate updates
    if (updates.threshold !== undefined) {
      if (typeof updates.threshold !== 'string' && typeof updates.threshold !== 'number') {
        throw new Error('Invalid threshold format');
      }
    }

    const alert = await userRepository.updateAlert(telegramId, alertId, updates);

    // Update Redis cache
    const user = await userRepository.findByTelegramId(telegramId);
    if (user) {
      await this._cacheUserAlerts(user);
    }

    return alert;
  }

  /**
   * Delete an alert
   */
  async deleteAlert(telegramId, alertId) {
    const alert = await userRepository.removeAlert(telegramId, alertId);

    // Update Redis cache
    const user = await userRepository.findByTelegramId(telegramId);
    if (user) {
      await this._cacheUserAlerts(user);
    }

    return { success: true, deletedAlert: alert };
  }

  /**
   * Toggle alert active status
   */
  async toggleAlert(telegramId, alertId) {
    const alert = await userRepository.toggleAlert(telegramId, alertId);

    // Update Redis cache
    const user = await userRepository.findByTelegramId(telegramId);
    if (user) {
      await this._cacheUserAlerts(user);
    }

    return alert;
  }

  /**
   * Link wallet address
   */
  async linkWallet(telegramId, walletAddress) {
    // Validate Ethereum address
    if (!this._isValidAddress(walletAddress)) {
      throw new Error('Invalid wallet address');
    }

    const user = await userRepository.updateWalletAddress(telegramId, walletAddress);

    return {
      walletAddress: user.walletAddress
    };
  }

  /**
   * Update user preferences
   */
  async updatePreferences(telegramId, preferences) {
    const user = await userRepository.updatePreferences(telegramId, preferences);

    return user.preferences;
  }

  /**
   * Upgrade user to premium tier
   */
  async upgradePremium(telegramId, tier, durationMonths = 1) {
    if (!Object.values(PREMIUM_TIERS).includes(tier)) {
      throw new Error('Invalid premium tier');
    }

    const expiresAt = new Date();
    expiresAt.setMonth(expiresAt.getMonth() + durationMonths);

    const user = await userRepository.updatePremiumTier(telegramId, tier, expiresAt);

    return {
      premiumTier: user.premiumTier,
      premiumExpiresAt: user.premiumExpiresAt,
      isPremium: user.isPremium
    };
  }

  /**
   * Get tier limits for user
   */
  async getTierLimits(telegramId) {
    const user = await userRepository.findByTelegramId(telegramId);

    if (!user) {
      throw new Error('User not found');
    }

    const tierConfig = TIER_LIMITS[user.premiumTier];

    return {
      tier: user.premiumTier,
      maxAlerts: tierConfig.maxAlerts,
      availableChains: tierConfig.chains,
      currentAlerts: user.activeAlertsCount,
      canAddMore: user.canAddAlert()
    };
  }

  /**
   * Cache user alerts in Redis for O(1) lookup
   */
  async _cacheUserAlerts(user) {
    try {
      const alertsData = user.alerts
        .filter(a => a.isActive)
        .map(alert => ({
          id: alert._id.toString(),
          tokenAddress: alert.tokenAddress,
          tokenSymbol: alert.tokenSymbol,
          threshold: alert.threshold,
          chain: alert.chain,
          alertType: alert.alertType,
          targetWallet: alert.targetWallet
        }));

      await redisManager.hset(
        REDIS_KEYS.USER_ALERTS,
        user.telegramId.toString(),
        JSON.stringify(alertsData)
      );

      // Add to active subscriptions set
      await redisManager.sadd?.(REDIS_KEYS.ACTIVE_SUBSCRIPTIONS, user.telegramId.toString());

    } catch (error) {
      logger.error({
        error: error.message,
        telegramId: user.telegramId
      }, 'Failed to cache user alerts');
    }
  }

  /**
   * Remove user alerts from Redis cache
   */
  async clearUserAlertsCache(telegramId) {
    try {
      await redisManager.hdel(REDIS_KEYS.USER_ALERTS, telegramId.toString());
    } catch (error) {
      logger.error({
        error: error.message,
        telegramId
      }, 'Failed to clear user alerts cache');
    }
  }

  /**
   * Validate alert data
   */
  _validateAlertData(data) {
    if (!data.tokenSymbol || typeof data.tokenSymbol !== 'string') {
      throw new Error('tokenSymbol is required');
    }

    if (!data.threshold) {
      throw new Error('threshold is required');
    }

    if (!data.chain) {
      throw new Error('chain is required');
    }

    // Validate threshold format (should be a string number in wei)
    const thresholdStr = data.threshold.toString();
    if (!/^\d+$/.test(thresholdStr) && !/^0x[a-fA-F0-9]+$/.test(thresholdStr)) {
      throw new Error('Invalid threshold format');
    }

    // Validate token address if provided
    if (data.tokenAddress && !this._isValidAddress(data.tokenAddress)) {
      throw new Error('Invalid token address');
    }

    // Validate target wallet if provided
    if (data.targetWallet && !this._isValidAddress(data.targetWallet)) {
      throw new Error('Invalid target wallet address');
    }
  }

  /**
   * Validate Ethereum address
   */
  _isValidAddress(address) {
    return /^0x[a-fA-F0-9]{40}$/.test(address);
  }
}

export default new UserService();
