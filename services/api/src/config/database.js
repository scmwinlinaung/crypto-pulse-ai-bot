/**
 * Database Connection Manager - Singleton Pattern
 * Prevents socket exhaustion by maintaining a single MongoDB connection
 */

import mongoose from 'mongoose';
import pino from 'pino';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: process.env.NODE_ENV === 'development' ? {
    target: 'pino-pretty',
    options: { colorize: true }
  } : undefined
});

class Database {
  constructor() {
    if (Database.instance) {
      return Database.instance;
    }

    this.connection = null;
    this.isConnected = false;
    this.isConnecting = false;
    this.retryAttempts = 0;
    this.maxRetryAttempts = 5;
    this.retryDelay = 5000; // 5 seconds

    Database.instance = this;
  }

  /**
   * Connect to MongoDB with retry logic
   */
  async connect() {
    if (this.isConnected || this.isConnecting) {
      return this.connection;
    }

    this.isConnecting = true;

    const mongoUri = process.env.MONGODB_URI;
    if (!mongoUri) {
      throw new Error('MONGODB_URI environment variable is not defined');
    }

    try {
      logger.info('Connecting to MongoDB...');

      this.connection = await mongoose.connect(mongoUri, {
        maxPoolSize: 10, // Maximum connection pool size
        minPoolSize: 2,  // Minimum connections to maintain
        socketTimeoutMS: 45000, // Socket timeout
        serverSelectionTimeoutMS: 10000, // Server selection timeout
        heartbeatFrequencyMS: 10000, // Heartbeat frequency
        retryWrites: true,
        retryReads: true
      });

      this.isConnected = true;
      this.isConnecting = false;
      this.retryAttempts = 0;

      logger.info('MongoDB connected successfully');

      // Set up connection event handlers
      this._setupEventHandlers();

      return this.connection;
    } catch (error) {
      this.isConnecting = false;
      this.retryAttempts++;

      logger.error({ error: error.message }, `MongoDB connection failed (attempt ${this.retryAttempts}/${this.maxRetryAttempts})`);

      if (this.retryAttempts < this.maxRetryAttempts) {
        logger.info(`Retrying connection in ${this.retryDelay / 1000} seconds...`);

        await new Promise(resolve => setTimeout(resolve, this.retryDelay));
        return this.connect();
      }

      throw new Error(`Failed to connect to MongoDB after ${this.maxRetryAttempts} attempts: ${error.message}`);
    }
  }

  /**
   * Set up mongoose connection event handlers
   */
  _setupEventHandlers() {
    if (!this.connection) return;

    const db = this.connection.connection;

    db.on('connected', () => {
      logger.info('Mongoose connected to MongoDB');
    });

    db.on('error', (error) => {
      logger.error({ error: error.message }, 'Mongoose connection error');
    });

    db.on('disconnected', () => {
      logger.warn('Mongoose disconnected');
      this.isConnected = false;
    });

    // Handle application termination
    process.on('SIGINT', async () => {
      await this.disconnect();
      process.exit(0);
    });

    process.on('SIGTERM', async () => {
      await this.disconnect();
      process.exit(0);
    });
  }

  /**
   * Disconnect from MongoDB
   */
  async disconnect() {
    if (this.connection && this.isConnected) {
      try {
        await mongoose.disconnect();
        this.isConnected = false;
        logger.info('MongoDB disconnected');
      } catch (error) {
        logger.error({ error: error.message }, 'Error disconnecting from MongoDB');
      }
    }
  }

  /**
   * Get connection status
   */
  getStatus() {
    return {
      isConnected: this.isConnected,
      isConnecting: this.isConnecting,
      retryAttempts: this.retryAttempts,
      readyState: this.connection?.connection?.readyState ?? null
      // readyState: 0 = disconnected, 1 = connected, 2 = connecting, 3 = disconnecting
    };
  }

  /**
   * Health check for database connection
   */
  async healthCheck() {
    if (!this.isConnected) {
      return { healthy: false, message: 'Database not connected' };
    }

    try {
      // Simple ping command
      await mongoose.connection.db.admin().ping();
      return { healthy: true, message: 'Database connection healthy' };
    } catch (error) {
      return { healthy: false, message: error.message };
    }
  }
}

// Export singleton instance
const database = new Database();

export default database;
