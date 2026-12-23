#!/bin/zsh
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
read "email?Enter a new, dedicated local admin email address > "
node server.js admin "$email"
