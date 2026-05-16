/**
 * Redis Connection Manager - Singleton Pattern
 * Provides pub/sub and caching functionality with automatic reconnection
 */

import Redis from 'ioredis';
import pino from 'pino';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: process.env.NODE_ENV === 'development' ? {
    target: 'pino-pretty',
    options: { colorize: true }
  } : undefined
});

class RedisManager {
  constructor() {
    if (RedisManager.instance) {
      return RedisManager.instance;
    }

    this.client = null;
    this.subscriber = null;
    this.publisher = null;
    this.isConnected = false;
    this.isConnecting = false;
    this.retryAttempts = 0;
    this.maxRetryAttempts = 10;
    this.retryDelay = 3000; // 3 seconds
    this.reconnectDelay = 10000; // 10 seconds

    // Subscription handlers
    this.subscriptions = new Map(); // channel -> Set of callbacks

    RedisManager.instance = this;
  }

  /**
   * Connect to Redis with retry logic
   */
  async connect() {
    if (this.isConnected || this.isConnecting) {
      return this.client;
    }

    this.isConnecting = true;

    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

    try {
      logger.info('Connecting to Redis...');

      // Create main client for caching and operations
      this.client = new Redis(redisUrl, {
        maxRetriesPerRequest: 3,
        enableReadyCheck: true,
        retryStrategy: (times) => {
          if (times > this.maxRetryAttempts) {
            return null; // Stop retrying
          }
          return Math.min(times * 100, this.reconnectDelay);
        },
        reconnectOnError: (error) => {
          const targetError = 'READONLY';
          if (error.message.includes(targetError)) {
            // Only reconnect when the error contains "READONLY"
            return true;
          }
          return false;
        }
      });

      // Create subscriber client for pub/sub
      this.subscriber = new Redis(redisUrl, {
        maxRetriesPerRequest: null, // Disable retries for subscriber
        retryStrategy: (times) => {
          return Math.min(times * 100, this.reconnectDelay);
        }
      });

      // Create publisher client for pub/sub
      this.publisher = new Redis(redisUrl, {
        maxRetriesPerRequest: 3,
        retryStrategy: (times) => {
          return Math.min(times * 100, this.reconnectDelay);
        }
      });

      // Wait for ready state
      await Promise.all([
        new Promise((resolve, reject) => {
          this.client.once('ready', resolve);
          this.client.once('error', reject);
        }),
        new Promise((resolve, reject) => {
          this.subscriber.once('ready', resolve);
          this.subscriber.once('error', reject);
        }),
        new Promise((resolve, reject) => {
          this.publisher.once('ready', resolve);
          this.publisher.once('error', reject);
        })
      ]);

      this.isConnected = true;
      this.isConnecting = false;
      this.retryAttempts = 0;

      logger.info('Redis connected successfully');

      // Set up event handlers
      this._setupEventHandlers();

      return this.client;
    } catch (error) {
      this.isConnecting = false;
      this.retryAttempts++;

      logger.error({ error: error.message }, `Redis connection failed (attempt ${this.retryAttempts}/${this.maxRetryAttempts})`);

      if (this.retryAttempts < this.maxRetryAttempts) {
        logger.info(`Retrying Redis connection in ${this.retryDelay / 1000} seconds...`);

        await new Promise(resolve => setTimeout(resolve, this.retryDelay));
        return this.connect();
      }

      throw new Error(`Failed to connect to Redis after ${this.maxRetryAttempts} attempts: ${error.message}`);
    }
  }

  /**
   * Set up Redis event handlers
   */
  _setupEventHandlers() {
    // Main client events
    this.client.on('connect', () => {
      logger.info('Redis client connected');
    });

    this.client.on('ready', () => {
      this.isConnected = true;
      logger.info('Redis client ready');
    });

    this.client.on('error', (error) => {
      logger.error({ error: error.message }, 'Redis client error');
    });

    this.client.on('close', () => {
      this.isConnected = false;
      logger.warn('Redis client connection closed');
    });

    this.client.on('reconnecting', () => {
      logger.info('Redis client reconnecting...');
    });

    // Subscriber events
    this.subscriber.on('message', (channel, message) => {
      this._handleMessage(channel, message);
    });

    this.subscriber.on('error', (error) => {
      logger.error({ error: error.message }, 'Redis subscriber error');
    });
  }

  /**
   * Handle incoming pub/sub messages
   */
  _handleMessage(channel, message) {
    const handlers = this.subscriptions.get(channel);
    if (handlers) {
      try {
        const data = JSON.parse(message);
        handlers.forEach(callback => {
          try {
            callback(data, channel);
          } catch (error) {
            logger.error({ error, channel }, 'Error in subscription handler');
          }
        });
      } catch (error) {
        logger.error({ error, channel, message }, 'Error parsing pub/sub message');
      }
    }
  }

  /**
   * Publish a message to a channel
   */
  async publish(channel, message) {
    if (!this.publisher) {
      throw new Error('Redis publisher not connected');
    }

    try {
      const payload = typeof message === 'string' ? message : JSON.stringify(message);
      return await this.publisher.publish(channel, payload);
    } catch (error) {
      logger.error({ error: error.message, channel }, 'Error publishing to Redis');
      throw error;
    }
  }

  /**
   * Subscribe to a channel
   */
  async subscribe(channel, callback) {
    if (!this.subscriber) {
      throw new Error('Redis subscriber not connected');
    }

    try {
      await this.subscriber.subscribe(channel);

      if (!this.subscriptions.has(channel)) {
        this.subscriptions.set(channel, new Set());
      }

      this.subscriptions.get(channel).add(callback);

      logger.debug({ channel }, `Subscribed to Redis channel: ${channel}`);
      return true;
    } catch (error) {
      logger.error({ error: error.message, channel }, 'Error subscribing to Redis channel');
      throw error;
    }
  }

  /**
   * Unsubscribe from a channel
   */
  async unsubscribe(channel, callback) {
    if (!this.subscriber) {
      return;
    }

    try {
      const handlers = this.subscriptions.get(channel);
      if (handlers) {
        if (callback) {
          handlers.delete(callback);
        } else {
          // Remove all handlers for this channel
          this.subscriptions.delete(channel);
        }

        // If no more handlers, unsubscribe from Redis
        if (!callback || handlers.size === 0) {
          await this.subscriber.unsubscribe(channel);
          this.subscriptions.delete(channel);
        }
      }

      logger.debug({ channel }, `Unsubscribed from Redis channel: ${channel}`);
    } catch (error) {
      logger.error({ error: error.message, channel }, 'Error unsubscribing from Redis channel');
    }
  }

  /**
   * Set a key-value pair
   */
  async set(key, value, ttl) {
    if (!this.client) {
      throw new Error('Redis client not connected');
    }

    const serialized = typeof value === 'string' ? value : JSON.stringify(value);

    if (ttl) {
      await this.client.setex(key, ttl, serialized);
    } else {
      await this.client.set(key, serialized);
    }
  }

  /**
   * Get a value by key
   */
  async get(key) {
    if (!this.client) {
      throw new Error('Redis client not connected');
    }

    const value = await this.client.get(key);
    if (!value) return null;

    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }

  /**
   * Set a hash field
   */
  async hset(key, field, value) {
    if (!this.client) {
      throw new Error('Redis client not connected');
    }

    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    return await this.client.hset(key, field, serialized);
  }

  /**
   * Get a hash field
   */
  async hget(key, field) {
    if (!this.client) {
      throw new Error('Redis client not connected');
    }

    const value = await this.client.hget(key, field);
    if (!value) return null;

    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }

  /**
   * Get all hash fields
   */
  async hgetall(key) {
    if (!this.client) {
      throw new Error('Redis client not connected');
    }

    const hash = await this.client.hgetall(key);
    const result = {};

    for (const [field, value] of Object.entries(hash)) {
      try {
        result[field] = JSON.parse(value);
      } catch {
        result[field] = value;
      }
    }

    return result;
  }

  /**
   * Delete a hash field
   */
  async hdel(key, field) {
    if (!this.client) {
      throw new Error('Redis client not connected');
    }

    return await this.client.hdel(key, field);
  }

  /**
   * Delete a key
   */
  async del(key) {
    if (!this.client) {
      throw new Error('Redis client not connected');
    }

    return await this.client.del(key);
  }

  /**
   * Check if key exists
   */
  async exists(key) {
    if (!this.client) {
      throw new Error('Redis client not connected');
    }

    return await this.client.exists(key);
  }

  /**
   * Increment a counter
   */
  async incr(key) {
    if (!this.client) {
      throw new Error('Redis client not connected');
    }

    return await this.client.incr(key);
  }

  /**
   * Set TTL on a key
   */
  async expire(key, seconds) {
    if (!this.client) {
      throw new Error('Redis client not connected');
    }

    return await this.client.expire(key, seconds);
  }

  /**
   * Get connection status
   */
  getStatus() {
    return {
      isConnected: this.isConnected,
      isConnecting: this.isConnecting,
      retryAttempts: this.retryAttempts,
      subscriberReady: this.subscriber?.status === 'ready',
      publisherReady: this.publisher?.status === 'ready',
      activeSubscriptions: this.subscriptions.size
    };
  }

  /**
   * Health check for Redis connection
   */
  async healthCheck() {
    if (!this.isConnected || !this.client) {
      return { healthy: false, message: 'Redis not connected' };
    }

    try {
      const result = await this.client.ping();
      return { healthy: result === 'PONG', message: 'Redis connection healthy' };
    } catch (error) {
      return { healthy: false, message: error.message };
    }
  }

  /**
   * Disconnect from Redis
   */
  async disconnect() {
    if (this.client) {
      await this.client.quit();
    }
    if (this.subscriber) {
      await this.subscriber.quit();
    }
    if (this.publisher) {
      await this.publisher.quit();
    }

    this.isConnected = false;
    this.subscriptions.clear();
    logger.info('Redis disconnected');
  }
}

// Export singleton instance
const redisManager = new RedisManager();

export default redisManager;
