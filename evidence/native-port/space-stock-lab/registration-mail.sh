#!/bin/sh
set -eu
umask 077
mkdir -p /forum/data/registration-fixture-mail
message=$(mktemp /forum/data/registration-fixture-mail/message.XXXXXXXX)
cat > "$message"
