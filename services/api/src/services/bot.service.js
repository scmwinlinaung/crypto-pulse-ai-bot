/**
 * Telegram Bot Service
 * Handles bot commands and Redis alert subscription for broadcasting to users
 *
 * Features:
 * - User registration and management
 * - Alert creation via bot commands
 * - Whale alert broadcasting from Redis pub/sub
 * - Mini App deep linking
 */

import { Telegraf } from 'telegraf';
import userRepository from '../repositories/user.repository.js';
import redisManager from '../config/redis.js';
import { CHAINS, PREMIUM_TIERS, REDIS_CHANNELS, REDIS_KEYS } from '../../../../shared/constants/index.js';
import { formatWalletAddress } from '../../../../shared/utils/walletLabels.js';
import pino from 'pino';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: process.env.NODE_ENV === 'development' ? {
    target: 'pino-pretty',
    options: { colorize: true }
  } : undefined
});

class BotService {
  constructor() {
    this.bot = null;
    this.isStarted = false;
  }

  /**
   * Initialize the bot
   */
  async init(redisManager) {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;

    if (!botToken) {
      throw new Error('TELEGRAM_BOT_TOKEN not configured');
    }

    this.bot = new Telegraf(botToken, {
      telegram: {
        agent: null // Use default agent
      }
    });

    this.redisManager = redisManager;

    // Set up bot handlers
    this._setupHandlers();

    logger.info('Telegram Bot initialized');
  }

  /**
   * Set up bot command and callback handlers
   */
  _setupHandlers() {
    // Start command
    this.bot.start(async (ctx) => {
      const telegramUser = ctx.from;

      try {
        // Create or update user
        const user = await userRepository.findOrCreate({
          id: telegramUser.id,
          username: telegramUser.username,
          first_name: telegramUser.first_name,
          last_name: telegramUser.last_name
        });

        // Send comprehensive welcome message
        const tierBenefits = this._getTierBenefits(user.premiumTier);

        let message =
          `👋 *Welcome to CryptoPulse, ${user.firstName || 'Trader'}!*\n\n` +
          `🐋 *What We Do:*\n` +
          `We monitor blockchain mempools 24/7 and alert you when whales make large moves.\n\n` +
          `✨ *You'll get alerts like:*\n` +
          `🚨 WHALE ALERT!\n` +
          `💰 500 ETH ($1.2M)\n` +
          `⛓️ Ethereum\n` +
          `👤 From: 0x742d...Cc66\n` +
          `📤 To: Binance\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
          `📊 *Your Current Tier: ${user.premiumTier.toUpperCase()}*\n\n` +
          tierBenefits +
          `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
          `💎 *Pricing Plans:*\n\n` +
          `🆓 *FREE* - $0/month\n` +
          `   • 3 alerts per month\n` +
          `   • Ethereum only\n\n` +
          `⭐ *BASIC* - $5/month\n` +
          `   • 10 alerts per month\n` +
          `   • Ethereum + Base\n\n` +
          `💎 *PRO* - $15/month\n` +
          `   • 50 alerts per month\n` +
          `   • All 7 chains (EVM + Solana)\n\n` +
          `🏆 *ENTERPRISE* - Custom\n` +
          `   • Unlimited alerts\n` +
          `   • All chains + priority support\n\n` +
          `💡 *Upgrade:* Contact @support\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
          `🎯 *How It Works:*\n` +
          `1. We monitor mempools automatically\n` +
          `2. Large transactions detected (${this._getThresholdsForUser(user.premiumTier)})\n` +
          `3. You get instant Telegram notifications\n` +
          `4. No setup required - just wait for alerts!\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
          `⚙️ *Managing Your Alerts:*\n` +
          `Use /alerts to view all your alerts with action buttons:\n` +
          `• 🔘 Toggle - Enable/disable an alert\n` +
          `• ✏️ Edit - Change threshold or settings\n` +
          `• 🗑️ Delete - Remove an alert\n\n` +
          `*Ready to catch the whales?* 🐋`;

        // Build keyboard
        const inlineKeyboard = [
          [
            { text: '⚙️ My Alerts', callback_data: 'my_alerts' },
            { text: '➕ Create New Alert', callback_data: 'new_alert' }
          ],
          [
            { text: '📊 My Stats', callback_data: 'stats' },
            { text: '💎 Upgrade', callback_data: 'premium' }
          ],
          [
            { text: '❓ Help', callback_data: 'help' }
          ]
        ];

        await ctx.reply(message, {
          parse_mode: 'Markdown',
          reply_markup: { inline_keyboard: inlineKeyboard }
        });

        logger.info({ telegramId: user.telegramId }, 'User started bot');

      } catch (error) {
        logger.error({ error: error.message }, 'Error in start command');
        await ctx.reply('Sorry, an error occurred. Please try again.');
      }
    });

    // Cancel command
    this.bot.command('cancel', async (ctx) => {
      const telegramId = ctx.from.id;
      if (this.conversations.has(telegramId)) {
        this.conversations.delete(telegramId);
        await ctx.reply('❌ Operation cancelled.\n\nUse /newalert to create a new alert.');
      } else {
        await ctx.reply('No active operation to cancel.');
      }
    });

    // Linkwallet command
    this.bot.command('linkwallet', async (ctx) => {
      const telegramId = ctx.from.id;

      try {
        const user = await userRepository.findByTelegramId(telegramId);

        if (!user) {
          return ctx.reply('Please start the bot first with /start');
        }

        await this._startWalletLinkFlow(ctx, user);

      } catch (error) {
        logger.error({ error: error.message }, 'Error in linkwallet command');
        await ctx.reply('Sorry, an error occurred. Please try again.');
      }
    });

    // Help command
    this.bot.help(async (ctx) => {
      await ctx.reply(
        `🆘 *CryptoPulse Help*\n\n` +
        `🐋 *What is CryptoPulse?*\n` +
        `We monitor blockchain mempools 24/7 and send you instant alerts when whales make large transactions.\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `💎 *Pricing Plans:*\n\n` +
        `🆓 *FREE* - $0/month\n` +
        `   • 3 alerts per month\n` +
        `   • Ethereum only\n\n` +
        `⭐ *BASIC* - $5/month\n` +
        `   • 10 alerts per month\n` +
        `   • Ethereum + Base\n\n` +
        `💎 *PRO* - $15/month\n` +
        `   • 50 alerts per month\n` +
        `   • All 8 chains (BTC, ETH, Base, Polygon, Arbitrum, Optimism, Avalanche, Solana)\n\n` +
        `🏆 *ENTERPRISE* - Custom\n` +
        `   • Unlimited alerts\n` +
        `   • All chains + priority support\n\n` +
        `💡 *Upgrade:* Contact @support\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `🎛️ *Commands:*\n` +
        `/start - Start the bot\n` +
        `/alerts - View and manage your alerts\n` +
        `/newalert - Create a custom alert\n` +
        `/wallet - Link your own wallet\n` +
        `/premium - View upgrade options\n` +
        `/stats - View your statistics\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `⚙️ *Managing Your Alerts:*\n` +
        `Use /alerts to see all your alerts with action buttons:\n` +
        `• 🔘 Toggle - Enable/disable an alert\n` +
        `• ✏️ Edit - Change threshold or settings\n` +
        `• 🗑️ Delete - Remove an alert\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `🔥 *Features:*\n` +
        `✅ Automatic whale detection (no setup!)\n` +
        `✅ Real-time mempool monitoring\n` +
        `✅ 8 chains supported (BTC + EVM + Solana)\n` +
        `✅ Custom wallet tracking (premium tiers)\n` +
        `✅ Instant Telegram notifications\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `💡 *Example Alert You'll Receive:*\n` +
        `🚨 WHALE ALERT!\n` +
        `💰 1,000 ETH ($2.4M)\n` +
        `⛓️ Ethereum\n` +
        `👤 From: 0x742d...Cc66\n` +
        `📤 To: Coinbase\n\n` +
        `Need help? Contact @support`,
        { parse_mode: 'Markdown' }
      );
    });

    // Alerts command
    this.bot.command('alerts', async (ctx) => {
      const telegramId = ctx.from.id;

      try {
        const user = await userRepository.findByTelegramId(telegramId);

        if (!user) {
          return ctx.reply('Please start the bot first with /start');
        }

        if (user.alerts.length === 0) {
          return ctx.reply(
            '⚠️ *You have not created any alerts yet*\n\n' +
            'Click the "➕ Create New Alert" button below or use /newalert to create your first alert.',
            { parse_mode: 'Markdown' }
          );
        }

        // Calculate monthly usage for all tiers
        const tierLimits = {
          free: 3,
          basic: 10,
          pro: 50,
          enterprise: -1
        };
        const maxAlerts = tierLimits[user.premiumTier] || 3;

        let monthlyInfo = '';
        if (maxAlerts !== -1) {
          const now = new Date();
          const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
          const alertsThisMonth = user.alerts.filter(alert => {
            const createdAt = alert.createdAt || new Date();
            return createdAt >= startOfMonth;
          }).length;

          monthlyInfo = `\n📊 *This month:* ${alertsThisMonth}/${maxAlerts} alerts created`;
        }

        let message = `🔔 *Your Alerts* (${user.activeAlertsCount} active)${monthlyInfo}\n\n`;

        user.alerts.forEach((alert, index) => {
          const status = alert.isActive ? '✅' : '❌';
          const chainEmoji = this._getChainEmoji(alert.chain);
          message += `${status} ${chainEmoji} ${alert.tokenSymbol}\n` +
            `   └ Chain: ${alert.chain}\n` +
            `   └ Threshold: ${alert.threshold}\n\n`;
        });

        // Send the summary message with an inline keyboard
        const inlineKeyboard = [];

        // Add alert action buttons
        user.alerts.forEach((alert) => {
          const alertId = alert._id.toString();
          const status = alert.isActive ? '🔴' : '🟢'; // Red for disable, Green for enable
          const statusText = alert.isActive ? 'Disable' : 'Enable';
          inlineKeyboard.push([
            { text: `${status} ${statusText} ${alert.tokenSymbol}`, callback_data: `alert_toggle_${alertId}` }
          ]);
        });

        // Add general action buttons at the bottom
        inlineKeyboard.push([{ text: '➕ Create New Alert', callback_data: 'new_alert' }]);
        inlineKeyboard.push([{ text: '🔙 Back to Menu', callback_data: 'help' }]);

        await ctx.reply(message, {
          parse_mode: 'Markdown',
          reply_markup: { inline_keyboard: inlineKeyboard }
        });

      } catch (error) {
        logger.error({ error: error.message }, 'Error in alerts command');
      }
    });

    // New alert command - start conversation flow
    this.bot.command('newalert', async (ctx) => {
      const telegramId = ctx.from.id;

      try {
        const user = await userRepository.findByTelegramId(telegramId);

        if (!user) {
          return ctx.reply('Please start the bot first with /start');
        }

        // Check if user can add more alerts
        if (!user.canAddAlert()) {
          const tierLimits = {
            free: 3,
            basic: 10,
            pro: 50,
            enterprise: -1
          };
          const maxAlerts = tierLimits[user.premiumTier] || 3;

          if (maxAlerts !== -1) {
            const now = new Date();
            const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
            const alertsThisMonth = user.alerts.filter(alert => {
              const createdAt = alert.createdAt || new Date();
              return createdAt >= startOfMonth;
            }).length;

            return ctx.reply(
              `⚠️ *Monthly Alert Limit Reached*\n\n` +
              `You have created ${alertsThisMonth}/${maxAlerts} alerts this month.\n\n` +
              `Your ${user.premiumTier.toUpperCase()} tier allows ${maxAlerts} alerts per month. The limit resets on the 1st of next month.\n\n` +
              `Upgrade to /premium to create more alerts.`,
              { parse_mode: 'Markdown' }
            );
          }
        }

        // Start the alert creation flow
        await this._startAlertCreationFlow(ctx, user);

      } catch (error) {
        logger.error({ error: error.message }, 'Error in newalert command');
        await ctx.reply('Sorry, an error occurred. Please try again.');
      }
    });

    // Wallet command
    this.bot.command('wallet', async (ctx) => {
      const telegramId = ctx.from.id;

      try {
        const user = await userRepository.findByTelegramId(telegramId);

        if (!user) {
          return ctx.reply('Please start the bot first with /start');
        }

        if (user.walletAddress) {
          await ctx.reply(
            `💼 Your linked wallet:\n\n` +
            `\`${user.walletAddress}\`\n\n` +
            `To change your wallet, use /linkwallet`,
            { parse_mode: 'Markdown' }
          );
        } else {
          await this._startWalletLinkFlow(ctx, user);
        }

      } catch (error) {
        logger.error({ error: error.message }, 'Error in wallet command');
      }
    });

    // Upgrade command
    this.bot.command('upgrade', async (ctx) => {
      const telegramId = ctx.from.id;

      try {
        const user = await userRepository.findByTelegramId(telegramId);

        if (!user) {
          return ctx.reply('Please start the bot first with /start');
        }

        const tierInfo = this._getTierInfo(user.premiumTier);

        const message =
          `⭐ *Upgrade Your Plan*\n\n` +
          `Your current tier: *${user.premiumTier.toUpperCase()}*\n` +
          `Active alerts: ${user.activeAlertsCount}/${tierInfo.maxAlerts === -1 ? '∞' : tierInfo.maxAlerts}\n\n` +
          `*Available Plans:*\n\n` +
          `🆓 *FREE* - $0/month\n` +
          `   • 3 alerts per month\n` +
          `   • Ethereum only\n` +
          `   • Click /upgrade_free to select\n\n` +
          `⭐ *BASIC* - $5/month\n` +
          `   • 10 alerts per month\n` +
          `   • Ethereum + Base\n` +
          `   • Click /upgrade_basic to select\n\n` +
          `💎 *PRO* - $15/month\n` +
          `   • 50 alerts per month\n` +
          `   • All 7 chains (ETH, Base, Polygon, Arbitrum, Optimism, Avalanche, Solana)\n` +
          `   • Click /upgrade_pro to select\n\n` +
          `🏆 *ENTERPRISE* - Custom\n` +
          `   • Unlimited alerts\n` +
          `   • All chains + priority support\n` +
          `   • Contact @support\n\n` +
          `💡 *To upgrade:* Click the command for your desired plan above.`;

        await ctx.reply(message, {
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [
              [{ text: '⭐ Basic ($5/mo)', callback_data: 'upgrade_basic' }],
              [{ text: '💎 Pro ($15/mo)', callback_data: 'upgrade_pro' }],
              [{ text: '🔙 Back', callback_data: 'help' }]
            ]
          }
        });

      } catch (error) {
        logger.error({ error: error.message }, 'Error in upgrade command');
      }
    });

    // Upgrade commands for each tier
    this.bot.command('upgrade_free', async (ctx) => {
      const telegramId = ctx.from.id;
      try {
        await userRepository.updatePremiumTier(telegramId, 'free');
        await ctx.reply('✅ Downgraded to FREE tier.\n\nSend /start to see your updated benefits.');
      } catch (error) {
        await ctx.reply('Sorry, an error occurred.');
      }
    });

    this.bot.command('upgrade_basic', async (ctx) => {
      const telegramId = ctx.from.id;
      try {
        // Check if user has active subscription
        const hasActiveSub = await userRepository.hasActiveSubscription(telegramId);

        if (!hasActiveSub) {
          return ctx.reply(
            `⚠️ *Payment Required*\n\n` +
            `To upgrade to BASIC tier ($5/month), you need an active subscription.\n\n` +
            `*Payment Options:*\n` +
            `1. Crypto payment (ETH, USDT, USDC)\n` +
            `2. Stripe (credit card)\n\n` +
            `Contact @support to complete payment.\n\n` +
            `After payment, your tier will be automatically activated.`,
            { parse_mode: 'Markdown' }
          );
        }

        await userRepository.updatePremiumTier(telegramId, 'basic');
        await ctx.reply('✅ Upgraded to BASIC tier!\n\nSend /start to see your updated benefits.');
      } catch (error) {
        await ctx.reply('Sorry, an error occurred.');
      }
    });

    this.bot.command('upgrade_pro', async (ctx) => {
      const telegramId = ctx.from.id;
      try {
        // Check if user has active subscription
        const hasActiveSub = await userRepository.hasActiveSubscription(telegramId);

        if (!hasActiveSub) {
          return ctx.reply(
            `⚠️ *Payment Required*\n\n` +
            `To upgrade to PRO tier ($15/month), you need an active subscription.\n\n` +
            `*Payment Options:*\n` +
            `1. Crypto payment (ETH, USDT, USDC)\n` +
            `2. Stripe (credit card)\n\n` +
            `Contact @support to complete payment.\n\n` +
            `After payment, your tier will be automatically activated.`,
            { parse_mode: 'Markdown' }
          );
        }

        await userRepository.updatePremiumTier(telegramId, 'pro');
        await ctx.reply('✅ Upgraded to PRO tier!\n\nSend /start to see your updated benefits.');
      } catch (error) {
        await ctx.reply('Sorry, an error occurred.');
      }
    });

    // Admin command to set subscription status (for demo/testing)
    this.bot.command('setsub', async (ctx) => {
      const telegramId = ctx.from.id;

      // Simple admin check - in production, use proper admin middleware
      const ADMIN_IDS = (process.env.ADMIN_IDS || '').split(',').map(id => parseInt(id.trim()));

      if (ADMIN_IDS.length > 0 && !ADMIN_IDS.includes(telegramId)) {
        return ctx.reply('⛔ Admin only command');
      }

      try {
        // Usage: /setsub basic 30 (tier, days)
        const args = ctx.message.text.split(' ');
        const tier = args[1] || 'basic';
        const days = parseInt(args[2]) || 30;

        const paidUntil = new Date();
        paidUntil.setDate(paidUntil.getDate() + days);

        await userRepository.updateSubscription(telegramId, {
          tier: tier,
          isActive: true,
          paidUntil: paidUntil,
          paymentMethod: 'admin'
        });

        await ctx.reply(
          `✅ Subscription set!\n\n` +
          `Tier: ${tier.toUpperCase()}\n` +
          `Valid until: ${paidUntil.toLocaleDateString()}\n` +
          `Days: ${days}`
        );
      } catch (error) {
        await ctx.reply('Usage: /setsub [tier] [days]\nExample: /setsub basic 30');
      }
    });

    // Premium command (legacy - redirects to upgrade)
    this.bot.command('premium', async (ctx) => {
      const telegramId = ctx.from.id;

      try {
        const user = await userRepository.findByTelegramId(telegramId);

        if (!user) {
          return ctx.reply('Please start the bot first with /start');
        }

        const tierInfo = this._getTierInfo(user.premiumTier);

        const message =
          `⭐ *Premium Plans*\n\n` +
          `Your current tier: *${user.premiumTier.toUpperCase()}*\n` +
          `Active alerts: ${user.activeAlertsCount}/${tierInfo.maxAlerts === -1 ? '∞' : tierInfo.maxAlerts}\n\n` +
          `*Available Tiers:*\n\n` +
          `🆓 FREE\n` +
          `   • 3 alerts per month\n` +
          `   • Ethereum only\n\n` +
          `⭐ BASIC ($5/month)\n` +
          `   • 10 alerts\n` +
          `   • Ethereum + Base\n\n` +
          `💎 PRO ($15/month)\n` +
          `   • 50 alerts\n` +
          `   • All chains\n\n` +
          `🏆 ENTERPRISE\n` +
          `   • Unlimited alerts\n` +
          `   • All chains + priority support\n\n` +
          `💡 *To Upgrade:* Contact @support`;

        await ctx.reply(message, {
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [
              [{ text: '❓ Help', callback_data: 'help' }],
              [{ text: '📊 My Stats', callback_data: 'stats' }]
            ]
          }
        });

      } catch (error) {
        logger.error({ error: error.message }, 'Error in premium command');
      }
    });

    // Stats command
    this.bot.command('stats', async (ctx) => {
      const telegramId = ctx.from.id;

      try {
        const user = await userRepository.findByTelegramId(telegramId);

        if (!user) {
          return ctx.reply('Please start the bot first with /start');
        }

        let totalTriggers = 0;
        user.alerts.forEach(alert => {
          totalTriggers += alert.triggerCount || 0;
        });

        await ctx.reply(
          `📊 *Your Statistics*\n\n` +
          `Member since: ${user.createdAt.toLocaleDateString()}\n` +
          `Active alerts: ${user.activeAlertsCount}\n` +
          `Total alerts triggered: ${totalTriggers}\n` +
          `Premium tier: ${user.premiumTier.toUpperCase()}\n` +
          `Wallet linked: ${user.walletAddress ? '✅' : '❌'}`,
          { parse_mode: 'Markdown' }
        );

      } catch (error) {
        logger.error({ error: error.message }, 'Error in stats command');
      }
    });

    // Callback query handler
    this.bot.on('callback_query', async (ctx) => {
      const callbackData = ctx.callbackQuery.data;
      const telegramId = ctx.from.id;

      try {
        switch (callbackData) {
          case 'my_alerts':
            // Trigger alerts command
            ctx.answerCbQuery();
            await ctx.deleteMessage();
            await this._handleAlertsCommand(telegramId);
            break;

          case 'new_alert':
            ctx.answerCbQuery();
            await ctx.deleteMessage();
            {
              const user = await userRepository.findByTelegramId(telegramId);
              if (!user) {
                await this.bot.telegram.sendMessage(telegramId, 'Please start the bot first with /start');
              } else {
                // Check if user can add more alerts
                if (!user.canAddAlert()) {
                  const tierLimits = {
                    free: 3,
                    basic: 10,
                    pro: 50,
                    enterprise: -1
                  };
                  const maxAlerts = tierLimits[user.premiumTier] || 3;

                  if (maxAlerts !== -1) {
                    const now = new Date();
                    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
                    const alertsThisMonth = user.alerts.filter(alert => {
                      const createdAt = alert.createdAt || new Date();
                      return createdAt >= startOfMonth;
                    }).length;

                    await this.bot.telegram.sendMessage(
                      telegramId,
                      `⚠️ *Monthly Alert Limit Reached*\n\n` +
                      `You have created ${alertsThisMonth}/${maxAlerts} alerts this month.\n\n` +
                      `Your ${user.premiumTier.toUpperCase()} tier allows ${maxAlerts} alerts per month. The limit resets on the 1st of next month.\n\n` +
                      `Upgrade to /premium to create more alerts.`,
                      { parse_mode: 'Markdown' }
                    );
                  }
                } else {
                  await this._startAlertCreationFlowCtx(this.bot.telegram, telegramId, user);
                }
              }
            }
            break;

          case 'link_wallet':
            ctx.answerCbQuery();
            await ctx.deleteMessage();
            {
              const user = await userRepository.findByTelegramId(telegramId);
              if (!user) {
                await this.bot.telegram.sendMessage(telegramId, 'Please start the bot first with /start');
              } else if (user.walletAddress) {
                await this.bot.telegram.sendMessage(
                  telegramId,
                  `💼 Your linked wallet:\n\n\`${user.walletAddress}\`\n\nTo change, use /linkwallet`,
                  { parse_mode: 'Markdown' }
                );
              } else {
                await this._startWalletLinkFlowCtx(this.bot.telegram, telegramId, user);
              }
            }
            break;

          case 'stats':
            ctx.answerCbQuery();
            await ctx.deleteMessage();
            await this._handleStatsCommand(telegramId);
            break;

          case 'help':
            ctx.answerCbQuery();
            await ctx.deleteMessage();
            await this._handleHelpCommand(telegramId);
            break;

          case 'premium':
            ctx.answerCbQuery();
            await ctx.deleteMessage();
            await this._handleUpgradeCommand(telegramId);
            break;

          case 'upgrade_basic':
            ctx.answerCbQuery();
            await ctx.deleteMessage();
            await this._handleUpgradeBasic(telegramId);
            break;

          case 'upgrade_pro':
            ctx.answerCbQuery();
            await ctx.deleteMessage();
            await this._handleUpgradePro(telegramId);
            break;

          // Alert management callbacks
          default:
            // Handle alert toggle
            if (callbackData.startsWith('alert_toggle_')) {
              const alertId = callbackData.replace('alert_toggle_', '');
              await this._handleAlertToggle(ctx, telegramId, alertId);
            }
            // Handle alert edit
            else if (callbackData.startsWith('alert_edit_')) {
              const alertId = callbackData.replace('alert_edit_', '');
              await this._handleAlertEdit(ctx, telegramId, alertId);
            }
            // Handle alert delete
            else if (callbackData.startsWith('alert_delete_')) {
              const alertId = callbackData.replace('alert_delete_', '');
              await this._handleAlertDelete(ctx, telegramId, alertId);
            }
            // Handle alert delete confirm
            else if (callbackData.startsWith('alert_delete_confirm_')) {
              const alertId = callbackData.replace('alert_delete_confirm_', '');
              await this._handleAlertDeleteConfirm(ctx, telegramId, alertId);
            }
            else {
              ctx.answerCbQuery('Unknown action');
            }
        }

      } catch (error) {
        logger.error({ error: error.message, callbackData }, 'Error in callback query');
      }
    });

    logger.info('Bot handlers registered');

    // Set up conversation listener for alert creation and wallet linking
    this._setupConversationListener();
  }

  /**
   * Set up conversation listener for multi-step flows
   */
  _setupConversationListener() {
    // Store conversation state: telegramId -> { step, data }
    this.conversations = new Map();

    this.bot.on('text', async (ctx) => {
      const telegramId = ctx.from.id;
      const conversation = this.conversations.get(telegramId);

      if (!conversation) return; // Not in a conversation

      try {
        await this._handleConversationStep(ctx, conversation);
      } catch (error) {
        logger.error({ error: error.message, telegramId }, 'Error in conversation');
        this.conversations.delete(telegramId);
        await ctx.reply('Sorry, an error occurred. Please try again with /start.');
      }
    });
  }

  /**
   * Handle conversation steps
   */
  async _handleConversationStep(ctx, conversation) {
    const { step, data } = conversation;
    const userText = ctx.message.text.trim();

    switch (step) {
      case 'waiting_wallet':
        await this._handleWalletInput(ctx, userText, data);
        break;
      case 'waiting_chain':
        await this._handleChainInput(ctx, userText, data);
        break;
      case 'waiting_threshold':
        await this._handleThresholdInput(ctx, userText, data);
        break;
      case 'waiting_multi_threshold':
        await this._handleMultiThresholdInput(ctx, userText, data);
        break;
      case 'waiting_multi_confirm':
        await this._handleMultiConfirmInput(ctx, userText, data);
        break;
      case 'waiting_token':
        await this._handleTokenInput(ctx, userText, data);
        break;
      case 'waiting_custom_token':
        await this._handleCustomTokenInput(ctx, userText, data);
        break;
      case 'waiting_confirm':
        await this._handleConfirmInput(ctx, userText, data);
        break;
      case 'waiting_edit_threshold':
        await this._handleEditThresholdInput(ctx, userText, data);
        break;
      default:
        this.conversations.delete(ctx.from.id);
    }
  }

  /**
   * Handle wallet address input
   */
  async _handleWalletInput(ctx, walletAddress, data) {
    const telegramId = ctx.from.id;

    // Validate wallet address (EVM or Solana)
    const isSolanaAddress = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(walletAddress);
    const isEvmAddress = /^0x[a-fA-F0-9]{40}$/.test(walletAddress);

    if (!isSolanaAddress && !isEvmAddress) {
      return ctx.reply(
        '❌ Invalid wallet address.\n\n' +
        'Please enter a valid address:\n' +
        '• EVM: starts with 0x and is 42 characters long\n' +
        '• Solana: base58 format (32-44 characters)\n\n' +
        'Or type /cancel to cancel.',
        { reply_markup: { force_reply: true } }
      );
    }

    // Save wallet address
    await userRepository.updateWalletAddress(telegramId, walletAddress);
    this.conversations.delete(telegramId);

    const addressType = isSolanaAddress ? 'Solana' : 'EVM';

    await ctx.reply(
      `✅ *Wallet Linked Successfully!*\n\n` +
      `Your wallet (${addressType}): \`${walletAddress}\`\n\n` +
      `You'll now receive alerts for large transactions from/to this wallet.`,
      { parse_mode: 'Markdown' }
    );
  }

  /**
   * Handle chain selection input
   */
  async _handleChainInput(ctx, chainInput, data) {
    const telegramId = ctx.from.id;
    const { chainMap } = data;
    const tierInfo = this._getTierInfo(data.userTier);

    const allChains = {
      'bitcoin': '🟠',
      'ethereum': '🔷',
      'base': '🔵',
      'polygon': '🟣',
      'arbitrum': '🔶',
      'optimism': '🔻',
      'avalanche': '🔺',
      'solana': '🟢'
    };

    // Parse input - support multiple selections (e.g., "1,2" or "1 2" or "all")
    const selections = chainInput.toLowerCase().split(/[\s,]+/).filter(s => s.trim());

    let selectedChains = [];

    // Check if "all" was selected
    const chainCount = Object.keys(chainMap).length;
    if (selections.includes('all') || selections.includes(`${chainCount + 1}`)) {
      selectedChains = tierInfo.chains;
    } else {
      // Parse each selection
      for (const sel of selections) {
        const num = parseInt(sel);
        if (chainMap[num]) {
          selectedChains.push(chainMap[num]);
        }
      }
    }

    if (selectedChains.length === 0) {
      return ctx.reply(
        `❌ Invalid selection. Please enter number(s) between 1-${chainCount + 1}.\n` +
        '💡 You can select multiple chains with commas (e.g., 1,2)\n\n' +
        'Or type /cancel to cancel.',
        { reply_markup: { force_reply: true } }
      );
    }

    // Validate all selected chains are available
    const invalidChains = selectedChains.filter(c => !tierInfo.chains.includes(c));
    if (invalidChains.length > 0) {
      return ctx.reply(
        `⚠️ Some chains are not available in your tier.\n\n` +
        `Upgrade to /premium to access more chains.`,
        { parse_mode: 'Markdown' }
      );
    }

    // If only one chain selected, proceed with normal flow
    if (selectedChains.length === 1) {
      const selectedChain = selectedChains[0];
      this.conversations.set(telegramId, {
        step: 'waiting_threshold',
        data: { ...data, chain: selectedChain, chainEmoji: allChains[selectedChain] }
      });

      const tokenSymbol = selectedChain === 'bitcoin' ? 'BTC' :
                         selectedChain === 'polygon' ? 'MATIC' :
                         selectedChain === 'avalanche' ? 'AVAX' :
                         selectedChain === 'solana' ? 'SOL' : 'ETH';

      return ctx.reply(
        `✅ Selected: ${allChains[selectedChain]} ${selectedChain.toUpperCase()}\n\n` +
        `💰 *Enter the minimum amount for alerts:*\n\n` +
        `Examples:\n` +
        `• 10 (for 10 ${tokenSymbol})\n` +
        `• 50 (for 50 ${tokenSymbol})\n` +
        `• 100 (for 100 ${tokenSymbol})\n\n` +
        `Type /cancel to cancel.`,
        { reply_markup: { force_reply: true } }
      );
    }

    // Multiple chains selected - create alerts for each with the same threshold
    this.conversations.set(telegramId, {
      step: 'waiting_multi_threshold',
      data: { ...data, selectedChains }
    });

    const chainsDisplay = selectedChains.map(c => `${allChains[c]} ${c.toUpperCase()}`).join(', ');
    await ctx.reply(
      `✅ Selected: ${chainsDisplay}\n\n` +
      `💰 *Enter the minimum amount for alerts:*\n\n` +
      `This will be applied to all selected chains.\n\n` +
      `Examples: 10, 50, 100\n\n` +
      `Type /cancel to cancel.`,
      { reply_markup: { force_reply: true } }
    );
  }

  /**
   * Handle threshold input
   */
  async _handleThresholdInput(ctx, thresholdText, data) {
    const telegramId = ctx.from.id;

    // Validate threshold
    const threshold = parseFloat(thresholdText);
    if (isNaN(threshold) || threshold <= 0) {
      return ctx.reply(
        '❌ Invalid amount. Please enter a positive number.\n\n' +
        'Examples: 10, 50, 100\n\n' +
        'Type /cancel to cancel.',
        { reply_markup: { force_reply: true } }
      );
    }

    const nativeToken = data.chain === 'bitcoin' ? 'BTC' :
                       data.chain === 'polygon' ? 'MATIC' :
                       data.chain === 'avalanche' ? 'AVAX' :
                       data.chain === 'solana' ? 'SOL' : 'ETH';

    // Bitcoin only has native BTC, no tokens
    if (data.chain === 'bitcoin') {
      this.conversations.set(telegramId, {
        step: 'waiting_confirm',
        data: {
          ...data,
          threshold,
          tokenSymbol: 'BTC',
          tokenAddress: null
        }
      });

      return this._sendAlertConfirmation(ctx, data.chain, 'BTC', threshold, data.chainEmoji);
    }

    // Store threshold and move to token selection
    this.conversations.set(telegramId, {
      step: 'waiting_token',
      data: { ...data, threshold }
    });

    await ctx.reply(
      `✅ Threshold set to ${threshold} ${nativeToken}\n\n` +
      `🪙 *What token do you want to track?*\n\n` +
      `1. Native token (${nativeToken})\n` +
      `2. Custom token (enter contract address)\n\n` +
      `Reply with 1 or 2.\n\n` +
      `Type /cancel to cancel.`,
      { reply_markup: { force_reply: true } }
    );
  }

  /**
   * Handle multi-chain threshold input
   */
  async _handleMultiThresholdInput(ctx, thresholdText, data) {
    const telegramId = ctx.from.id;
    const { selectedChains } = data;

    // Validate threshold
    const threshold = parseFloat(thresholdText);
    if (isNaN(threshold) || threshold <= 0) {
      return ctx.reply(
        '❌ Invalid amount. Please enter a positive number.\n\n' +
        'Examples: 10, 50, 100\n\n' +
        'Type /cancel to cancel.',
        { reply_markup: { force_reply: true } }
      );
    }

    // Show confirmation for all chains
    const chainEmojis = {
      'bitcoin': '🟠',
      'ethereum': '🔷',
      'base': '🔵',
      'polygon': '🟣',
      'arbitrum': '🔶',
      'optimism': '🔻',
      'avalanche': '🔺',
      'solana': '🟢'
    };

    const chainsDisplay = selectedChains.map(c => `${chainEmojis[c]} ${c.toUpperCase()}`).join(', ');
    const tokenSymbols = selectedChains.map(c =>
      c === 'bitcoin' ? 'BTC' :
      c === 'polygon' ? 'MATIC' :
      c === 'avalanche' ? 'AVAX' :
      c === 'solana' ? 'SOL' : 'ETH'
    );

    this.conversations.set(telegramId, {
      step: 'waiting_multi_confirm',
      data: { ...data, threshold }
    });

    await ctx.reply(
      `📋 *Review Your Alerts*\n\n` +
      `Chains: ${chainsDisplay}\n` +
      `Minimum: ${threshold} native token\n\n` +
      `This will create ${selectedChains.length} separate alerts (one per chain).\n\n` +
      `*Create these alerts?*\n` +
      `Reply YES to confirm or NO to cancel.`,
      { parse_mode: 'Markdown', reply_markup: { force_reply: true } }
    );
  }

  /**
   * Handle multi-chain confirmation
   */
  async _handleMultiConfirmInput(ctx, confirmText, data) {
    const telegramId = ctx.from.id;
    const confirm = confirmText.toLowerCase();
    const { selectedChains, threshold } = data;

    if (confirm === 'yes' || confirm === 'y') {
      // Create alerts for each chain
      const results = [];
      let successCount = 0;
      let failCount = 0;

      for (const chain of selectedChains) {
        try {
          const alertData = {
            tokenAddress: null, // Multi-chain only supports native tokens
            tokenSymbol: chain === 'bitcoin' ? 'BTC' :
                          chain === 'polygon' ? 'MATIC' :
                          chain === 'avalanche' ? 'AVAX' :
                          chain === 'solana' ? 'SOL' : 'ETH',
            threshold: threshold.toString(),
            chain: chain,
            alertType: 'whale_transfer',
            isActive: true
          };

          await userRepository.addAlert(telegramId, alertData);
          successCount++;
          results.push(`✅ ${chain.toUpperCase()}`);
        } catch (error) {
          failCount++;
          results.push(`❌ ${chain.toUpperCase()}: ${error.message}`);
        }
      }

      this.conversations.delete(telegramId);

      let message = `✅ *Alerts Created*\n\n`;
      message += `Success: ${successCount}/${selectedChains.length}\n`;

      if (failCount > 0) {
        message += `\n${results.filter(r => r.startsWith('❌')).join('\n')}`;
      }

      message += `\n\nYou'll receive alerts when transactions exceed ${threshold} native token on each chain.`;
      message += `\n\nUse /alerts to view all your alerts.`;

      await ctx.reply(message, { parse_mode: 'Markdown' });

    } else if (confirm === 'no' || confirm === 'n') {
      this.conversations.delete(telegramId);
      await ctx.reply('❌ Alert creation cancelled.\n\nUse /newalert to create a new alert.');
    } else {
      await ctx.reply(
        'Please reply YES to confirm or NO to cancel.',
        { reply_markup: { force_reply: true } }
      );
    }
  }

  /**
   * Handle token selection
   */
  async _handleTokenInput(ctx, tokenInput, data) {
    const telegramId = ctx.from.id;

    if (tokenInput === '1') {
      // Native token
      const tokenSymbol = data.chain === 'polygon' ? 'MATIC' :
                         data.chain === 'avalanche' ? 'AVAX' :
                         data.chain === 'solana' ? 'SOL' : 'ETH';
      this.conversations.set(telegramId, {
        step: 'waiting_confirm',
        data: {
          ...data,
          tokenSymbol,
          tokenAddress: null
        }
      });

      await this._sendAlertConfirmation(ctx, data.chain, tokenSymbol, data.threshold, data.chainEmoji);
    } else if (tokenInput === '2') {
      // Custom token
      this.conversations.set(telegramId, {
        step: 'waiting_custom_token',
        data: { ...data }
      });

      const tokenType = data.chain === 'solana' ? 'SPL token' : 'ERC-20 token';

      await ctx.reply(
        `📝 *Enter the token contract address:*\n\n` +
        `This should be a valid ${tokenType} contract address.\n\n` +
        `Type /cancel to cancel.`,
        { reply_markup: { force_reply: true } }
      );
    } else {
      await ctx.reply(
        '❌ Invalid selection. Please enter 1 or 2.\n\n' +
        'Type /cancel to cancel.',
        { reply_markup: { force_reply: true } }
      );
    }
  }

  /**
   * Handle custom token address input
   */
  async _handleCustomTokenInput(ctx, tokenAddress, data) {
    const telegramId = ctx.from.id;

    // Validate address based on chain type
    const isSolana = data.chain === 'solana';
    let isValid = false;

    if (isSolana) {
      // Solana addresses are base58, 32-44 characters
      isValid = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(tokenAddress);
    } else {
      // EVM addresses are 0x + 40 hex characters
      isValid = /^0x[a-fA-F0-9]{40}$/.test(tokenAddress);
    }

    if (!isValid) {
      const errorMsg = isSolana
        ? '❌ Invalid token address.\n\nPlease enter a valid Solana token address (base58 format).\n\nType /cancel to cancel.'
        : '❌ Invalid token address.\n\nPlease enter a valid ERC-20 contract address (starts with 0x and is 42 characters long).\n\nType /cancel to cancel.';

      return ctx.reply(errorMsg, { reply_markup: { force_reply: true } });
    }

    this.conversations.set(telegramId, {
      step: 'waiting_confirm',
      data: {
        ...data,
        tokenSymbol: 'CUSTOM',
        tokenAddress
      }
    });

    await this._sendAlertConfirmation(ctx, data.chain, 'CUSTOM', data.threshold, data.chainEmoji, tokenAddress);
  }

  /**
   * Send alert confirmation message
   */
  async _sendAlertConfirmation(ctx, chain, tokenSymbol, threshold, chainEmoji, tokenAddress = null) {
    const message =
      `📋 *Review Your Alert*\n\n` +
      `${chainEmoji} *Chain:* ${chain.toUpperCase()}\n` +
      `🪙 *Token:* ${tokenSymbol}${tokenAddress ? ` (${tokenAddress.slice(0, 10)}...)` : ''}\n` +
      `💰 *Minimum Amount:* ${threshold}\n\n` +
      `You will receive alerts when transactions exceed this amount.\n\n` +
      `*Create this alert?*\n` +
      `Reply YES to confirm or NO to cancel.`;

    await ctx.reply(message, {
      parse_mode: 'Markdown',
      reply_markup: { force_reply: true }
    });
  }

  /**
   * Handle confirmation input
   */
  async _handleConfirmInput(ctx, confirmText, data) {
    const telegramId = ctx.from.id;
    const confirm = confirmText.toLowerCase();

    if (confirm === 'yes' || confirm === 'y') {
      // Create the alert
      const alertData = {
        tokenAddress: data.tokenAddress,
        tokenSymbol: data.tokenSymbol,
        threshold: data.threshold.toString(),
        chain: data.chain,
        alertType: 'whale_transfer',
        isActive: true
      };

      try {
        const alert = await userRepository.addAlert(telegramId, alertData);
        this.conversations.delete(telegramId);

        await ctx.reply(
          `✅ *Alert Created Successfully!*\n\n` +
          `You'll receive alerts when transactions exceed ${data.threshold} ${data.tokenSymbol} on ${data.chain.toUpperCase()}.\n\n` +
          `Use /alerts to view all your alerts.`,
          { parse_mode: 'Markdown' }
        );
      } catch (error) {
        this.conversations.delete(telegramId);
        await ctx.reply(`❌ ${error.message}`);
      }
    } else if (confirm === 'no' || confirm === 'n') {
      this.conversations.delete(telegramId);
      await ctx.reply('❌ Alert creation cancelled.\n\nUse /newalert to create a new alert.');
    } else {
      await ctx.reply(
        'Please reply YES to confirm or NO to cancel.',
        { reply_markup: { force_reply: true } }
      );
    }
  }

  /**
   * Handle edit threshold input
   */
  async _handleEditThresholdInput(ctx, thresholdText, data) {
    const telegramId = ctx.from.id;
    const { alertId, currentThreshold } = data;

    // Validate threshold
    const newThreshold = parseFloat(thresholdText);
    if (isNaN(newThreshold) || newThreshold <= 0) {
      return ctx.reply(
        '❌ Invalid amount. Please enter a positive number.\n\n' +
        'Examples: 10, 50, 100\n\n' +
        'Type /cancel to cancel.',
        { reply_markup: { force_reply: true } }
      );
    }

    // Update the alert threshold
    try {
      const alert = await userRepository.updateAlert(telegramId, alertId, {
        threshold: newThreshold.toString()
      });

      if (!alert) {
        this.conversations.delete(telegramId);
        return ctx.reply('Alert not found. It may have been deleted.');
      }

      this.conversations.delete(telegramId);

      const chainEmoji = this._getChainEmoji(alert.chain);

      await ctx.reply(
        `✅ *Alert Updated*\n\n` +
        `${chainEmoji} *Chain:* ${alert.chain.toUpperCase()}\n` +
        `🪙 *Token:* ${alert.tokenSymbol}\n` +
        `💰 *Threshold:* ${currentThreshold} → ${newThreshold}\n\n` +
        `Your alert has been updated successfully.`,
        { parse_mode: 'Markdown' }
      );

    } catch (error) {
      this.conversations.delete(telegramId);
      await ctx.reply(`❌ Error updating alert: ${error.message}`);
    }
  }

  /**
   * Start alert creation flow (from command)
   */
  async _startAlertCreationFlow(ctx, user) {
    const telegramId = user.telegramId || ctx.from.id;

    // Check user's tier for available chains
    const tierInfo = this._getTierInfo(user.premiumTier);

    let chainList = '';
    let chainCount = 0;
    const chainMap = {}; // Map number to chain name

    if (tierInfo.chains.includes('bitcoin')) {
      chainList += `${++chainCount}. Bitcoin 🟠\n`;
      chainMap[chainCount] = 'bitcoin';
    }
    if (tierInfo.chains.includes('ethereum')) {
      chainList += `${++chainCount}. Ethereum 🔷\n`;
      chainMap[chainCount] = 'ethereum';
    }
    if (tierInfo.chains.includes('base')) {
      chainList += `${++chainCount}. Base 🔵\n`;
      chainMap[chainCount] = 'base';
    }
    if (tierInfo.chains.includes('polygon')) {
      chainList += `${++chainCount}. Polygon 🟣\n`;
      chainMap[chainCount] = 'polygon';
    }
    if (tierInfo.chains.includes('arbitrum')) {
      chainList += `${++chainCount}. Arbitrum 🔶\n`;
      chainMap[chainCount] = 'arbitrum';
    }
    if (tierInfo.chains.includes('optimism')) {
      chainList += `${++chainCount}. Optimism 🔻\n`;
      chainMap[chainCount] = 'optimism';
    }
    if (tierInfo.chains.includes('avalanche')) {
      chainList += `${++chainCount}. Avalanche 🔺\n`;
      chainMap[chainCount] = 'avalanche';
    }
    if (tierInfo.chains.includes('solana')) {
      chainList += `${++chainCount}. Solana 🟢\n`;
      chainMap[chainCount] = 'solana';
    }

    await ctx.reply(
      `➕ *Create New Alert*\n\n` +
      `Your tier: ${user.premiumTier.toUpperCase()}\n` +
      `Available chains: ${tierInfo.chains.map(c => c.toUpperCase()).join(', ')}\n\n` +
      `*Step 1: Select Chain*\n\n` +
      chainList +
      `${chainCount + 1}. All chains above ⭐\n\n` +
      `💡 *Tip:* You can enter multiple numbers separated by commas (e.g., 1,2)\n\n` +
      `Reply with the number(s) of your choice.\n\n` +
      `Type /cancel to cancel.`,
      { parse_mode: 'Markdown', reply_markup: { force_reply: true } }
    );

    // Start conversation
    this.conversations.set(telegramId, {
      step: 'waiting_chain',
      data: { userTier: user.premiumTier, chainMap }
    });
  }

  /**
   * Start alert creation flow (from callback - uses telegram directly)
   */
  async _startAlertCreationFlowCtx(telegram, telegramId, user) {
    const tierInfo = this._getTierInfo(user.premiumTier);

    let chainList = '';
    let chainCount = 0;
    const chainMap = {}; // Map number to chain name

    if (tierInfo.chains.includes('bitcoin')) {
      chainList += `${++chainCount}. Bitcoin 🟠\n`;
      chainMap[chainCount] = 'bitcoin';
    }
    if (tierInfo.chains.includes('ethereum')) {
      chainList += `${++chainCount}. Ethereum 🔷\n`;
      chainMap[chainCount] = 'ethereum';
    }
    if (tierInfo.chains.includes('base')) {
      chainList += `${++chainCount}. Base 🔵\n`;
      chainMap[chainCount] = 'base';
    }
    if (tierInfo.chains.includes('polygon')) {
      chainList += `${++chainCount}. Polygon 🟣\n`;
      chainMap[chainCount] = 'polygon';
    }
    if (tierInfo.chains.includes('arbitrum')) {
      chainList += `${++chainCount}. Arbitrum 🔶\n`;
      chainMap[chainCount] = 'arbitrum';
    }
    if (tierInfo.chains.includes('optimism')) {
      chainList += `${++chainCount}. Optimism 🔻\n`;
      chainMap[chainCount] = 'optimism';
    }
    if (tierInfo.chains.includes('avalanche')) {
      chainList += `${++chainCount}. Avalanche 🔺\n`;
      chainMap[chainCount] = 'avalanche';
    }
    if (tierInfo.chains.includes('solana')) {
      chainList += `${++chainCount}. Solana 🟢\n`;
      chainMap[chainCount] = 'solana';
    }

    await telegram.sendMessage(
      telegramId,
      `➕ *Create New Alert*\n\n` +
      `Your tier: ${user.premiumTier.toUpperCase()}\n` +
      `Available chains: ${tierInfo.chains.map(c => c.toUpperCase()).join(', ')}\n\n` +
      `*Step 1: Select Chain*\n\n` +
      chainList +
      `${chainCount + 1}. All chains above ⭐\n\n` +
      `💡 *Tip:* You can enter multiple numbers separated by commas (e.g., 1,2)\n\n` +
      `Reply with the number(s) of your choice.\n\n` +
      `Type /cancel to cancel.`,
      { parse_mode: 'Markdown', reply_markup: { force_reply: true } }
    );

    this.conversations.set(telegramId, {
      step: 'waiting_chain',
      data: { userTier: user.premiumTier, chainMap }
    });
  }

  /**
   * Start wallet link flow (from command)
   */
  async _startWalletLinkFlow(ctx, user) {
    await ctx.reply(
      `💼 *Link Your Wallet*\n\n` +
      `Enter your Ethereum wallet address to track its activity.\n\n` +
      `You'll receive alerts for large transactions from/to your wallet.\n\n` +
      `Send your wallet address now (starts with 0x).\n\n` +
      `Type /cancel to cancel.`,
      { parse_mode: 'Markdown', reply_markup: { force_reply: true } }
    );

    this.conversations.set(user.telegramId, {
      step: 'waiting_wallet',
      data: {}
    });
  }

  /**
   * Start wallet link flow (from callback)
   */
  async _startWalletLinkFlowCtx(telegram, telegramId, user) {
    await telegram.sendMessage(
      telegramId,
      `💼 *Link Your Wallet*\n\n` +
      `Enter your Ethereum wallet address to track its activity.\n\n` +
      `You'll receive alerts for large transactions from/to your wallet.\n\n` +
      `Send your wallet address now (starts with 0x).\n\n` +
      `Type /cancel to cancel.`,
      { parse_mode: 'Markdown', reply_markup: { force_reply: true } }
    );

    this.conversations.set(telegramId, {
      step: 'waiting_wallet',
      data: {}
    });
  }

  /**
   * Subscribe to Redis channels for whale alerts
   */
  async subscribeToAlerts() {
    if (!this.redisManager) {
      logger.warn('Redis manager not available, skipping alert subscription');
      return;
    }

    // Subscribe to whale alerts
    await this.redisManager.subscribe(REDIS_CHANNELS.WHALE_ALERT, async (data) => {
      await this._handleWhaleAlert(data);
    });

    // Subscribe to block confirmations
    await this.redisManager.subscribe(REDIS_CHANNELS.BLOCK_CONFIRMED, async (data) => {
      await this._handleBlockConfirmed(data);
    });

    logger.info('Subscribed to Redis alert channels');
  }

  /**
   * Handle whale alert from Redis
   */
  async _handleWhaleAlert(data) {
    try {
      logger.info({ data }, 'Received whale alert from Redis');

      const { type, chain, txHash, from, to, value, formattedValue, symbol, tokenAddress } = data;

      // Get all users with active alerts from MongoDB
      const users = await userRepository.getAllUsersWithAlerts();

      if (!users || users.length === 0) {
        logger.debug('No users with alerts found');
        return;
      }

      // Get daily alert limit from env (default: unlimited)
      const dailyAlertLimit = parseInt(process.env.DAILY_ALERT_LIMIT || '-1');

      // Get today's date key for counting
      const today = new Date().toISOString().split('T')[0];

      // Find matching alerts and send notifications
      for (const user of users) {
        const telegramId = user.telegramId;
        const alerts = user.alerts || [];

        // Check daily alert limit PER CHAIN if configured
        if (dailyAlertLimit > 0) {
          const dailyKey = `alert:daily:${telegramId}:${today}:${chain}`;
          const dailyCount = await this.redisManager.get(dailyKey);
          const count = parseInt(dailyCount || '0');

          if (count >= dailyAlertLimit) {
            logger.debug({ telegramId, chain, count, limit: dailyAlertLimit }, 'Daily alert limit reached for this chain, skipping notification');
            continue;
          }
        }

        // Check if any alert matches
        const matchingAlerts = alerts.filter(alert => {
          if (!alert.isActive) return false;

          // Check chain match
          if (alert.chain !== chain) return false;

          // Check token match
          if (type === 'native_transfer') {
            if (alert.tokenAddress !== null) return false;
          } else {
            if (!alert.tokenAddress || alert.tokenAddress.toLowerCase() !== tokenAddress?.toLowerCase()) {
              return false;
            }
          }

          // Check threshold (compare values)
          const alertThreshold = BigInt(alert.threshold || 0);
          const txValue = BigInt(value || 0);
          if (txValue < alertThreshold) return false;

          // Check target wallet if specified
          if (alert.targetWallet) {
            const targetWallet = alert.targetWallet.toLowerCase();
            if (from?.toLowerCase() !== targetWallet && to?.toLowerCase() !== targetWallet) {
              return false;
            }
          }

          return true;
        });

        // Send notification for each matching alert
        for (const alert of matchingAlerts) {
          // Check daily alert limit again before EACH notification (per chain)
          if (dailyAlertLimit > 0) {
            const dailyKey = `alert:daily:${telegramId}:${today}:${chain}`;
            const dailyCount = await this.redisManager.get(dailyKey);
            const count = parseInt(dailyCount || '0');

            if (count >= dailyAlertLimit) {
              logger.debug({ telegramId, chain, count, limit: dailyAlertLimit }, 'Daily alert limit reached during notification loop, stopping');
              break; // Stop sending more notifications to this user
            }
          }

          await this._sendWhaleNotification(telegramId, {
            ...data,
            alertId: alert._id?.toString(),
            alertThreshold: alert.threshold
          });

          // Increment daily alert count if limit is configured (per chain)
          if (dailyAlertLimit > 0) {
            const dailyKey = `alert:daily:${telegramId}:${today}:${chain}`;
            await this.redisManager.incr(dailyKey);
            // Set expiry to end of day (24 hours from now is safe)
            await this.redisManager.expire(dailyKey, 86400);
          }

          // Increment trigger count in database (async, don't wait)
          userRepository.incrementAlertTrigger(telegramId, alert._id).catch(err => {
            logger.error({ error: err.message }, 'Failed to increment alert trigger count');
          });
        }
      }

    } catch (error) {
      logger.error({ error: error.message }, 'Error handling whale alert');
    }
  }

  /**
   * Send whale notification to user
   */
  async _sendWhaleNotification(telegramId, data) {
    try {
      const { type, chain, txHash, from, to, formattedValue, symbol } = data;

      const chainEmoji = this._getChainEmoji(chain);
      const typeEmoji = type === 'native_transfer' ? '💰' : '🪙';
      const explorerUrl = this._getExplorerUrl(chain, txHash);

      // Format wallet addresses with labels (e.g., "Binance" instead of "0x742d...Cc66")
      const fromLabel = formatWalletAddress(from, chain);
      const toLabel = formatWalletAddress(to, chain);

      const message =
        `${typeEmoji} *Whale Alert!* ${chainEmoji}\n\n` +
        `*${formattedValue} ${symbol}*\n\n` +
        `From: ${fromLabel}\n` +
        `To: ${toLabel}\n\n` +
        `[View on Explorer](${explorerUrl})`;

      await this.bot.telegram.sendMessage(telegramId, message, {
        parse_mode: 'Markdown',
        disable_web_page_preview: true
      });

      logger.debug({ telegramId, txHash }, 'Sent whale notification');

    } catch (error) {
      // User might have blocked the bot or deleted chat
      if (error.description?.includes('bot was blocked') || error.description?.includes('chat not found')) {
        logger.warn({ telegramId }, 'User blocked bot or chat not found');
      } else {
        logger.error({ error: error.message, telegramId }, 'Error sending whale notification');
      }
    }
  }

  /**
   * Handle block confirmed event
   */
  async _handleBlockConfirmed(data) {
    // Could be used for analytics or other purposes
    logger.debug({ chain: data.chain, blockNumber: data.blockNumber }, 'Block confirmed');
  }

  /**
   * Get emoji for chain
   */
  _getChainEmoji(chain) {
    const emojis = {
      bitcoin: '🟠',
      ethereum: '🔷',
      base: '🔵',
      polygon: '🟣',
      arbitrum: '🔶',
      optimism: '🔻',
      avalanche: '🔺',
      solana: '🟢'
    };
    return emojis[chain] || '⬜';
  }

  /**
   * Shorten Ethereum/Solana address
   */
  _shortenAddress(address) {
    if (!address) return 'Unknown';
    return `${address.slice(0, 6)}...${address.slice(-4)}`;
  }

  /**
   * Get explorer URL for transaction
   */
  _getExplorerUrl(chain, txHash) {
    const explorers = {
      bitcoin: `https://mempool.space/tx/${txHash}`,
      ethereum: `https://etherscan.io/tx/${txHash}`,
      base: `https://basescan.org/tx/${txHash}`,
      polygon: `https://polygonscan.com/tx/${txHash}`,
      arbitrum: `https://arbiscan.io/tx/${txHash}`,
      optimism: `https://optimistic.etherscan.io/tx/${txHash}`,
      avalanche: `https://snowtrace.io/tx/${txHash}`,
      solana: `https://solscan.io/tx/${txHash}`
    };
    return explorers[chain] || txHash;
  }

  /**
   * Get tier info
   */
  _getTierInfo(tier) {
    const limits = {
      [PREMIUM_TIERS.FREE]: { maxAlerts: 3, chains: ['bitcoin', 'ethereum'] },
      [PREMIUM_TIERS.BASIC]: { maxAlerts: 10, chains: ['bitcoin', 'ethereum', 'base'] },
      [PREMIUM_TIERS.PRO]: { maxAlerts: 50, chains: ['bitcoin', 'ethereum', 'base', 'polygon', 'arbitrum', 'optimism', 'avalanche', 'solana'] },
      [PREMIUM_TIERS.ENTERPRISE]: { maxAlerts: -1, chains: ['bitcoin', 'ethereum', 'base', 'polygon', 'arbitrum', 'optimism', 'avalanche', 'solana'] }
    };
    return limits[tier] || limits[PREMIUM_TIERS.FREE];
  }

  /**
   * Get tier benefits text for welcome message
   */
  _getTierBenefits(tier) {
    const benefits = {
      free: `✅ Bitcoin & Ethereum whale alerts (10 BTC+ / 10 ETH+)\n` +
             `❌ Base, Polygon, Arbitrum, Solana\n` +
             `❌ Custom wallet tracking\n` +
             `❌ Advanced analytics\n` +
             `📊 *Limit: 3 alerts per month*`,

      basic: `✅ Bitcoin, Ethereum & Base whale alerts\n` +
             `✅ Custom wallet tracking (10 wallets)\n` +
             `❌ Polygon, Arbitrum, Solana\n` +
             `❌ Advanced analytics\n` +
             `📊 *Limit: 10 alerts per month*`,

      pro: `✅ All 8 chains (BTC, ETH, Base, Polygon, Arbitrum, Optimism, Avalanche, Solana)\n` +
            `✅ Custom wallet tracking (50 wallets)\n` +
            `✅ Advanced analytics\n` +
            `✅ Priority alerts\n` +
            `📊 *Limit: 50 alerts per month*`,

      enterprise: `✅ All chains (BTC + EVM + Solana)\n` +
                  `✅ Unlimited wallet tracking\n` +
                  `✅ Advanced analytics + API access\n` +
                  `✅ Priority support\n` +
                  `📊 *Limit: Unlimited alerts*`
    };

    return benefits[tier] || benefits.free;
  }

  /**
   * Get thresholds for user tier
   */
  _getThresholdsForUser(tier) {
    const thresholds = {
      free: '10 BTC+ on Bitcoin, 10 ETH+ on Ethereum',
      basic: '10 BTC+ on BTC, 10 ETH+ on ETH, 5 ETH+ on Base',
      pro: '5-10 BTC/ETH+ on all chains',
      enterprise: 'Custom thresholds on all chains'
    };

    return thresholds[tier] || thresholds.free;
  }

  /**
   * Start the bot
   */
  async launch() {
    if (this.isStarted) return;

    // Set flag immediately since launch is a long-running operation
    this.isStarted = true;

    await this.bot.launch();

    logger.info('Telegram Bot started');

    // Enable graceful stop
    process.once('SIGINT', () => this.stop('SIGINT'));
    process.once('SIGTERM', () => this.stop('SIGTERM'));
  }

  /**
   * Stop the bot
   */
  async stop(signal) {
    logger.info({ signal }, 'Stopping Telegram Bot...');

    if (this.bot) {
      await this.bot.stop();
    }

    this.isStarted = false;
    logger.info('Telegram Bot stopped');
  }

  /**
   * Handle alerts command directly (for callbacks)
   */
  async _handleAlertsCommand(telegramId) {
    try {
      const user = await userRepository.findByTelegramId(telegramId);

      if (!user) {
        return await this.bot.telegram.sendMessage(telegramId, 'Please start the bot first with /start');
      }

      if (user.alerts.length === 0) {
        return await this.bot.telegram.sendMessage(
          telegramId,
          '⚠️ *You have not created any alerts yet*\n\n' +
          'Click the button below to create your first alert.',
          {
            parse_mode: 'Markdown',
            reply_markup: {
              inline_keyboard: [
                [{ text: '➕ Create New Alert', callback_data: 'new_alert' }],
                [{ text: '🔙 Back', callback_data: 'help' }]
              ]
            }
          }
        );
      }

      // Calculate monthly usage for all tiers
      const tierLimits = {
        free: 3,
        basic: 10,
        pro: 50,
        enterprise: -1
      };
      const maxAlerts = tierLimits[user.premiumTier] || 3;

      let monthlyInfo = '';
      if (maxAlerts !== -1) {
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        const alertsThisMonth = user.alerts.filter(alert => {
          const createdAt = alert.createdAt || new Date();
          return createdAt >= startOfMonth;
        }).length;

        monthlyInfo = `\n📊 *This month:* ${alertsThisMonth}/${maxAlerts} alerts created`;
      }

      let message = `🔔 *Your Alerts* (${user.activeAlertsCount} active)${monthlyInfo}\n\n`;

      user.alerts.forEach((alert, index) => {
        const status = alert.isActive ? '✅' : '❌';
        const chainEmoji = this._getChainEmoji(alert.chain);
        message += `${status} ${chainEmoji} ${alert.tokenSymbol}\n` +
          `   └ Chain: ${alert.chain}\n` +
          `   └ Threshold: ${alert.threshold}\n\n`;
      });

      // Build inline keyboard with action buttons for each alert
      const inlineKeyboard = [];

      user.alerts.forEach((alert) => {
        const alertId = alert._id.toString();
        const statusIcon = alert.isActive ? '🔴' : '🟢'; // Red for disable, Green for enable
        const statusText = alert.isActive ? 'Disable' : 'Enable';

        inlineKeyboard.push([
          { text: `${statusIcon} ${statusText}`, callback_data: `alert_toggle_${alertId}` },
          { text: '✏️ Edit', callback_data: `alert_edit_${alertId}` },
          { text: '🗑️ Delete', callback_data: `alert_delete_${alertId}` }
        ]);
      });

      // Add general action buttons at the bottom
      inlineKeyboard.push([{ text: '➕ Create New Alert', callback_data: 'new_alert' }]);
      inlineKeyboard.push([{ text: '🔙 Back to Menu', callback_data: 'help' }]);

      await this.bot.telegram.sendMessage(telegramId, message, {
        parse_mode: 'Markdown',
        reply_markup: { inline_keyboard: inlineKeyboard }
      });

    } catch (error) {
      logger.error({ error: error.message }, 'Error in alerts command handler');
    }
  }

  /**
   * Handle stats command directly (for callbacks)
   */
  async _handleStatsCommand(telegramId) {
    try {
      const user = await userRepository.findByTelegramId(telegramId);

      if (!user) {
        return await this.bot.telegram.sendMessage(telegramId, 'Please start the bot first with /start');
      }

      let totalTriggers = 0;
      user.alerts.forEach(alert => {
        totalTriggers += alert.triggerCount || 0;
      });

      await this.bot.telegram.sendMessage(
        telegramId,
        `📊 *Your Statistics*\n\n` +
        `Member since: ${user.createdAt.toLocaleDateString()}\n` +
        `Active alerts: ${user.activeAlertsCount}\n` +
        `Total alerts triggered: ${totalTriggers}\n` +
        `Premium tier: ${user.premiumTier.toUpperCase()}\n` +
        `Wallet linked: ${user.walletAddress ? '✅' : '❌'}`,
        { parse_mode: 'Markdown' }
      );

    } catch (error) {
      logger.error({ error: error.message }, 'Error in stats command handler');
    }
  }

  /**
   * Handle help command directly (for callbacks)
   */
  async _handleHelpCommand(telegramId) {
    await this.bot.telegram.sendMessage(
      telegramId,
      `🆘 *CryptoPulse Help*\n\n` +
      `🐋 *What is CryptoPulse?*\n` +
      `We monitor blockchain mempools 24/7 and send you instant alerts when whales make large transactions.\n\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `📱 *Quick Start:*\n` +
      `1. Just wait! We monitor automatically\n` +
      `2. You'll receive alerts for large transactions\n` +
      `3. Use /newalert to create custom alerts\n` +
      `4. Upgrade to track more chains\n\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `🎛️ *Commands:*\n` +
      `/start - Start the bot\n` +
      `/alerts - View and manage your alerts\n` +
      `/newalert - Create a custom alert\n` +
      `/wallet - Link your own wallet\n` +
      `/premium - Upgrade your tier\n` +
      `/stats - View your statistics\n\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `⚙️ *Managing Your Alerts:*\n` +
      `Use /alerts to see all your alerts with action buttons:\n` +
      `• 🔘 Toggle - Enable/disable an alert\n` +
      `• ✏️ Edit - Change threshold or settings\n` +
      `• 🗑️ Delete - Remove an alert\n\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `🔥 *Features:*\n` +
      `✅ Automatic whale detection (no setup!)\n` +
      `✅ Real-time mempool monitoring\n` +
      `✅ 8 chains supported (BTC + EVM + Solana)\n` +
      `✅ Custom wallet tracking (premium tiers)\n` +
      `✅ Instant Telegram notifications\n\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `💡 *Example Alert You'll Receive:*\n` +
      `🚨 WHALE ALERT!\n` +
      `💰 1,000 ETH ($2.4M)\n` +
      `⛓️ Ethereum\n` +
      `👤 From: 0x742d...Cc66\n` +
      `📤 To: Coinbase\n\n` +
      `Need help? Contact @support`,
      { parse_mode: 'Markdown' }
    );
  }

  /**
   * Handle upgrade command directly (for callbacks)
   */
  async _handleUpgradeCommand(telegramId) {
    try {
      const user = await userRepository.findByTelegramId(telegramId);

      if (!user) {
        return await this.bot.telegram.sendMessage(telegramId, 'Please start the bot first with /start');
      }

      const tierInfo = this._getTierInfo(user.premiumTier);

      const message =
        `⭐ *Upgrade Your Plan*\n\n` +
        `Your current tier: *${user.premiumTier.toUpperCase()}*\n` +
        `Active alerts: ${user.activeAlertsCount}/${tierInfo.maxAlerts === -1 ? '∞' : tierInfo.maxAlerts}\n\n` +
        `*Available Plans:*\n\n` +
        `🆓 *FREE* - $0/month\n` +
        `   • 3 alerts per month\n` +
        `   • Ethereum only\n` +
        `   • Click /upgrade_free to select\n\n` +
        `⭐ *BASIC* - $5/month\n` +
        `   • 10 alerts per month\n` +
        `   • Ethereum + Base\n` +
        `   • Click /upgrade_basic to select\n\n` +
        `💎 *PRO* - $15/month\n` +
        `   • 50 alerts per month\n` +
        `   • All 7 chains (ETH, Base, Polygon, Arbitrum, Optimism, Avalanche, Solana)\n` +
        `   • Click /upgrade_pro to select\n\n` +
        `🏆 *ENTERPRISE* - Custom\n` +
        `   • Unlimited alerts\n` +
        `   • All chains + priority support\n` +
        `   • Contact @support\n\n` +
        `💡 *To upgrade:* Click the command for your desired plan above.`;

      await this.bot.telegram.sendMessage(telegramId, message, {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '⭐ Basic ($5/mo)', callback_data: 'upgrade_basic' }],
            [{ text: '💎 Pro ($15/mo)', callback_data: 'upgrade_pro' }],
            [{ text: '🔙 Back', callback_data: 'help' }]
          ]
        }
      });

    } catch (error) {
      logger.error({ error: error.message }, 'Error in upgrade command handler');
    }
  }

  /**
   * Handle upgrade to basic tier
   */
  async _handleUpgradeBasic(telegramId) {
    try {
      const user = await userRepository.findByTelegramId(telegramId);

      if (!user) {
        return await this.bot.telegram.sendMessage(telegramId, 'Please start the bot first with /start');
      }

      // Check if user has active subscription
      const hasActiveSub = await userRepository.hasActiveSubscription(telegramId);

      if (!hasActiveSub) {
        return await this.bot.telegram.sendMessage(
          telegramId,
          `⚠️ *Payment Required*\n\n` +
          `To upgrade to BASIC tier ($5/month), you need an active subscription.\n\n` +
          `*Payment Options:*\n` +
          `1. Crypto payment (ETH, USDT, USDC)\n` +
          `2. Stripe (credit card)\n\n` +
          `Contact @support to complete payment.\n\n` +
          `After payment, your tier will be automatically activated.`,
          { parse_mode: 'Markdown' }
        );
      }

      await userRepository.updatePremiumTier(telegramId, 'basic');
      await this.bot.telegram.sendMessage(telegramId, '✅ Upgraded to BASIC tier!\n\nSend /start to see your updated benefits.');

    } catch (error) {
      logger.error({ error: error.message }, 'Error in upgrade basic handler');
      await this.bot.telegram.sendMessage(telegramId, 'Sorry, an error occurred.');
    }
  }

  /**
   * Handle upgrade to pro tier
   */
  async _handleUpgradePro(telegramId) {
    try {
      const user = await userRepository.findByTelegramId(telegramId);

      if (!user) {
        return await this.bot.telegram.sendMessage(telegramId, 'Please start the bot first with /start');
      }

      // Check if user has active subscription
      const hasActiveSub = await userRepository.hasActiveSubscription(telegramId);

      if (!hasActiveSub) {
        return await this.bot.telegram.sendMessage(
          telegramId,
          `⚠️ *Payment Required*\n\n` +
          `To upgrade to PRO tier ($15/month), you need an active subscription.\n\n` +
          `*Payment Options:*\n` +
          `1. Crypto payment (ETH, USDT, USDC)\n` +
          `2. Stripe (credit card)\n\n` +
          `Contact @support to complete payment.\n\n` +
          `After payment, your tier will be automatically activated.`,
          { parse_mode: 'Markdown' }
        );
      }

      await userRepository.updatePremiumTier(telegramId, 'pro');
      await this.bot.telegram.sendMessage(telegramId, '✅ Upgraded to PRO tier!\n\nSend /start to see your updated benefits.');

    } catch (error) {
      logger.error({ error: error.message }, 'Error in upgrade pro handler');
      await this.bot.telegram.sendMessage(telegramId, 'Sorry, an error occurred.');
    }
  }

  /**
   * Handle alert toggle
   */
  async _handleAlertToggle(ctx, telegramId, alertId) {
    try {
      const alert = await userRepository.toggleAlert(telegramId, alertId);

      if (!alert) {
        ctx.answerCbQuery('Alert not found');
        return await ctx.reply('Alert not found. It may have been deleted.');
      }

      const status = alert.isActive ? 'enabled' : 'disabled';
      const emoji = alert.isActive ? '✅' : '❌';

      ctx.answerCbQuery(`Alert ${status}`);

      // Update the message to show the new state
      await this._handleAlertsCommand(telegramId);
    } catch (error) {
      logger.error({ error: error.message }, 'Error toggling alert');
      ctx.answerCbQuery('Error toggling alert');
    }
  }

  /**
   * Handle alert edit - start conversation flow
   */
  async _handleAlertEdit(ctx, telegramId, alertId) {
    try {
      const user = await userRepository.findByTelegramId(telegramId);

      if (!user) {
        ctx.answerCbQuery('User not found');
        return await this.bot.telegram.sendMessage(telegramId, 'Please start the bot first with /start');
      }

      const alert = user.alerts.id(alertId);

      if (!alert) {
        ctx.answerCbQuery('Alert not found');
        return await this.bot.telegram.sendMessage(telegramId, 'Alert not found. It may have been deleted.');
      }

      ctx.answerCbQuery();
      await ctx.deleteMessage();

      // Start the edit conversation flow
      this.conversations.set(telegramId, {
        step: 'waiting_edit_threshold',
        data: { alertId, currentThreshold: alert.threshold, alert }
      });

      const chainEmoji = this._getChainEmoji(alert.chain);

      await this.bot.telegram.sendMessage(
        telegramId,
        `✏️ *Edit Alert*\n\n` +
        `${chainEmoji} *Chain:* ${alert.chain.toUpperCase()}\n` +
        `🪙 *Token:* ${alert.tokenSymbol}\n` +
        `💰 *Current Threshold:* ${alert.threshold}\n\n` +
        `*Enter new threshold:*\n\n` +
        `Examples: 10, 50, 100\n\n` +
        `Type /cancel to cancel.`,
        { parse_mode: 'Markdown', reply_markup: { force_reply: true } }
      );

    } catch (error) {
      logger.error({ error: error.message }, 'Error editing alert');
      ctx.answerCbQuery('Error editing alert');
    }
  }

  /**
   * Handle alert delete - show confirmation
   */
  async _handleAlertDelete(ctx, telegramId, alertId) {
    try {
      const user = await userRepository.findByTelegramId(telegramId);

      if (!user) {
        ctx.answerCbQuery('User not found');
        return;
      }

      const alert = user.alerts.id(alertId);

      if (!alert) {
        ctx.answerCbQuery('Alert not found');
        return await this.bot.telegram.sendMessage(telegramId, 'Alert not found. It may have been deleted.');
      }

      ctx.answerCbQuery();
      await ctx.deleteMessage();

      const chainEmoji = this._getChainEmoji(alert.chain);

      await this.bot.telegram.sendMessage(
        telegramId,
        `🗑️ *Delete Alert?\n\n` +
        `${chainEmoji} *Chain:* ${alert.chain.toUpperCase()}\n` +
        `🪙 *Token:* ${alert.tokenSymbol}\n` +
        `💰 *Threshold:* ${alert.threshold}\n\n` +
        `*This action cannot be undone.*\n\n` +
        `Confirm deletion?`,
        {
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '✅ Yes, Delete', callback_data: `alert_delete_confirm_${alertId}` },
                { text: '❌ Cancel', callback_data: 'my_alerts' }
              ]
            ]
          }
        }
      );

    } catch (error) {
      logger.error({ error: error.message }, 'Error showing delete confirmation');
      ctx.answerCbQuery('Error');
    }
  }

  /**
   * Handle alert delete confirmation
   */
  async _handleAlertDeleteConfirm(ctx, telegramId, alertId) {
    try {
      const alert = await userRepository.removeAlert(telegramId, alertId);

      if (!alert) {
        ctx.answerCbQuery('Alert not found');
        return await this.bot.telegram.sendMessage(telegramId, 'Alert not found. It may have been deleted.');
      }

      ctx.answerCbQuery('Alert deleted');
      await ctx.deleteMessage();

      await this.bot.telegram.sendMessage(
        telegramId,
        `✅ *Alert Deleted*\n\n` +
        `Your alert for ${alert.tokenSymbol} on ${alert.chain.toUpperCase()} has been removed.`,
        { parse_mode: 'Markdown' }
      );

    } catch (error) {
      logger.error({ error: error.message }, 'Error deleting alert');
      ctx.answerCbQuery('Error deleting alert');
    }
  }

  /**
   * Get bot instance
   */
  getBot() {
    return this.bot;
  }
}

export default new BotService();
