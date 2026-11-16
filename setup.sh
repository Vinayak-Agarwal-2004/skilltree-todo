#!/usr/bin/env bash
set -e

MIN_NODE=22

echo "=== Skilltree Todo Setup ==="
echo

# Check Node.js
if ! command -v node &>/dev/null; then
  echo "ERROR: Node.js is not installed."
  echo "Install Node.js $MIN_NODE+ from https://nodejs.org"
  exit 1
fi

NODE_MAJOR=$(node -v | sed 's/v\([0-9]*\).*/\1/')
if [ "$NODE_MAJOR" -lt "$MIN_NODE" ]; then
  echo "ERROR: Node.js $MIN_NODE+ required (found $(node -v))"
  echo "Install a newer version from https://nodejs.org"
  exit 1
fi

echo "Node.js $(node -v) — OK"

# Check npm
if ! command -v npm &>/dev/null; then
  echo "ERROR: npm not found. It usually comes with Node.js."
  exit 1
fi

echo "npm $(npm -v) — OK"
echo

# Install dependencies
echo "Installing dependencies..."
npm install
echo

# Run tests
echo "Running tests..."
if npm test; then
  echo
  echo "All tests passed."
else
  echo
  echo "WARNING: Some tests failed. The app may still run."
fi

echo
echo "=== Setup complete ==="
echo
echo "Start the server with:"
echo "  npm start"
echo
echo "Then open http://localhost:3000"
echo

# Offer to start immediately
read -rp "Start the server now? [Y/n] " answer
case "$answer" in
  [nN]*) exit 0 ;;
  *) npm start ;;
esac
