/**
 * Bitcoin Service
 * Handles Bitcoin Core RPC connections for monitoring whale transactions
 *
 * Features:
 * - Automatic reconnection with exponential backoff
 * - Mempool monitoring for large Bitcoin transactions
 * - Block confirmation tracking
 * - UTXO-based transaction analysis
 */

import pino from 'pino';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: process.env.NODE_ENV === 'development' ? {
    target: 'pino-pretty',
    options: { colorize: true }
  } : undefined
});

// Bitcoin unit conversion (1 BTC = 100,000,000 satoshis)
const SATOSHI_PER_BTC = 100000000;

// Known Bitcoin whale addresses (exchanges, large holders)
const KNOWN_BTC_WALLETS = {
  // Binance
  '1HY5KrhLdSm4k2QzXqKqMmprRd2CqJ1nff': 'Binance Cold Wallet',
  '3LYJRfc3MBGYHqEXQHVsyYRgMYBJEy11yM': 'Binance Hot Wallet',
  '1NDyJtNTjNWkVy2hK3dJQ6HijZEV3PvYrM': 'Binance',
  '34xp4vRoYJY3cD2UcoxtNt2Fq4mhFRhHUE': 'Binance Cold Wallet',

  // Coinbase
  '1NDyJtNTjNWkVy2hK3dJQ6HijZEV3PvYrM': 'Coinbase',
  '3QVMXXKey9siaZUJb1YQeNPeGLFSQfWBpU': 'Coinbase',
  '15cUYKfEMGpsWqcuc9ER2DQqsVJDGf1SsB': 'Coinbase Cold',

  // Kraken
  '3CUhGjwWJjUGnKkqYsYXV1p8BLpBsrWbz2': 'Kraken',
  '3MZNFL3bk3bcziYcCoLq9e8GxsVicRAfUE': 'Kraken',

  // Bitfinex
  '3Q9hBRBtmFn87u5JqFwDygG8cEzVbvZHv8': 'Bitfinex',
  '1KYiKJEzdJQeFdrKPPrFEYBGLf4CEbN9zi': 'Bitfinex',

  // OKX
  '3HSi9A6eVsMz1LMpyJN5q87cXz8DaHJNEM': 'OKX',
  '33iFbQtapnquJqVg7hARPTCrbH9EZScM5Z': 'OKX',

  // Bybit
  '34zTCHydzhFbKDaVmJVDWxQnKQNSZqgr6f': 'Bybit',

  // Gate.io
  '32fpC9P1iyzH5y6V837k1WcqjT5im5nCWb': 'Gate.io',

  // Bittrex
  '3LQdyxQegFfmK7dxKthpGhvAAowPh5mSSV': 'Bittrex',

  // Known whale wallets
  '1LQoWist8KkaUXSPKZHNvEyfrEkPHzSsCd': 'Deep Throat Whale',
  '1P5ZEDWTKTFGxQjZphgWPQUpe554WKDfHQ': 'Legendary Whale',
  '1HQ3Go3ggs8pFnXuHVHRytPCq5fGG8Hbhx': 'Satoshi Nakamoto (rumored)',
};

class BitcoinService {
  constructor(chain, config, redisPublisher) {
    this.chain = chain;
    this.chainId = config.chainId;
    this.rpcUrl = config.rpc;
    this.nativeToken = config.nativeToken || 'BTC';
    this.whaleThreshold = config.whaleThreshold
      ? parseFloat(config.whaleThreshold) * SATOSHI_PER_BTC
      : 10 * SATOSHI_PER_BTC; // Default 10 BTC

    this.redisPublisher = redisPublisher;

    // Connection state
    this.isConnected = false;
    this.isConnecting = false;
    this.shouldReconnect = true;

    // Reconnection state
    this.retryCount = 0;
    this.maxRetries = 10;
    this.baseReconnectDelay = 1000; // 1 second
    this.maxReconnectDelay = 60000; // 1 minute

    // Mempool tracking
    this.knownTxIds = new Set();
    this.lastBlockHeight = 0;

    // Polling intervals (Bitcoin is slower than EVM chains)
    this.mempoolInterval = null;
    this.blockInterval = null;
    this.mempoolPollRate = 10000; // 10 seconds for Bitcoin
    this.blockPollRate = 30000; // 30 seconds

    // Statistics
    this.stats = {
      transactionsMonitored: 0,
      whaleAlerts: 0,
      blocksProcessed: 0,
      reconnections: 0,
      lastError: null,
      lastBlockNumber: null
    };

    logger.info({ chain, chainId: this.chainId }, 'BitcoinService (Bitcoin via Alchemy) initialized');
  }

  /**
   * Connect to Bitcoin Core RPC
   */
  async connect() {
    if (this.isConnected || this.isConnecting) {
      return;
    }

    this.isConnecting = true;

    try {
      logger.info({ chain: this.chain }, `Connecting to ${this.chain} RPC...`);

      // Test connection with getblockchaininfo
      const blockchainInfo = await this._rpcCall('getblockchaininfo');

      if (!blockchainInfo) {
        throw new Error('Failed to get blockchain info');
      }

      this.isConnected = true;
      this.isConnecting = false;
      this.retryCount = 0;
      this.lastBlockHeight = blockchainInfo.blocks;

      logger.info({
        chain: this.chain,
        blocks: blockchainInfo.blocks,
        chain: blockchainInfo.chain
      }, 'Connected to Bitcoin successfully');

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
      }, `Failed to connect to ${this.chain} RPC`);

      await this._scheduleReconnect();
      return false;
    }
  }

  /**
   * Make RPC call to Bitcoin via Alchemy
   * Alchemy uses HTTP JSON-RPC with the API key in the URL
   */
  async _rpcCall(method, params = []) {
    try {
      const url = this.rpcUrl;

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Date.now(),
          method,
          params
        })
      });

      if (!response.ok) {
        throw new Error(`RPC call failed: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();

      if (data.error) {
        throw new Error(`RPC error: ${data.error.message}`);
      }

      return data.result;
    } catch (error) {
      logger.debug({
        chain: this.chain,
        method,
        error: error.message
      }, 'RPC call failed');
      throw error;
    }
  }

  /**
   * Start monitoring Bitcoin mempool and blocks
   */
  async _startMonitoring() {
    try {
      // Get current block count
      const blockCount = await this._rpcCall('getblockcount');
      this.lastBlockHeight = blockCount;
      this.stats.lastBlockNumber = blockCount;

      logger.info({
        chain: this.chain,
        blockCount
      }, 'Starting Bitcoin monitoring');

      // Start mempool monitoring
      this._startMempoolMonitoring();

      // Start block monitoring
      this._startBlockMonitoring();

      // Log whale threshold
      logger.info({
        chain: this.chain,
        threshold: this.whaleThreshold / SATOSHI_PER_BTC
      }, `Whale threshold set to ${this.whaleThreshold / SATOSHI_PER_BTC} BTC`);

    } catch (error) {
      logger.error({
        chain: this.chain,
        error: error.message
      }, 'Failed to start monitoring');
      throw error;
    }
  }

  /**
   * Start mempool monitoring
   */
  _startMempoolMonitoring() {
    this.mempoolInterval = setInterval(async () => {
      try {
        await this._checkMempool();
      } catch (error) {
        logger.debug({
          chain: this.chain,
          error: error.message
        }, 'Error checking mempool');
      }
    }, this.mempoolPollRate);

    logger.info({ chain: this.chain }, 'Mempool monitoring started');
  }

  /**
   * Start block monitoring
   */
  _startBlockMonitoring() {
    this.blockInterval = setInterval(async () => {
      try {
        await this._checkNewBlocks();
      } catch (error) {
        logger.error({
          chain: this.chain,
          error: error.message
        }, 'Error checking new blocks');
      }
    }, this.blockPollRate);

    logger.info({ chain: this.chain }, 'Block monitoring started');
  }

  /**
   * Check mempool for new large transactions
   */
  async _checkMempool() {
    try {
      // Get all transactions in mempool
      const mempoolTxIds = await this._rpcCall('getrawmempool', [false]); // false = verbose = false

      if (!Array.isArray(mempoolTxIds)) {
        return;
      }

      // Process new transactions
      for (const txId of mempoolTxIds) {
        if (this.knownTxIds.has(txId)) {
          continue;
        }

        this.knownTxIds.add(txId);
        this.stats.transactionsMonitored++;

        // Get transaction details
        await this._analyzeTransaction(txId);
      }

      // Clean up old transaction IDs to prevent memory issues
      if (this.knownTxIds.size > 10000) {
        const txArray = Array.from(this.knownTxIds);
        this.knownTxIds = new Set(txArray.slice(-5000));
      }

    } catch (error) {
      logger.debug({
        chain: this.chain,
        error: error.message
      }, 'Error checking mempool');
    }
  }

  /**
   * Check for new blocks
   */
  async _checkNewBlocks() {
    try {
      const blockCount = await this._rpcCall('getblockcount');

      if (blockCount > this.lastBlockHeight) {
        // Process new blocks
        for (let height = this.lastBlockHeight + 1; height <= blockCount; height++) {
          await this._processBlock(height);
        }

        this.lastBlockHeight = blockCount;
        this.stats.lastBlockNumber = blockCount;
      }

    } catch (error) {
      logger.debug({
        chain: this.chain,
        error: error.message
      }, 'Error checking new blocks');
    }
  }

  /**
   * Analyze a Bitcoin transaction for whale activity
   */
  async _analyzeTransaction(txId) {
    try {
      // Get raw transaction
      const tx = await this._rpcCall('getrawtransaction', [txId, true]); // true = verbose

      if (!tx) return;

      // Calculate total output value
      let totalOutput = 0;

      for (const output of tx.vout) {
        if (output.value) {
          totalOutput += output.value * SATOSHI_PER_BTC;
        }
      }

      // Check if it's a whale transaction
      if (totalOutput >= this.whaleThreshold) {
        // Get input addresses (from prevout)
        const fromAddresses = [];
        if (tx.vin && tx.vin.length > 0) {
          for (const input of tx.vin) {
            if (input.prevout && input.prevout.scriptPubKey && input.prevout.scriptPubKey.address) {
              fromAddresses.push(input.prevout.scriptPubKey.address);
            }
          }
        }

        // Get output addresses
        const toAddresses = [];
        for (const output of tx.vout) {
          if (output.scriptPubKey && output.scriptPubKey.addresses && output.scriptPubKey.addresses.length > 0) {
            toAddresses.push(...output.scriptPubKey.addresses);
          }
        }

        // Get primary from/to addresses
        const from = fromAddresses[0] || 'Unknown';
        const to = toAddresses[0] || 'Unknown';

        await this._publishWhaleAlert({
          type: 'native_transfer',
          chain: this.chain,
          txHash: txId,
          from: from,
          to: to,
          value: Math.floor(totalOutput).toString(),
          formattedValue: (totalOutput / SATOSHI_PER_BTC).toFixed(8),
          symbol: this.nativeToken
        });
      }

    } catch (error) {
      logger.debug({
        chain: this.chain,
        txId,
        error: error.message
      }, 'Error analyzing transaction');
    }
  }

  /**
   * Process a confirmed block
   */
  async _processBlock(blockHeight) {
    try {
      const blockHash = await this._rpcCall('getblockhash', [blockHeight]);
      const block = await this._rpcCall('getblock', [blockHash, 2]); // 2 = verbose with transactions

      if (!block) return;

      this.stats.blocksProcessed++;

      // Publish block confirmation event
      await this.redisPublisher.publish('block:confirmed', JSON.stringify({
        chain: this.chain,
        blockNumber: blockHeight.toString(),
        blockHash: blockHash,
        timestamp: block.time,
        txCount: block.tx.length
      }));

      // Remove confirmed transactions from known set
      for (const tx of block.tx) {
        this.knownTxIds.delete(tx);
      }

      logger.debug({
        chain: this.chain,
        blockHeight,
        txCount: block.tx.length
      }, 'Block processed');

    } catch (error) {
      logger.error({
        chain: this.chain,
        blockHeight,
        error: error.message
      }, 'Error processing block');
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

    // Clear intervals
    if (this.mempoolInterval) {
      clearInterval(this.mempoolInterval);
      this.mempoolInterval = null;
    }

    if (this.blockInterval) {
      clearInterval(this.blockInterval);
      this.blockInterval = null;
    }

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

    // Attempt reconnection
    await this.connect();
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
      knownTxCount: this.knownTxIds.size,
      ...this.stats
    };
  }

  /**
   * Gracefully disconnect from Bitcoin
   */
  async disconnect() {
    logger.info({ chain: this.chain }, 'Disconnecting from Bitcoin...');

    this.shouldReconnect = false;

    // Clear intervals
    if (this.mempoolInterval) {
      clearInterval(this.mempoolInterval);
      this.mempoolInterval = null;
    }

    if (this.blockInterval) {
      clearInterval(this.blockInterval);
      this.blockInterval = null;
    }

    this.isConnected = false;
    this.isConnecting = false;

    logger.info({ chain: this.chain }, 'Disconnected from Bitcoin');
  }
}

export default BitcoinService;
