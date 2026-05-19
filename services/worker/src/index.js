/**
 * Blockchain Worker Service
 * Main entry point for the blockchain monitoring worker
 *
 * This service:
 * - Connects to Bitcoin, Ethereum and other chain mempools via WebSocket/RPC
 * - Monitors for large whale transactions
 * - Publishes alerts to Redis for the API service to consume
 * - Handles automatic reconnection on WebSocket drops
 *
 * Usage: node src/index.js
 */

import dotenv from 'dotenv';
import pino from 'pino';
import BlockchainService from './services/blockchain.service.js';
import BitcoinService from './services/bitcoin.service.js';
import SolanaService from './services/solana.service.js';
import RedisPublisher from './services/redis.publisher.js';

// Load environment variables from project root
dotenv.config({ path: '../../.env' });

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: process.env.NODE_ENV === 'development' ? {
    target: 'pino-pretty',
    options: { colorize: true }
  } : undefined
});

// Chain configurations
const CHAIN_CONFIGS = [
  {
    name: 'bitcoin',
    chainId: 0,
    rpc: process.env.BITCOIN_RPC_URL || 'https://bitcoin-mainnet.g.alchemy.com/v2/',
    nativeToken: 'BTC',
    whaleThreshold: '10', // BTC
    type: 'bitcoin'
  },
  {
    name: 'ethereum',
    chainId: 1,
    rpc: process.env.ETHEREUM_RPC_URL || 'wss://eth-mainnet.g.alchemy.com/v2/',
    nativeToken: 'ETH',
    whaleThreshold: '10', // ETH
    type: 'evm'
  },
  {
    name: 'base',
    chainId: 8453,
    rpc: process.env.BASE_RPC_URL || 'wss://base-mainnet.g.alchemy.com/v2/',
    nativeToken: 'ETH',
    whaleThreshold: '5', // ETH
    type: 'evm'
  },
  {
    name: 'polygon',
    chainId: 137,
    rpc: process.env.POLYGON_RPC_URL || 'wss://polygon-mainnet.g.alchemy.com/v2/',
    nativeToken: 'MATIC',
    whaleThreshold: '1000', // MATIC
    type: 'evm'
  },
  {
    name: 'arbitrum',
    chainId: 42161,
    rpc: process.env.ARBITRUM_RPC_URL || 'wss://arb-mainnet.g.alchemy.com/v2/',
    nativeToken: 'ETH',
    whaleThreshold: '10', // ETH
    type: 'evm'
  },
  {
    name: 'optimism',
    chainId: 10,
    rpc: process.env.OPTIMISM_RPC_URL || 'wss://opt-mainnet.g.alchemy.com/v2/',
    nativeToken: 'ETH',
    whaleThreshold: '10', // ETH
    type: 'evm'
  },
  {
    name: 'avalanche',
    chainId: 43114,
    rpc: process.env.AVALANCHE_RPC_URL || 'wss://avalanche-mainnet.g.alchemy.com/v2/',
    nativeToken: 'AVAX',
    whaleThreshold: '10', // AVAX
    type: 'evm'
  },
  {
    name: 'solana',
    chainId: 0x66, // Solana's chain ID
    rpc: process.env.SOLANA_RPC_URL || 'wss://api.mainnet-beta.solana.com',
    nativeToken: 'SOL',
    whaleThreshold: '1000', // SOL
    type: 'solana'
  }
];

// Get enabled chains from environment or default to ethereum only
// Note: Bitcoin requires Bitcoin Core RPC (Alchemy doesn't support Bitcoin)
const enabledChains = process.env.ENABLED_CHAINS
  ? process.env.ENABLED_CHAINS.split(',').map(c => c.trim().toLowerCase())
  : ['ethereum'];

class BlockchainWorker {
  constructor() {
    this.redisPublisher = new RedisPublisher();
    this.services = new Map(); // chainName -> BlockchainService
    this.isShuttingDown = false;
  }

  async start() {
    logger.info('Starting CryptoPulse Blockchain Worker...');
    logger.info({ enabledChains }, 'Enabled chains');

    try {
      // Connect to Redis first
      await this.redisPublisher.connect();

      // Initialize blockchain services for enabled chains
      for (const chainConfig of CHAIN_CONFIGS) {
        if (!enabledChains.includes(chainConfig.name)) {
          logger.debug({ chain: chainConfig.name }, 'Chain disabled, skipping');
          continue;
        }

        // Use appropriate service based on chain type
        let ServiceClass;
        if (chainConfig.type === 'solana') {
          ServiceClass = SolanaService;
        } else if (chainConfig.type === 'bitcoin') {
          ServiceClass = BitcoinService;
        } else {
          ServiceClass = BlockchainService;
        }

        const service = new ServiceClass(
          chainConfig.name,
          chainConfig,
          this.redisPublisher
        );

        this.services.set(chainConfig.name, service);

        // Start connection (non-blocking)
        service.connect().catch(error => {
          logger.error({
            chain: chainConfig.name,
            error: error.message
          }, 'Failed to start blockchain service');
        });
      }

      // Start statistics reporting
      this._startStatsReporting();

      // Set up shutdown handlers
      this._setupShutdownHandlers();

      logger.info('Blockchain Worker started successfully');

    } catch (error) {
      logger.error({ error: error.message }, 'Failed to start Blockchain Worker');
      throw error;
    }
  }

  _startStatsReporting() {
    // Log stats every 60 seconds
    this.statsInterval = setInterval(() => {
      const stats = {
        redis: this.redisPublisher.getStatus(),
        chains: {}
      };

      for (const [chainName, service] of this.services.entries()) {
        stats.chains[chainName] = service.getStats();
      }

      logger.info({ stats }, 'Blockchain Worker Statistics');

    }, 60000);
  }

  _setupShutdownHandlers() {
    const shutdown = async (signal) => {
      if (this.isShuttingDown) return;
      this.isShuttingDown = true;

      logger.info({ signal }, 'Shutting down Blockchain Worker...');

      // Stop stats reporting
      if (this.statsInterval) {
        clearInterval(this.statsInterval);
      }

      // Disconnect all blockchain services
      const disconnectPromises = [];
      for (const [chainName, service] of this.services.entries()) {
        logger.debug({ chain: chainName }, 'Disconnecting blockchain service');
        disconnectPromises.push(service.disconnect());
      }

      // Disconnect Redis
      disconnectPromises.push(this.redisPublisher.disconnect());

      await Promise.all(disconnectPromises);

      logger.info('Blockchain Worker shut down complete');
      process.exit(0);
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));

    // Handle uncaught errors - but don't crash on WebSocket errors
    process.on('uncaughtException', (error) => {
      // Check if it's a WebSocket connection error
      if (error.message && error.message.includes('Unexpected server response')) {
        logger.error({ error: error.message }, 'WebSocket connection error (ignoring, service will retry)');
        return;
      }
      // For other errors, shutdown gracefully
      logger.fatal({ error: error.message, stack: error.stack }, 'Uncaught exception');
      shutdown('uncaughtException');
    });

    process.on('unhandledRejection', (reason, promise) => {
      // Log but don't crash on promise rejections from WebSocket connections
      if (reason && reason.message && reason.message.includes('Unexpected server response')) {
        logger.error({ reason: reason.message }, 'WebSocket promise rejection (ignoring)');
        return;
      }
      logger.fatal({ reason, promise }, 'Unhandled rejection');
    });
  }

  async stop() {
    return this._setupShutdownHandlers().SIGTERM();
  }
}

// Start the worker
const worker = new BlockchainWorker();

worker.start().catch(error => {
  logger.fatal({ error: error.message }, 'Failed to start worker');
  process.exit(1);
});

export default worker;
