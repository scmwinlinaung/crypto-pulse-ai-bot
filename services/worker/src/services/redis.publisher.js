/**
 * Redis Publisher Service for Worker
 * Handles publishing messages to Redis channels for the API service to consume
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

class RedisPublisher {
  constructor() {
    this.client = null;
    this.isConnected = false;
  }

  async connect() {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

    try {
      logger.info('Connecting Redis publisher...');

      this.client = new Redis(redisUrl, {
        maxRetriesPerRequest: 3,
        retryStrategy: (times) => {
          if (times > 10) return null;
          return Math.min(times * 100, 3000);
        }
      });

      await new Promise((resolve, reject) => {
        this.client.once('ready', resolve);
        this.client.once('error', reject);
      });

      this.isConnected = true;
      logger.info('Redis publisher connected');

      return this.client;
    } catch (error) {
      logger.error({ error: error.message }, 'Failed to connect Redis publisher');
      throw error;
    }
  }

  async publish(channel, message) {
    if (!this.client || !this.isConnected) {
      logger.warn('Redis publisher not connected, skipping publish');
      return 0;
    }

    try {
      const payload = typeof message === 'string' ? message : JSON.stringify(message);
      const result = await this.client.publish(channel, payload);
      return result;
    } catch (error) {
      logger.error({ error: error.message, channel }, 'Failed to publish to Redis');
      return 0;
    }
  }

  async disconnect() {
    if (this.client) {
      await this.client.quit();
      this.isConnected = false;
    }
  }

  getStatus() {
    return {
      isConnected: this.isConnected,
      ready: this.client?.status === 'ready'
    };
  }
}

export default RedisPublisher;
