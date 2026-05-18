/**
 * CryptoPulse API/Bot Service - Main Entry Point
 *
 * This service:
 * - Runs an Express.js API for the Mini App
 * - Runs a Telegraf.js bot for user interactions
 * - Subscribes to Redis for whale alerts from the Worker service
 * - Broadcasts alerts to relevant Telegram users
 *
 * Usage: node src/server.js
 */

import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import pino from 'pino';
import pinoHttp from 'pino-http';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import database from './config/database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
import redisManager from './config/redis.js';
import botService from './services/bot.service.js';
import apiRoutes from './routes/index.js';
import userService from './services/user.service.js';

// Load environment variables from project root
dotenv.config({ path: '../../.env' });

// Logger configuration
const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: process.env.NODE_ENV === 'development' ? {
    target: 'pino-pretty',
    options: { colorize: true }
  } : undefined
});

// Express app setup
const app = express();
const PORT = process.env.PORT || 3000;

// Security middleware
app.use(helmet({
  contentSecurityPolicy: false, // Disable for Mini App compatibility
  crossOriginEmbedderPolicy: false
}));

// CORS configuration for Mini App
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || ['https://t.me', 'http://localhost:*'],
  credentials: true
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per windowMs
  message: 'Too many requests from this IP',
  standardHeaders: true,
  legacyHeaders: false
});
app.use('/api/', limiter);

// Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static files for Mini App (test different path)
app.use(express.static('/app/services/api/public'));

// Debug logging
app.use((req, res, next) => {
  logger.info({ url: req.url, method: req.method }, 'Incoming request');
  next();
});

// HTTP logging
app.use(pinoHttp({
  logger,
  useLevel: 'info'
}));

// Attach singleton instances to request
app.use((req, res, next) => {
  req.redis = redisManager;
  req.mongoose = database.connection?.connection;
  next();
});

// Health check endpoint (no auth required)
app.get('/health', async (req, res) => {
  const dbStatus = await database.healthCheck();
  const redisStatus = await redisManager.healthCheck();

  const isHealthy = dbStatus.healthy && redisStatus.healthy;

  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'healthy' : 'unhealthy',
    timestamp: new Date().toISOString(),
    services: {
      database: dbStatus,
      redis: redisStatus,
      bot: botService.isStarted ? 'running' : 'stopped'
    }
  });
});

// API routes
app.use('/api', apiRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: 'Endpoint not found'
  });
});

// Error handling middleware
app.use((error, req, res, next) => {
  logger.error({
    error: error.message,
    stack: error.stack,
    url: req.url,
    method: req.method
  }, 'Unhandled error');

  res.status(500).json({
    success: false,
    error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
  });
});

/**
 * Start the server
 */
async function start() {
  logger.info('Starting CryptoPulse API/Bot Service...');

  try {
    // Connect to database
    logger.info('Connecting to MongoDB...');
    await database.connect();
    logger.info('MongoDB connected');

    // Connect to Redis
    logger.info('Connecting to Redis...');
    await redisManager.connect();
    logger.info('Redis connected');

    // Initialize bot
    logger.info('Initializing Telegram Bot...');
    await botService.init(redisManager);
    logger.info('Telegram Bot initialized');

    // Subscribe to Redis alerts
    logger.info('Subscribing to Redis alerts...');
    await botService.subscribeToAlerts();
    logger.info('Redis alerts subscription active');

    // Start HTTP server first
    const server = app.listen(PORT, () => {
      logger.info({ port: PORT }, 'HTTP server started');
    });

    // Launch bot (non-blocking - if it fails, API still works)
    logger.info('Launching Telegram Bot...');
    botService.launch().then(() => {
      logger.info('Telegram Bot launched');
    }).catch((error) => {
      logger.error({ error: error.message }, 'Failed to launch Telegram Bot');
    });

    // Graceful shutdown
    const shutdown = async (signal) => {
      logger.info({ signal }, 'Shutting down gracefully...');

      // Stop accepting new connections
      server.close(() => {
        logger.info('HTTP server closed');
      });

      // Stop bot
      await botService.stop(signal);

      // Disconnect from services
      await redisManager.disconnect();
      await database.disconnect();

      logger.info('Shutdown complete');
      process.exit(0);
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));

    // Handle uncaught errors
    process.on('uncaughtException', (error) => {
      logger.fatal({ error: error.message, stack: error.stack }, 'Uncaught exception');
      shutdown('uncaughtException');
    });

    process.on('unhandledRejection', (reason, promise) => {
      logger.fatal({ reason, promise }, 'Unhandled rejection');
    });

    logger.info('CryptoPulse API/Bot Service started successfully');

  } catch (error) {
    logger.fatal({ error: error.message, stack: error.stack }, 'Failed to start service');
    process.exit(1);
  }
}

// Start the service
start();

export default app;
