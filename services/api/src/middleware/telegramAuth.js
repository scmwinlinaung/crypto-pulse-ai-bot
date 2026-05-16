/**
 * Telegram Authentication Middleware
 * Validates Telegram Mini App initData using HMAC-SHA256 signature verification
 *
 * This middleware ensures that requests from the Flutter Mini App are genuine
 * and haven't been tampered with.
 *
 * Documentation: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */

import crypto from 'crypto';
import querystring from 'querystring';
import pino from 'pino';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: process.env.NODE_ENV === 'development' ? {
    target: 'pino-pretty',
    options: { colorize: true }
  } : undefined
});

/**
 * Validate Telegram initData
 *
 * @param {string} initData - The initData string from Telegram Mini App
 * @param {string} botToken - The bot token from environment variables
 * @returns {Object} Validation result with valid flag and parsed data
 */
function validateInitData(initData, botToken) {
  if (!initData || typeof initData !== 'string') {
    return { valid: false, error: 'Invalid initData format' };
  }

  // Create the secret key from the bot token
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();

  try {
    // Parse the query string
    const params = querystring.parse(initData);

    // Extract the hash
    const hash = params.hash;
    if (!hash) {
      return { valid: false, error: 'Missing hash in initData' };
    }

    // Remove hash from the data to check
    delete params.hash;

    // Sort parameters alphabetically and create data check string
    const dataCheckString = Object.keys(params)
      .sort()
      .map(key => `${key}=${params[key]}`)
      .join('\n');

    // Compute HMAC-SHA256
    const computedHash = crypto
      .createHmac('sha256', secretKey)
      .update(dataCheckString)
      .digest('hex');

    // Compare hashes with constant-time comparison to prevent timing attacks
    const valid = crypto.timingSafeEqual(
      Buffer.from(hash, 'hex'),
      Buffer.from(computedHash, 'hex')
    );

    if (!valid) {
      return { valid: false, error: 'Invalid signature' };
    }

    // Parse user data
    let user = null;
    if (params.user) {
      try {
        user = JSON.parse(params.user);
      } catch (error) {
        logger.error({ error: error.message }, 'Failed to parse user data');
      }
    }

    // Check auth date (prevent replay attacks - reject data older than 24 hours)
    const authDate = params.auth_date ? parseInt(params.auth_date) : null;
    const now = Math.floor(Date.now() / 1000);
    const maxAge = 24 * 60 * 60; // 24 hours

    if (authDate && (now - authDate) > maxAge) {
      return { valid: false, error: 'Auth data expired' };
    }

    return {
      valid: true,
      data: {
        user,
        queryId: params.query_id || null,
        authDate: authDate ? new Date(authDate * 1000) : null,
        startParam: params.start_param || null,
        chatType: params.chat_type || null,
        chatInstance: params.chat_instance || null
      }
    };
  } catch (error) {
    logger.error({ error: error.message, initData }, 'Error validating Telegram initData');
    return { valid: false, error: 'Validation error' };
  }
}

/**
 * Express middleware to authenticate Telegram Mini App requests
 *
 * This middleware:
 * 1. Validates the Telegram initData signature
 * 2. Checks for replay attacks (auth date)
 * 3. Attaches the parsed user data to req.telegramUser
 * 4. Handles authentication errors appropriately
 *
 * Usage:
 *   router.post('/api/alerts', telegramAuth, createAlertHandler)
 */
export function telegramAuth(req, res, next) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  if (!botToken) {
    logger.error('TELEGRAM_BOT_TOKEN not configured');
    return res.status(500).json({
      error: 'Authentication service not configured',
      code: 'AUTH_NOT_CONFIGURED'
    });
  }

  // Get initData from header or body
  const initData = req.headers['x-telegram-init-data'] || req.body?.initData;

  if (!initData) {
    return res.status(401).json({
      error: 'Missing authentication data',
      code: 'MISSING_INIT_DATA'
    });
  }

  // Validate the initData
  const validation = validateInitData(initData, botToken);

  if (!validation.valid) {
    logger.warn({
      error: validation.error,
      ip: req.ip,
      userAgent: req.headers['user-agent']
    }, 'Telegram authentication failed');

    return res.status(401).json({
      error: 'Authentication failed',
      code: 'INVALID_SIGNATURE',
      details: process.env.NODE_ENV === 'development' ? validation.error : undefined
    });
  }

  // Attach user data to request
  req.telegramUser = validation.data.user;
  req.telegramAuth = {
    queryId: validation.data.queryId,
    authDate: validation.data.authDate,
    startParam: validation.data.startParam
  };

  // Log successful authentication
  logger.debug({
    telegramId: req.telegramUser?.id,
    username: req.telegramUser?.username
  }, 'Telegram authentication successful');

  next();
}

/**
 * Optional authentication middleware
 * Attaches user data if available but doesn't block requests
 */
export function optionalTelegramAuth(req, res, next) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const initData = req.headers['x-telegram-init-data'] || req.body?.initData;

  if (!botToken || !initData) {
    req.telegramUser = null;
    return next();
  }

  const validation = validateInitData(initData, botToken);

  if (validation.valid) {
    req.telegramUser = validation.data.user;
    req.telegramAuth = {
      queryId: validation.data.queryId,
      authDate: validation.data.authDate,
      startParam: validation.data.startParam
    };
  } else {
    req.telegramUser = null;
  }

  next();
}

/**
 * Require premium user middleware
 * Checks if the authenticated user has an active premium subscription
 */
export function requirePremium(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: 'Authentication required',
      code: 'AUTH_REQUIRED'
    });
  }

  if (!req.user.isPremium) {
    return res.status(403).json({
      error: 'Premium subscription required',
      code: 'PREMIUM_REQUIRED'
    });
  }

  next();
}

/**
 * Rate limiting middleware using Redis
 * Limits requests per user based on their telegramId
 */
export function createRateLimiter({ windowMs = 60000, maxRequests = 100 } = {}) {
  return async function rateLimit(req, res, next) {
    // Skip if no user or Redis not available
    if (!req.telegramUser || !req.redis) {
      return next();
    }

    const telegramId = req.telegramUser.id;
    const key = `rate_limit:${telegramId}`;

    try {
      const current = await req.redis.get(key);

      if (!current) {
        // First request in window
        await req.redis.set(key, '1', windowMs / 1000);
        return next();
      }

      const count = parseInt(current, 10);

      if (count >= maxRequests) {
        return res.status(429).json({
          error: 'Too many requests',
          code: 'RATE_LIMIT_EXCEEDED',
          retryAfter: windowMs / 1000
        });
      }

      // Increment counter
      await req.redis.incr(key);

      next();
    } catch (error) {
      logger.error({ error: error.message }, 'Rate limit error');
      // Fail open - allow request if rate limiting fails
      next();
    }
  };
}

export default { telegramAuth, optionalTelegramAuth, requirePremium, createRateLimiter };
