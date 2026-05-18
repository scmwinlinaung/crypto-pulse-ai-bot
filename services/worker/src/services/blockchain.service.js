/**
 * Blockchain Service
 * Handles WebSocket provider connections for Ethereum and Base with auto-reconnection
 *
 * Features:
 * - Automatic reconnection with exponential backoff
 * - Pending transaction monitoring for whale tracking
 * - Mempool event filtering
 * - Block confirmation tracking
 */

import { ethers } from 'ethers';
import pino from 'pino';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: process.env.NODE_ENV === 'development' ? {
    target: 'pino-pretty',
    options: { colorize: true }
  } : undefined
});

// ERC20 Transfer event signature
const ERC20_TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

// Whale transaction thresholds in wei (adjustable per chain)
const WHALE_THRESHOLDS = {
  ethereum: ethers.parseEther('10'), // 10 ETH
  base: ethers.parseEther('5'),      // 5 ETH
  polygon: ethers.parseEther('1000'), // 1000 MATIC
  arbitrum: ethers.parseEther('10'),   // 10 ETH
  optimism: ethers.parseEther('10'),   // 10 ETH
  avalanche: ethers.parseEther('1')    // 1 AVAX
};

class BlockchainService {
  constructor(chain, config, redisPublisher) {
    this.chain = chain;
    this.chainId = config.chainId;
    this.rpcUrl = config.rpc;
    this.nativeToken = config.nativeToken;
    this.whaleThreshold = config.whaleThreshold
      ? ethers.parseEther(config.whaleThreshold)
      : WHALE_THRESHOLDS[chain];

    this.redisPublisher = redisPublisher;

    // Provider state
    this.provider = null;
    this.isConnected = false;
    this.isConnecting = false;
    this.shouldReconnect = true;

    // Reconnection state
    this.retryCount = 0;
    this.maxRetries = 10;
    this.baseReconnectDelay = 1000; // 1 second
    this.maxReconnectDelay = 60000; // 1 minute

    // Subscription state
    this.pendingTxFilter = null;
    this.blockFilter = null;

    // Statistics
    this.stats = {
      transactionsMonitored: 0,
      whaleAlerts: 0,
      blocksProcessed: 0,
      reconnections: 0,
      lastError: null,
      lastBlockNumber: null
    };

    logger.info({ chain, chainId: this.chainId }, 'BlockchainService initialized');
  }

  /**
   * Connect to the blockchain WebSocket endpoint
   */
  async connect() {
    if (this.isConnected || this.isConnecting) {
      return;
    }

    this.isConnecting = true;

    try {
      logger.info({ chain: this.chain }, `Connecting to ${this.chain} WebSocket...`);

      // Create WebSocket provider
      this.provider = new ethers.WebSocketProvider(this.rpcUrl);

      // Wait a bit for connection to establish
      await new Promise(resolve => setTimeout(resolve, 1000));

      this.isConnected = true;
      this.isConnecting = false;
      this.retryCount = 0;

      logger.info({ chain: this.chain }, `Connected to ${this.chain} WebSocket`);

      // Set up event handlers
      this._setupEventHandlers();

      // Start monitoring
      await this._startMonitoring();

      return true;
    } catch (error) {
      this.isConnecting = false;
      this.isConnected = false;

      logger.error({
        chain: this.chain,
        error: error.message,
        retryCount: this.retryCount
      }, `Failed to connect to ${this.chain} WebSocket`);

      await this._scheduleReconnect();
      return false;
    }
  }

  /**
   * Set up provider event handlers
   */
  _setupEventHandlers() {
    if (!this.provider) return;

    // Handle errors
    this.provider.on('error', (error) => {
      logger.error({
        chain: this.chain,
        error: error.message
      }, 'Provider error');

      this.stats.lastError = {
        message: error.message,
        timestamp: new Date().toISOString()
      };

      // Schedule reconnection
      this._handleDisconnection();
    });

    // Handle provider close/disconnect
    this.provider.on('close', () => {
      logger.warn({ chain: this.chain }, 'Provider connection closed');
      this._handleDisconnection();
    });

    // Log network info on ready
    this.provider.getNetwork().then(network => {
      logger.info({
        chain: this.chain,
        chainId: network.chainId.toString(),
        name: network.name
      }, 'Provider network info retrieved');
    }).catch(err => {
      logger.error({ error: err.message }, 'Failed to get network info');
    });
  }

  /**
   * Start monitoring pending transactions and blocks
   */
  async _startMonitoring() {
    if (!this.provider) return;

    try {
      // Get current block number
      const blockNumber = await this.provider.getBlockNumber();
      this.stats.lastBlockNumber = blockNumber;

      logger.info({
        chain: this.chain,
        blockNumber
      }, 'Starting blockchain monitoring');

      // Set up pending transaction filter
      this._setupPendingTxMonitoring();

      // Set up block monitoring
      this._setupBlockMonitoring();

      // Log whale threshold
      logger.info({
        chain: this.chain,
        threshold: ethers.formatEther(this.whaleThreshold)
      }, `Whale threshold set to ${ethers.formatEther(this.whaleThreshold)} ${this.nativeToken}`);

    } catch (error) {
      logger.error({
        chain: this.chain,
        error: error.message
      }, 'Failed to start monitoring');
      throw error;
    }
  }

  /**
   * Set up pending transaction monitoring
   */
  _setupPendingTxMonitoring() {
    if (!this.provider) return;

    // Listen to pending transactions
    this.provider.on('pending', async (txHash) => {
      try {
        this.stats.transactionsMonitored++;

        // Get transaction details
        const tx = await this.provider.getTransaction(txHash);

        if (!tx) return;

        // Check if it's a whale transaction
        await this._analyzeTransaction(tx);

      } catch (error) {
        // Log only at debug level to avoid spam
        logger.debug({
          chain: this.chain,
          txHash,
          error: error.message
        }, 'Error processing pending transaction');
      }
    });

    logger.info({ chain: this.chain }, 'Pending transaction monitoring started');
  }

  /**
   * Set up block monitoring
   */
  _setupBlockMonitoring() {
    if (!this.provider) return;

    this.provider.on('block', async (blockNumber) => {
      try {
        this.stats.blocksProcessed++;
        this.stats.lastBlockNumber = blockNumber;

        // Get block details
        const block = await this.provider.getBlock(blockNumber);

        if (block) {
          await this._processBlock(block);
        }

      } catch (error) {
        logger.error({
          chain: this.chain,
          blockNumber,
          error: error.message
        }, 'Error processing block');
      }
    });

    logger.info({ chain: this.chain }, 'Block monitoring started');
  }

  /**
   * Analyze a transaction for whale activity
   */
  async _analyzeTransaction(tx) {
    if (!tx) return;

    // Check for native token transfers
    if (tx.value && tx.value > 0n) {
      const value = ethers.formatEther(tx.value);
      const isWhale = tx.value >= this.whaleThreshold;

      if (isWhale) {
        await this._publishWhaleAlert({
          type: 'native_transfer',
          chain: this.chain,
          txHash: tx.hash,
          from: tx.from,
          to: tx.to,
          value: tx.value.toString(),
          formattedValue: value,
          symbol: this.nativeToken,
          gasPrice: tx.gasPrice?.toString() || '0',
          gasLimit: tx.gasLimit?.toString() || '0'
        });
      }
    }

    // Check for ERC20 transfers (if input data is present)
    if (tx.to && tx.data && tx.data.length > 10) {
      const methodId = tx.data.slice(0, 10);

      // transfer(address,uint256) method ID: 0xa9059cbb
      if (methodId === '0xa9059cbb') {
        try {
          const iface = new ethers.Interface([
            'function transfer(address to, uint256 amount)'
          ]);
          const decoded = iface.parseTransaction({ data: tx.data, value: tx.value });

          if (decoded && decoded.args) {
            const [to, amount] = decoded.args;
            const value = ethers.formatUnits(amount, 18); // Assuming 18 decimals

            // For ERC20, use a lower threshold (tokens)
            const tokenThreshold = this.whaleThreshold / 10n; // 10x lower for tokens

            if (amount > tokenThreshold) {
              await this._publishWhaleAlert({
                type: 'token_transfer',
                chain: this.chain,
                txHash: tx.hash,
                from: tx.from,
                to: to,
                tokenAddress: tx.to,
                value: amount.toString(),
                formattedValue: value,
                symbol: 'UNKNOWN', // Will be fetched by API service
                gasPrice: tx.gasPrice?.toString() || '0',
                gasLimit: tx.gasLimit?.toString() || '0'
              });
            }
          }
        } catch (error) {
          // Silent fail for decode errors
        }
      }
    }
  }

  /**
   * Process a confirmed block
   */
  async _processBlock(block) {
    // Publish block confirmation event
    try {
      await this.redisPublisher.publish('block:confirmed', JSON.stringify({
        chain: this.chain,
        blockNumber: block.number.toString(),
        blockHash: block.hash,
        timestamp: block.timestamp,
        txCount: block.transactions.length
      }));
    } catch (error) {
      logger.error({ error: error.message }, 'Failed to publish block event');
    }
  }

  /**
   * Publish a whale alert to Redis
   */
  async _publishWhaleAlert(data) {
    try {
      this.stats.whaleAlerts++;

      await this.redisPublisher.publish('whale:alert', JSON.stringify(data));

      logger.info({
        chain: this.chain,
        type: data.type,
        txHash: data.txHash,
        value: data.formattedValue,
        symbol: data.symbol
      }, 'Whale alert published');

    } catch (error) {
      logger.error({
        chain: this.chain,
        error: error.message,
        data
      }, 'Failed to publish whale alert');
    }
  }

  /**
   * Handle disconnection
   */
  _handleDisconnection() {
    this.isConnected = false;

    if (this.shouldReconnect) {
      this._scheduleReconnect();
    }
  }

  /**
   * Schedule reconnection with exponential backoff
   */
  async _scheduleReconnect() {
    if (!this.shouldReconnect) {
      logger.info({ chain: this.chain }, 'Reconnection disabled, not reconnecting');
      return;
    }

    if (this.retryCount >= this.maxRetries) {
      logger.error({
        chain: this.chain,
        retryCount: this.retryCount
      }, 'Max reconnection attempts reached, giving up');

      this.shouldReconnect = false;
      return;
    }

    // Calculate delay with exponential backoff
    const delay = Math.min(
      this.baseReconnectDelay * Math.pow(2, this.retryCount),
      this.maxReconnectDelay
    );

    this.retryCount++;
    this.stats.reconnections++;

    logger.info({
      chain: this.chain,
      retryCount: this.retryCount,
      delayMs: delay
    }, `Scheduling reconnection in ${delay}ms (attempt ${this.retryCount}/${this.maxRetries})`);

    await new Promise(resolve => setTimeout(resolve, delay));

    // Clean up old provider
    if (this.provider) {
      try {
        // Remove all listeners
        this.provider.removeAllListeners();
      } catch (error) {
        // Ignore cleanup errors
      }
    }

    // Attempt reconnection
    await this.connect();
  }

  /**
   * Resubscribe to all filters after reconnection
   */
  async _resubscribe() {
    if (!this.provider || !this.isConnected) return;

    logger.info({ chain: this.chain }, 'Resubscribing to filters');

    try {
      await this._startMonitoring();
    } catch (error) {
      logger.error({
        chain: this.chain,
        error: error.message
      }, 'Failed to resubscribe');
    }
  }

  /**
   * Get service statistics
   */
  getStats() {
    return {
      chain: this.chain,
      isConnected: this.isConnected,
      isConnecting: this.isConnecting,
      retryCount: this.retryCount,
      shouldReconnect: this.shouldReconnect,
      ...this.stats
    };
  }

  /**
   * Gracefully disconnect from the blockchain
   */
  async disconnect() {
    logger.info({ chain: this.chain }, 'Disconnecting from blockchain...');

    this.shouldReconnect = false;

    if (this.provider) {
      try {
        // Remove all listeners first
        this.provider.removeAllListeners();

        // Close the connection
        // Note: ethers.js v6 WebSocketProvider doesn't have a direct destroy method
        // The connection will be cleaned up when the object is garbage collected
        this.provider = null;
      } catch (error) {
        logger.error({
          chain: this.chain,
          error: error.message
        }, 'Error during disconnect');
      }
    }

    this.isConnected = false;
    this.isConnecting = false;

    logger.info({ chain: this.chain }, 'Disconnected from blockchain');
  }
}

export default BlockchainService;
