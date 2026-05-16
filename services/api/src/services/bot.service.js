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
import { CHAINS, PREMIUM_TIERS, REDIS_CHANNELS, REDIS_KEYS } from '../../../shared/constants/index.js';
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
        const miniAppUrl = process.env.MINI_APP_URL || 'http://localhost:7070/miniapp';

        await ctx.reply(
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
          `🎯 *How It Works:*\n` +
          `1. We monitor mempools automatically\n` +
          `2. Large transactions detected (${this._getThresholdsForUser(user.premiumTier)})\n` +
          `3. You get instant Telegram notifications\n` +
          `4. No setup required - just wait for alerts!\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
          `📱 *Mini App Setup Required:* ⚠️\n` +
          `The Mini App is currently set up for local development only.\n` +
          `To enable it, follow these steps:\n\n` +
          `1️⃣ Install ngrok: \`brew install ngrok\`\n` +
          `2️⃣ Start tunnel: \`ngrok http 7070\`\n` +
          `3️⃣ Copy the HTTPS URL from ngrok\n` +
          `4️⃣ Update MINI_APP_URL in .env file\n` +
          `5️⃣ Configure in @BotFather\n\n` +
          `Or skip Mini App for now - bot works perfectly without it! ✅\n\n` +
          `*Ready to catch the whales?* 🐋`,
          {
            parse_mode: 'Markdown',
            reply_markup: {
              inline_keyboard: [
                [
                  { text: '⚙️ My Alerts', callback_data: 'my_alerts' },
                  { text: '📊 My Stats', callback_data: 'stats' }
                ],
                [
                  { text: '💼 Link Wallet', callback_data: 'link_wallet' },
                  { text: '❓ Help', callback_data: 'help' }
                ]
              ]
            }
          }
        );

        logger.info({ telegramId: user.telegramId }, 'User started bot');

      } catch (error) {
        logger.error({ error: error.message }, 'Error in start command');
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
        `📱 *Quick Start:*\n` +
        `1. Just wait! We monitor automatically\n` +
        `2. You'll receive alerts for large transactions\n` +
        `3. Use Mini App to customize your preferences\n` +
        `4. Upgrade to track more chains\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `🎛️ *Commands:*\n` +
        `/start - Start the bot\n` +
        `/alerts - View your active alerts\n` +
        `/newalert - Create a custom alert\n` +
        `/wallet - Link your own wallet\n` +
        `/premium - Upgrade your tier\n` +
        `/stats - View your statistics\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `🔥 *Features:*\n` +
        `✅ Automatic whale detection (no setup!)\n` +
        `✅ Real-time mempool monitoring\n` +
        `✅ Multi-chain support (ETH, Base, Polygon, Arbitrum)\n` +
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
            'You have no alerts yet.\n\n' +
            'Create your first alert with /newalert or via the Mini App!'
          );
        }

        let message = `🔔 *Your Alerts* (${user.activeAlertsCount} active)\n\n`;

        user.alerts.forEach((alert, index) => {
          const status = alert.isActive ? '✅' : '❌';
          const chainEmoji = this._getChainEmoji(alert.chain);
          message += `${status} ${chainEmoji} ${alert.tokenSymbol}\n` +
            `   └ Chain: ${alert.chain}\n` +
            `   └ Threshold: ${alert.threshold}\n\n`;
        });

        await ctx.reply(message, { parse_mode: 'Markdown' });

      } catch (error) {
        logger.error({ error: error.message }, 'Error in alerts command');
      }
    });

    // New alert command (simplified flow)
    this.bot.command('newalert', async (ctx) => {
      await ctx.reply(
        `➕ *Create Alert*\n\n` +
        `⚠️ *Mini App Required*\n\n` +
        `The Mini App provides an easy interface to create whale alerts.\n\n` +
        `🔧 *Quick Setup (5 minutes):*\n` +
        `1. Sign up: https://dashboard.ngrok.com/signup\n` +
        `2. Install token: \`ngrok config add-authtoken YOUR_TOKEN\`\n` +
        `3. Run: \`ngrok http 7070\`\n` +
        `4. Update .env: \`MINI_APP_URL=https://your-url.ngrok.io/miniapp\`\n` +
        `5. Restart: \`docker-compose restart api\`\n` +
        `6. Configure in @BotFather\n\n` +
        `💡 *For now:* Use /help to see available commands\n` +
        `✅ *Or:* The bot automatically detects whales - no setup needed!`,
        {
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [
              [{ text: '❓ Help', callback_data: 'help' }],
              [{ text: '📊 My Stats', callback_data: 'stats' }],
              [{ text: '📱 Setup Guide', callback_data: 'mini_app_setup' }]
            ]
          }
        }
      );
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
            `\`${user.walletAddress}\``,
            { parse_mode: 'Markdown' }
          );
        } else {
          await ctx.reply(
            `💼 *Link Your Wallet*\n\n` +
            `Link your wallet to track its activity.\n\n` +
            `⚠️ *Mini App Required*\n\n` +
            `The Mini App provides an easy interface to link wallets.\n\n` +
            `🔧 *Quick Setup (5 min):*\n` +
            `1. Sign up: https://dashboard.ngrok.com/signup\n` +
            `2. Install token: \`ngrok config add-authtoken YOUR_TOKEN\`\n` +
            `3. Run: \`ngrok http 7070\`\n` +
            `4. Update .env with your URL\n` +
            `5. Restart: \`docker-compose restart api\`\n` +
            `6. Configure in @BotFather\n\n` +
            `✅ *Skip for now:* Bot detects whales automatically!`,
            {
              parse_mode: 'Markdown',
              reply_markup: {
                inline_keyboard: [
                  [{ text: '❓ Help', callback_data: 'help' }],
                  [{ text: '📊 My Stats', callback_data: 'stats' }],
                  [{ text: '📱 Setup Guide', callback_data: 'mini_app_setup' }]
                ]
              }
            }
          );
        }

      } catch (error) {
        logger.error({ error: error.message }, 'Error in wallet command');
      }
    });

    // Premium command
    this.bot.command('premium', async (ctx) => {
      const telegramId = ctx.from.id;

      try {
        const user = await userRepository.findByTelegramId(telegramId);

        if (!user) {
          return ctx.reply('Please start the bot first with /start');
        }

        const tierInfo = this._getTierInfo(user.premiumTier);

        await ctx.reply(
          `⭐ *Premium Plans*\n\n` +
          `Your current tier: *${user.premiumTier.toUpperCase()}*\n` +
          `Active alerts: ${user.activeAlertsCount}/${tierInfo.maxAlerts === -1 ? '∞' : tierInfo.maxAlerts}\n\n` +
          `*Available Tiers:*\n\n` +
          `🆓 FREE\n` +
          `   • 3 alerts\n` +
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
          `💡 *To Upgrade:* Contact @support or check the Mini App\n\n` +
          `⚠️ *Mini App Setup Required for Upgrades*\n\n` +
          `📱 *Quick Setup (5 min):*\n` +
          `1. Sign up: https://dashboard.ngrok.com/signup\n` +
          `2. Install token: \`ngrok config add-authtoken YOUR_TOKEN\`\n` +
          `3. Run: \`ngrok http 7070\`\n` +
          `4. Update .env with your URL\n` +
          `5. Restart: \`docker-compose restart api\`\n\n` +
          `✅ *Current tier works perfectly!*`,
          {
            parse_mode: 'Markdown',
            reply_markup: {
              inline_keyboard: [
                [{ text: '❓ Help', callback_data: 'help' }],
                [{ text: '📊 My Stats', callback_data: 'stats' }]
              ]
            }
          }
        );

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
            await this.bot.telegram.sendMessage(telegramId, '/alerts');
            break;

          case 'new_alert':
            ctx.answerCbQuery();
            await ctx.reply(
              `📱 *Mini App Required*\n\n` +
              `The Mini App provides an easy interface to create alerts.\n\n` +
              `⚠️ *Setup Required*\n\n` +
              `1️⃣ Install ngrok: \`brew install ngrok\`\n` +
              `2️⃣ Start tunnel: \`ngrok http 7070\`\n` +
              `3️⃣ Copy HTTPS URL from ngrok\n` +
              `4️⃣ Update .env: \`MINI_APP_URL=https://your-url.ngrok.io/miniapp\`\n` +
              `5️⃣ Restart: \`docker-compose restart api\`\n` +
              `6️⃣ Configure in @BotFather\n\n` +
              `💡 *For now:* Use commands like /alerts to manage alerts\n` +
              `✅ *Or:* The bot automatically detects whales!`,
              {
                parse_mode: 'Markdown',
                reply_markup: {
                  inline_keyboard: [
                    [{ text: '❓ Help', callback_data: 'help' }],
                    [{ text: '📊 My Stats', callback_data: 'stats' }]
                  ]
                }
              }
            );
            break;

          case 'link_wallet':
            ctx.answerCbQuery();
            await ctx.reply(
              `💼 *Link Your Wallet*\n\n` +
              `Link your wallet to track its activity.\n\n` +
              `⚠️ *Mini App Required*\n\n` +
              `The Mini App is needed to link wallets.\n\n` +
              `📱 *Quick Setup (5 min):*\n` +
              `1. Sign up: https://dashboard.ngrok.com/signup\n` +
              `2. Get token & run: \`ngrok config add-authtoken YOUR_TOKEN\`\n` +
              `3. Run: \`ngrok http 7070\`\n` +
              `4. Copy URL & update .env\n` +
              `5. Configure in @BotFather\n\n` +
              `✅ *Skip for now:* Bot works without linking wallet`,
              {
                parse_mode: 'Markdown',
                reply_markup: {
                  inline_keyboard: [
                    [{ text: '❓ Help', callback_data: 'help' }],
                    [{ text: '⚙️ My Alerts', callback_data: 'my_alerts' }]
                  ]
                }
              }
            );
            break;

          case 'stats':
            ctx.answerCbQuery();
            await ctx.deleteMessage();
            await this.bot.telegram.sendMessage(telegramId, '/stats');
            break;

          case 'help':
            ctx.answerCbQuery();
            await this.bot.telegram.sendMessage(telegramId, '/help');
            break;

          case 'mini_app_setup':
            ctx.answerCbQuery();
            await ctx.reply(
              `📱 *Mini App Setup Guide*\n\n` +
              `⚠️ *Why Setup Required?*\n` +
              `Mini Apps need a public HTTPS URL. Your bot is running on localhost.\n\n` +
              `🔧 *Solution: Use ngrok (Free Tool)*\n\n` +
              `**Step 1:** Install ngrok\n` +
              `brew install ngrok\n\n` +
              `**Step 2:** Create free account\n` +
              `https://dashboard.ngrok.com/signup\n\n` +
              `**Step 3:** Get authtoken\n` +
              `After signup, copy your token\n\n` +
              `**Step 4:** Install token\n` +
              \`ngrok config add-authtoken YOUR_TOKEN\`\n\n` +
              `**Step 5:** Start tunnel\n` +
              \`ngrok http 7070\`\n` +
              `→ You'll see: https://abc123.ngrok.io\n\n` +
              `**Step 6:** Update .env file\n` +
              \`MINI_APP_URL=https://abc123.ngrok.io/miniapp\`\n\n` +
              `**Step 7:** Restart bot\n` +
              \`docker-compose restart api\`\n\n` +
              `**Step 8:** Configure in @BotFather\n` +
              `/mybots → ChainSentinelCryptoBot → Bot Settings → Menu Button → Configure Mini App\n\n` +
              `✅ *Done! Mini App will work*\n\n` +
              `💡 *Bot works perfectly without Mini App!*`,
              {
                parse_mode: 'Markdown',
                reply_markup: {
                  inline_keyboard: [
                    [{ text: '🔙 Back', callback_data: 'help' }]
                  ]
                }
              }
            );
            break;

          default:
            ctx.answerCbQuery('Unknown action');
        }

      } catch (error) {
        logger.error({ error: error.message, callbackData }, 'Error in callback query');
      }
    });

    logger.info('Bot handlers registered');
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
      logger.debug({ data }, 'Received whale alert from Redis');

      const { type, chain, txHash, from, to, value, formattedValue, symbol, tokenAddress } = data;

      // Get matching alerts from Redis cache (O(1) lookup)
      const allAlerts = await this.redisManager.hgetall(REDIS_KEYS.USER_ALERTS);

      if (!allAlerts || Object.keys(allAlerts).length === 0) {
        return;
      }

      // Find matching alerts and send notifications
      for (const [telegramIdStr, alertsJson] of Object.entries(allAlerts)) {
        const telegramId = parseInt(telegramIdStr, 10);
        const alerts = JSON.parse(alertsJson);

        // Check if any alert matches
        const matchingAlerts = alerts.filter(alert => {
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
          await this._sendWhaleNotification(telegramId, {
            ...data,
            alertId: alert.id,
            alertThreshold: alert.threshold
          });

          // Increment trigger count in database (async, don't wait)
          userRepository.incrementAlertTrigger(telegramId, alert.id).catch(err => {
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

      const message =
        `${typeEmoji} *Whale Alert!* ${chainEmoji}\n\n` +
        `*${formattedValue} ${symbol}*\n\n` +
        `From: \`${this._shortenAddress(from)}\`\n` +
        `To: \`${this._shortenAddress(to)}\`\n\n` +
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
      ethereum: '🔷',
      base: '🔵',
      polygon: '🟣',
      arbitrum: '🔶'
    };
    return emojis[chain] || '⬜';
  }

  /**
   * Shorten Ethereum address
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
      ethereum: `https://etherscan.io/tx/${txHash}`,
      base: `https://basescan.org/tx/${txHash}`,
      polygon: `https://polygonscan.com/tx/${txHash}`,
      arbitrum: `https://arbiscan.io/tx/${txHash}`
    };
    return explorers[chain] || txHash;
  }

  /**
   * Get tier info
   */
  _getTierInfo(tier) {
    const limits = {
      [PREMIUM_TIERS.FREE]: { maxAlerts: 3, chains: ['ethereum'] },
      [PREMIUM_TIERS.BASIC]: { maxAlerts: 10, chains: ['ethereum', 'base'] },
      [PREMIUM_TIERS.PRO]: { maxAlerts: 50, chains: ['ethereum', 'base', 'polygon', 'arbitrum'] },
      [PREMIUM_TIERS.ENTERPRISE]: { maxAlerts: -1, chains: ['ethereum', 'base', 'polygon', 'arbitrum'] }
    };
    return limits[tier] || limits[PREMIUM_TIERS.FREE];
  }

  /**
   * Get tier benefits text for welcome message
   */
  _getTierBenefits(tier) {
    const benefits = {
      free: `✅ Ethereum whale alerts (10 ETH+)\n` +
             `❌ Base, Polygon, Arbitrum\n` +
             `❌ Custom wallet tracking\n` +
             `❌ Advanced analytics\n` +
             `📊 *Limit: 3 alerts*`,

      basic: `✅ Ethereum & Base whale alerts\n` +
             `✅ Custom wallet tracking (10 wallets)\n` +
             `❌ Polygon, Arbitrum\n` +
             `❌ Advanced analytics\n` +
             `📊 *Limit: 10 alerts*`,

      pro: `✅ All chains (ETH, Base, Polygon, Arbitrum)\n` +
            `✅ Custom wallet tracking (50 wallets)\n` +
            `✅ Advanced analytics\n` +
            `✅ Priority alerts\n` +
            `📊 *Limit: 50 alerts*`,

      enterprise: `✅ All chains\n` +
                  `✅ Unlimited wallet tracking\n` +
                  `✅ Advanced analytics + API access\n` +
                  `✅ Priority support\n` +
                  `📊 *Limit: Unlimited*`
    };

    return benefits[tier] || benefits.free;
  }

  /**
   * Get thresholds for user tier
   */
  _getThresholdsForUser(tier) {
    const thresholds = {
      free: '10 ETH+ on Ethereum',
      basic: '10 ETH+ on ETH, 5 ETH+ on Base',
      pro: '5-10 ETH+ on all chains',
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
   * Get bot instance
   */
  getBot() {
    return this.bot;
  }
}

export default new BotService();
