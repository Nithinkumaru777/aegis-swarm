// Test preload: lets the parent deliver a POSIX signal portably (Windows cannot send SIGTERM to a child).
process.stdin.setEncoding('utf8');
process.stdin.on('data', (line) => process.emit(line.trim(), line.trim()));
