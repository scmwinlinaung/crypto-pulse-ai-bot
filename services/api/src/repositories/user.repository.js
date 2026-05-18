/**
 * User Repository
 * Data access layer for User operations
 */

import User from '../models/User.model.js';

class UserRepository {
  /**
   * Find user by Telegram ID
   */
  async findByTelegramId(telegramId) {
    return await User.findOne({ telegramId, isActive: true });
  }

  /**
   * Find user by wallet address
   */
  async findByWalletAddress(walletAddress) {
    return await User.findOne({ walletAddress: walletAddress.toLowerCase(), isActive: true });
  }

  /**
   * Create or update user from Telegram data
   */
  async findOrCreate(telegramData) {
    return await User.findOrCreate(telegramData);
  }

  /**
   * Get user with populated alerts
   */
  async getUserWithAlerts(telegramId) {
    return await User.findOne({ telegramId, isActive: true });
  }

  /**
   * Add an alert to user's alerts array
   */
  async addAlert(telegramId, alertData) {
    const user = await this.findByTelegramId(telegramId);
    if (!user) {
      throw new Error('User not found');
    }

    // Check if user can add more alerts
    if (!user.canAddAlert()) {
      throw new Error(`Maximum alert limit reached for ${user.premiumTier} tier`);
    }

    user.alerts.push(alertData);
    await user.save();

    return user.alerts[user.alerts.length - 1];
  }

  /**
   * Remove an alert
   */
  async removeAlert(telegramId, alertId) {
    const user = await this.findByTelegramId(telegramId);
    if (!user) {
      throw new Error('User not found');
    }

    const alert = user.alerts.id(alertId);
    if (!alert) {
      throw new Error('Alert not found');
    }

    alert.delete();
    await user.save();

    return alert;
  }

  /**
   * Update an alert
   */
  async updateAlert(telegramId, alertId, updates) {
    const user = await this.findByTelegramId(telegramId);
    if (!user) {
      throw new Error('User not found');
    }

    const alert = user.alerts.id(alertId);
    if (!alert) {
      throw new Error('Alert not found');
    }

    Object.assign(alert, updates);
    await user.save();

    return alert;
  }

  /**
   * Toggle alert active status
   */
  async toggleAlert(telegramId, alertId) {
    const user = await this.findByTelegramId(telegramId);
    if (!user) {
      throw new Error('User not found');
    }

    const alert = user.alerts.id(alertId);
    if (!alert) {
      throw new Error('Alert not found');
    }

    alert.isActive = !alert.isActive;
    await user.save();

    return alert;
  }

  /**
   * Increment alert trigger count
   */
  async incrementAlertTrigger(telegramId, alertId) {
    const user = await this.findByTelegramId(telegramId);
    if (!user) return null;

    const alert = user.alerts.id(alertId);
    if (!alert) return null;

    alert.triggerCount += 1;
    alert.lastTriggeredAt = new Date();
    await user.save();

    return alert;
  }

  /**
   * Update user's wallet address
   */
  async updateWalletAddress(telegramId, walletAddress) {
    const user = await this.findByTelegramId(telegramId);
    if (!user) {
      throw new Error('User not found');
    }

    user.walletAddress = walletAddress.toLowerCase();
    await user.save();

    return user;
  }

  /**
   * Update user's premium tier
   */
  async updatePremiumTier(telegramId, tier, expiresAt = null) {
    const user = await this.findByTelegramId(telegramId);
    if (!user) {
      throw new Error('User not found');
    }

    user.premiumTier = tier;
    if (expiresAt) {
      user.premiumExpiresAt = expiresAt;
    }

    await user.save();

    return user;
  }

  /**
   * Update user preferences
   */
  async updatePreferences(telegramId, preferences) {
    const user = await this.findByTelegramId(telegramId);
    if (!user) {
      throw new Error('User not found');
    }

    Object.assign(user.preferences, preferences);
    await user.save();

    return user;
  }

  /**
   * Get all users with active alerts for a specific token/chain
   * Used for alert matching
   */
  async findActiveAlertsForToken(tokenAddress, chain) {
    return await User.find({
      isActive: true,
      'alerts.isActive': true,
      'alerts.chain': chain,
      $or: [
        { 'alerts.tokenAddress': tokenAddress?.toLowerCase() || null },
        { 'alerts.tokenAddress': null } // Native token alerts
      ]
    }).select('telegramId alerts botState');
  }

  /**
   * Get all users with active alerts
   * Used for whale alert matching
   */
  async getAllUsersWithAlerts() {
    return await User.find({
      isActive: true,
      'alerts.0': { $exists: true } // Has at least one alert
    }).select('telegramId alerts premiumTier');
  }

  /**
   * Get all active users (for stats)
   */
  async getActiveUsersCount() {
    return await User.countDocuments({ isActive: true });
  }

  /**
   * Get users with premium tier
   */
  async getPremiumUsers() {
    return await User.find({
      isActive: true,
      premiumTier: { $in: ['basic', 'pro', 'enterprise'] }
    });
  }

  /**
   * Update user's subscription payment status
   */
  async updateSubscription(telegramId, subscriptionData) {
    const user = await this.findByTelegramId(telegramId);
    if (!user) {
      throw new Error('User not found');
    }

    user.subscription = {
      isActive: subscriptionData.isActive || false,
      paidUntil: subscriptionData.paidUntil || null,
      paymentMethod: subscriptionData.paymentMethod || null,
      paymentId: subscriptionData.paymentId || null,
      amount: subscriptionData.amount || 0,
      currency: subscriptionData.currency || 'USD'
    };

    // Update tier if provided
    if (subscriptionData.tier) {
      user.premiumTier = subscriptionData.tier;
      if (subscriptionData.paidUntil) {
        user.premiumExpiresAt = subscriptionData.paidUntil;
      }
    }

    await user.save();
    return user;
  }

  /**
   * Check if user has active subscription for current month
   */
  async hasActiveSubscription(telegramId) {
    const user = await this.findByTelegramId(telegramId);
    if (!user || !user.subscription) return false;

    if (!user.subscription.isActive) return false;

    // Check if subscription has expired
    if (user.subscription.paidUntil && new Date(user.subscription.paidUntil) < new Date()) {
      return false;
    }

    return true;
  }

  /**
   * Ban a user
   */
  async banUser(telegramId, reason = '') {
    const user = await this.findByTelegramId(telegramId);
    if (!user) {
      throw new Error('User not found');
    }

    user.isBanned = true;
    user.banReason = reason;
    user.isActive = false;

    await user.save();

    return user;
  }

  /**
   * Unban a user
   */
  async unbanUser(telegramId) {
    const user = await User.findOne({ telegramId, isBanned: true });
    if (!user) {
      throw new Error('User not found or not banned');
    }

    user.isBanned = false;
    user.banReason = null;
    user.isActive = true;

    await user.save();

    return user;
  }
}

export default new UserRepository();
