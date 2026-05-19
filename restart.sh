#!/bin/bash

# Crypto Pulse - Services Restart Script
# Usage: ./restart.sh [option]
# Options:
#   -h, --help     Show this help message
#   -q, --quick    Quick restart (no rebuild)
#   -b, --build    Rebuild and restart

set -e

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Function to print colored messages
print_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

print_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Function to show help
show_help() {
    cat << EOF
Crypto Pulse - Services Restart Script

Usage: ./restart.sh [option]

Options:
  -h, --help     Show this help message
  -q, --quick    Quick restart (no rebuild)
  -b, --build    Rebuild and restart all services
  (no flag)      Restart all services with rebuild

Services:
  - mongodb
  - redis
  - api (Telegram Bot)
  - worker (Background Jobs)

Examples:
  ./restart.sh           # Rebuild and restart all services
  ./restart.sh -q        # Quick restart (no rebuild)
  ./restart.sh --build   # Rebuild and restart all services

EOF
}

# Parse arguments
REBUILD=true
QUICK_MODE=false

for arg in "$@"; do
    case $arg in
        -h|--help)
            show_help
            exit 0
            ;;
        -q|--quick)
            REBUILD=false
            QUICK_MODE=true
            ;;
        -b|--build)
            REBUILD=true
            ;;
        *)
            print_error "Unknown option: $arg"
            show_help
            exit 1
            ;;
    esac
done

# Main script
print_info "Crypto Pulse Services Restart"
echo ""

# Check if .env exists
if [ ! -f .env ]; then
    print_warning ".env file not found!"
    print_info "Creating .env from .env.example..."
    if [ -f .env.example ]; then
        cp .env.example .env
        print_warning "Please configure your .env file before starting services!"
    else
        print_error ".env.example not found. Please create .env manually."
        exit 1
    fi
fi

if [ "$QUICK_MODE" = true ]; then
    print_info "Quick restart mode (no rebuild)..."
    docker-compose restart
    print_success "All services restarted!"
else
    if [ "$REBUILD" = true ]; then
        print_info "Rebuilding and restarting all services..."
        docker-compose down
        docker-compose up -d --build
    else
        print_info "Restarting all services..."
        docker-compose down
        docker-compose up -d
    fi
fi

echo ""
print_success "Services are running!"
echo ""

# Show running containers
print_info "Running containers:"
docker-compose ps
echo ""

# Show logs access hint
print_info "View logs with: docker-compose logs -f [service_name]"
print_info "  Example: docker-compose logs -f api"
echo ""

# Show service URLs
API_PORT=$(docker-compose config | grep -A1 "api:" | grep "7070:3000" > /dev/null && echo "7070" || echo "3000")
print_info "API available at: http://localhost:$API_PORT"
