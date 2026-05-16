# 🔧 Telegram Mini App Setup Guide

## Problem: "Open Mini App" button doesn't work

The button is configured with `https://t.me/ChainSentinelCryptoBot/app` which is NOT a valid Mini App URL.

---

## ✅ Solution: Configure a Public HTTPS URL

Telegram Mini Apps require:
- ✅ Public HTTPS URL (not localhost)
- ✅ Valid SSL certificate
- �: Accessible from the internet

---

## 🚀 Option 1: Quick Test with ngrok (Recommended)

### Step 1: Install ngrok
```bash
# macOS
brew install ngrok

# Or download: https://ngrok.com/download
```

### Step 2: Start ngrok
```bash
ngrok http 7070
```

**Output example:**
```
Forwarding  https://a1b2c3d4.ngrok.io -> http://localhost:7070
```

### Step 3: Update .env file
```bash
# Copy your ngrok URL (e.g., https://a1b2c3d4.ngrok.io)
MINI_APP_URL=https://a1b2c3d4.ngrok.io/miniapp
```

### Step 4: Restart API
```bash
docker-compose restart api
```

### Step 5: Configure in BotFather

1. Open @BotFather in Telegram
2. Send: `/mybots`
3. Select `ChainSentinelCryptoBot`
4. Click `Bot Settings`
5. Click `Menu Button`
6. Click `Configure Mini App`
7. Enter URL: `https://a1b2c3d4.ngrok.io/miniapp`

### Step 6: Test the Mini App
- Open your bot in Telegram
- Click the menu button
- Tap "📱 Open Mini App"
- Mini App should open! ✅

---

## 🌐 Option 2: Deploy to Production

For a permanent setup, deploy to a hosting service:

### Step 1: Choose Hosting
- **Vercel** (Free, easy): https://vercel.com
- **Netlify** (Free): https://netlify.com
- **Railway** (Free tier): https://railway.app
- **DigitalOcean** ($5/mo): https://digitalocean.com
- **AWS/Azure/GCP**: Your choice

### Step 2: Deploy Your Mini App

**If using Vercel (easiest):**
```bash
# Install Vercel CLI
npm i -g vercel

# Deploy
cd services/api/public/miniapp
vercel

# You'll get: https://your-mini-app.vercel.app
```

### Step 3: Update Configuration

**In .env file:**
```bash
MINI_APP_URL=https://your-mini-app.vercel.app
```

**In BotFather:**
- Same steps as Option 1, Step 5
- Use your production URL instead of ngrok

---

## 🔍 Debugging Tips

### Check if URL is accessible:
```bash
# Test your Mini App URL
curl -I https://your-url.com/miniapp/

# Should return: HTTP/1.1 200 OK
```

### Verify Telegram can access it:
```bash
# Use Telegram's built-in tester
# Open: https://t.me/MiniAppBot
# Send your URL to test accessibility
```

### Check CORS configuration:
Your API already has CORS configured:
```javascript
// services/api/src/server.js
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || ['https://t.me', 'http://localhost:*'],
  credentials: true
}));
```

---

## ⚠️ Common Issues & Solutions

### Issue 1: "WebApp opened with empty init data"
**Cause:** Mini App URL is not configured in BotFather
**Fix:** Follow BotFather setup steps above

### Issue 2: "ERR_CONNECTION_REFUSED"
**Cause:** ngrok not running or wrong port
**Fix:**
```bash
# Make sure ngrok is running
ngrok http 7070

# Check correct port (should be 7070)
docker-compose ps
```

### Issue 3: Mini App loads but API calls fail
**Cause:** API URL hardcoded to localhost
**Fix:** Mini App uses `window.location.origin` which should work

### Issue 4: "CORS error"
**Cause:** Domain not in ALLOWED_ORIGINS
**Fix:** Add your ngrok URL to .env:
```bash
ALLOWED_ORIGINS=https://t.me,https://your-ngrok-url.ngrok.io
```

---

## 📊 Current Configuration

Check your current setup:
```bash
# Check MINI_APP_URL
grep MINI_APP_URL .env

# Check if Mini App is accessible locally
curl http://localhost:7070/miniapp/

# Check bot is running
docker-compose ps api
```

---

## 🎯 Quick Start (Fastest Method)

```bash
# Terminal 1: Start ngrok
ngrok http 7070

# Copy the HTTPS URL (e.g., https://abc123.ngrok.io)

# Terminal 2: Update .env
sed -i '' 's|MINI_APP_URL=.*|MINI_APP_URL=https://abc123.ngrok.io/miniapp|' .env

# Restart API
docker-compose restart api

# Now configure in BotFather using the ngrok URL
```

---

## ✅ Verification

After setup, verify:

1. **Bot button works:**
   - Open @ChainSentinelCryptoBot
   - Click menu button
   - Tap "📱 Open Mini App"
   - Mini App opens ✅

2. **Mini App loads:**
   - See "🐋 CryptoPulse" header
   - Loading spinner appears
   - Profile/dashboard loads ✅

3. **API calls work:**
   - Check browser console for errors
   - Should see profile data loading ✅

---

## 📞 Need Help?

If still not working:
1. Check ngrok is running: `ps aux | grep ngrok`
2. Check API is healthy: `curl http://localhost:7070/health`
3. Check BotFather configuration
4. Check MINI_APP_URL in .env

---

## 🔄 Next Steps After Testing

Once working with ngrok, deploy to production:
1. Deploy Mini App to Vercel/Railway
2. Update MINI_APP_URL to production domain
3. Reconfigure in BotFather
4. Done! 🎉
