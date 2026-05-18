/**
 * User Model - Mongoose Schema
 * Stores user data including Telegram ID, wallet addresses, premium tier, and alert configurations
 */

import mongoose from 'mongoose';
import { PREMIUM_TIERS, CHAINS } from '../../../../shared/constants/index.js';

const alertSchema = new mongoose.Schema({
  // Token contract address (null for native token)
  tokenAddress: {
    type: String,
    default: null
  },
  // Token symbol for display
  tokenSymbol: {
    type: String,
    required: true
  },
  // Threshold amount in wei (smallest unit)
  threshold: {
    type: String,
    required: true
  },
  // Blockchain network
  chain: {
    type: String,
    enum: Object.values(CHAINS),
    required: true
  },
  // Whether the alert is active
  isActive: {
    type: Boolean,
    default: true
  },
  // Alert type: whale_transfer, token_price, wallet_activity
  alertType: {
    type: String,
    enum: ['whale_transfer', 'token_price', 'wallet_activity'],
    default: 'whale_transfer'
  },
  // Specific wallet to monitor (null for any whale)
  targetWallet: {
    type: String,
    default: null
  },
  // Notification preferences
  notifications: {
    enabled: { type: Boolean, default: true },
    silent: { type: Boolean, default: false }
  },
  // Last triggered timestamp
  lastTriggeredAt: {
    type: Date,
    default: null
  },
  // Statistics
  triggerCount: {
    type: Number,
    default: 0
  }
}, {
  _id: true,
  timestamps: true
});

// Index for efficient alert lookups
alertSchema.index({ tokenAddress: 1, chain: 1, isActive: 1 });

const userSchema = new mongoose.Schema({
  // Unique Telegram User ID
  telegramId: {
    type: Number,
    required: true,
    unique: true,
    index: true
  },
  // Telegram username/handle
  username: {
    type: String,
    sparse: true
  },
  // User's display name
  firstName: {
    type: String,
    default: ''
  },
  lastName: {
    type: String,
    default: ''
  },
  // User's wallet address (for connecting their own wallet)
  walletAddress: {
    type: String,
    sparse: true,
    validate: {
      validator: function(v) {
        return !v || /^0x[a-fA-F0-9]{40}$/.test(v);
      },
      message: 'Invalid Ethereum address format'
    }
  },
  // Premium tier: free, basic, pro, enterprise
  premiumTier: {
    type: String,
    enum: Object.values(PREMIUM_TIERS),
    default: PREMIUM_TIERS.FREE
  },
  // Premium expiration date
  premiumExpiresAt: {
    type: Date,
    default: null
  },
  // Payment tracking
  subscription: {
    isActive: { type: Boolean, default: false },
    paidUntil: { type: Date, default: null },
    paymentMethod: { type: String, default: null }, // 'stripe', 'crypto', etc.
    paymentId: { type: String, default: null },
    amount: { type: Number, default: 0 }, // in cents
    currency: { type: String, default: 'USD' }
  },
  // Array of configured alerts
  alerts: {
    type: [alertSchema],
    default: []
  },
  // User preferences
  preferences: {
    // Default chains to display
    defaultChains: {
      type: [String],
      enum: Object.values(CHAINS),
      default: [CHAINS.ETHEREUM]
    },
    // Currency for displaying values
    currency: {
      type: String,
      enum: ['USD', 'EUR', 'GBP'],
      default: 'USD'
    },
    // Timezone
    timezone: {
      type: String,
      default: 'UTC'
    },
    // Language
    language: {
      type: String,
      default: 'en'
    }
  },
  // Bot state
  botState: {
    // Last interaction
    lastInteractionAt: {
      type: Date,
      default: Date.now
    },
    // Current command flow state
    currentFlow: {
      type: String,
      default: null
    },
    // Temporary data for ongoing flows
    tempData: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    }
  },
  // Account status
  isActive: {
    type: Boolean,
    default: true
  },
  // Is banned
  isBanned: {
    type: Boolean,
    default: false
  },
  // Ban reason
  banReason: {
    type: String,
    default: null
  }
}, {
  timestamps: true,
  // Optimize for queries
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes for common queries
userSchema.index({ telegramId: 1, isActive: 1 });
userSchema.index({ walletAddress: 1 });
userSchema.index({ premiumTier: 1, isActive: 1 });
userSchema.index({ createdAt: -1 });

// Virtual for checking if user has premium
userSchema.virtual('isPremium').get(function() {
  return this.premiumTier !== PREMIUM_TIERS.FREE &&
    (!this.premiumExpiresAt || this.premiumExpiresAt > new Date());
});

// Virtual for total active alerts
userSchema.virtual('activeAlertsCount').get(function() {
  return this.alerts.filter(a => a.isActive).length;
});

// Virtual for checking if user has active subscription
userSchema.virtual('hasActiveSubscription').get(function() {
  if (!this.subscription || !this.subscription.isActive) return false;
  if (this.subscription.paidUntil && new Date() > this.subscription.paidUntil) return false;
  return true;
});

// Method to check if user can add more alerts
userSchema.methods.canAddAlert = function() {
  const tierLimits = {
    [PREMIUM_TIERS.FREE]: 3, // 3 alerts per month
    [PREMIUM_TIERS.BASIC]: 10, // 10 alerts per month
    [PREMIUM_TIERS.PRO]: 50, // 50 alerts per month
    [PREMIUM_TIERS.ENTERPRISE]: -1 // unlimited
  };

  const maxAlerts = tierLimits[this.premiumTier] || 3;
  if (maxAlerts === -1) return true;

  // Check monthly limit for all tiers
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  // Count alerts created this month
  const alertsThisMonth = this.alerts.filter(alert => {
    const createdAt = alert.createdAt || new Date();
    return createdAt >= startOfMonth;
  }).length;

  return alertsThisMonth < maxAlerts;
};

// Method to add an alert
userSchema.methods.addAlert = function(alertData) {
  if (!this.canAddAlert()) {
    throw new Error(`Maximum alert limit reached for ${this.premiumTier} tier`);
  }

  this.alerts.push(alertData);
  return this.save();
};

// Method to remove an alert
userSchema.methods.removeAlert = function(alertId) {
  this.alerts = this.alerts.filter(alert => alert._id.toString() !== alertId.toString());
  return this.save();
};

// Method to update an alert
userSchema.methods.updateAlert = function(alertId, updates) {
  const alert = this.alerts.id(alertId);
  if (!alert) {
    throw new Error('Alert not found');
  }

  Object.assign(alert, updates);
  return this.save();
};

// Static method to find or create user
userSchema.statics.findOrCreate = async function(telegramData) {
  let user = await this.findOne({ telegramId: telegramData.id });

  if (!user) {
    user = await this.create({
      telegramId: telegramData.id,
      username: telegramData.username,
      firstName: telegramData.first_name || '',
      lastName: telegramData.last_name || ''
    });
  }

  return user;
};

// Pre-save middleware to update lastInteraction
userSchema.pre('save', function(next) {
  if (this.isModified('botState.tempData') || this.isModified('alerts')) {
    this.botState.lastInteractionAt = new Date();
  }
  next();
});

const User = mongoose.model('User', userSchema);

export default User;
