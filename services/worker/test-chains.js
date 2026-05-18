/**
 * Chain Connection Test Script
 * Tests connectivity for all configured blockchain RPC endpoints
 */

import dotenv from 'dotenv';
import { ethers } from 'ethers';
import { Connection } from '@solana/web3.js';

// Load environment variables from project root
dotenv.config({ path: '../../.env' });

const chains = [
  {
    name: 'Ethereum',
    envKey: 'ETHEREUM_RPC_URL',
    type: 'evm'
  },
  {
    name: 'Base',
    envKey: 'BASE_RPC_URL',
    type: 'evm'
  },
  {
    name: 'Polygon',
    envKey: 'POLYGON_RPC_URL',
    type: 'evm'
  },
  {
    name: 'Arbitrum',
    envKey: 'ARBITRUM_RPC_URL',
    type: 'evm'
  },
  {
    name: 'Optimism',
    envKey: 'OPTIMISM_RPC_URL',
    type: 'evm'
  },
  {
    name: 'Avalanche',
    envKey: 'AVALANCHE_RPC_URL',
    type: 'evm'
  },
  {
    name: 'Solana',
    envKey: 'SOLANA_RPC_URL',
    type: 'solana'
  }
];

async function testEVMChain(rpcUrl, chainName) {
  return new Promise((resolve) => {
    let provider = null;
    let timeoutId = null;

    // Set up overall timeout
    timeoutId = setTimeout(() => {
      cleanup();
      resolve({
        success: false,
        error: 'Connection timeout'
      });
    }, 15000);

    const cleanup = () => {
      if (timeoutId) clearTimeout(timeoutId);
      try {
        if (provider) {
          provider.removeAllListeners();
        }
      } catch (e) {}
    };

    try {
      provider = new ethers.WebSocketProvider(rpcUrl);

      // Add error handler to prevent uncaught errors
      provider.on('error', (err) => {
        cleanup();
        resolve({
          success: false,
          error: err.message || 'Connection error'
        });
      });

      // Try to get network info
      provider.getNetwork()
        .then((network) => {
          cleanup();
          resolve({
            success: true,
            chainId: network.chainId.toString(),
            name: network.name
          });
        })
        .catch((error) => {
          cleanup();
          resolve({
            success: false,
            error: error.message
          });
        });

    } catch (error) {
      cleanup();
      resolve({
        success: false,
        error: error.message
      });
    }
  });
}

async function testSolanaChain(rpcUrl, chainName) {
  try {
    // For Solana, use the Connection with wsEndpoint
    const connection = new Connection(rpcUrl.replace('wss://', 'https://'), {
      wsEndpoint: rpcUrl,
      commitment: 'confirmed'
    });

    // Test connection with timeout
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Connection timeout')), 15000)
    );

    const version = await Promise.race([
      connection.getVersion(),
      timeout
    ]);

    return {
      success: true,
      version: version['solana-core']
    };
  } catch (error) {
    return {
      success: false,
      error: error.message
    };
  }
}

async function testAllChains() {
  console.log('🔍 Testing Chain Connections...\n');
  console.log('='.repeat(60));

  const results = [];

  for (const chain of chains) {
    const rpcUrl = process.env[chain.envKey];

    if (!rpcUrl) {
      results.push({
        chain: chain.name,
        success: false,
        error: 'RPC URL not configured'
      });
      console.log(`❌ ${chain.name}: RPC URL not configured`);
      continue;
    }

    process.stdout.write(`⏳ Testing ${chain.name}...`);

    let result;
    if (chain.type === 'solana') {
      result = await testSolanaChain(rpcUrl, chain.name);
    } else {
      result = await testEVMChain(rpcUrl, chain.name);
    }

    result.chain = chain.name;
    results.push(result);

    if (result.success) {
      if (chain.type === 'solana') {
        console.log(` \r✅ ${chain.name}: Connected (v${result.version})`);
      } else {
        console.log(` \r✅ ${chain.name}: Connected (Chain ID: ${result.chainId})`);
      }
    } else {
      console.log(` \r❌ ${chain.name}: ${result.error}`);
    }

    // Add delay between tests to avoid rate limiting
    if (chains.indexOf(chain) < chains.length - 1) {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }

  console.log('='.repeat(60));
  console.log('\n📊 Summary:');
  const successCount = results.filter(r => r.success).length;
  const failCount = results.filter(r => !r.success).length;
  console.log(`   ✅ Successful: ${successCount}/${results.length}`);
  console.log(`   ❌ Failed: ${failCount}/${results.length}`);

  if (failCount > 0) {
    console.log('\n⚠️ Failed chains:');
    results.filter(r => !r.success).forEach(r => {
      console.log(`   - ${r.chain}: ${r.error}`);
    });
  }

  return results.every(r => r.success);
}

// Run the tests
testAllChains()
  .then(allSuccess => {
    process.exit(allSuccess ? 0 : 1);
  })
  .catch(error => {
    console.error('❌ Test script error:', error.message);
    process.exit(1);
  });
