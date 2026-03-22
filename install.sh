#!/bin/bash
set -e
echo "🍛 Installing Tandoor..."
sudo apt update && sudo apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2
npm init -y
npm install express sqlite3 nodemailer dotenv
echo "✓ Done! Now run: npm start"
