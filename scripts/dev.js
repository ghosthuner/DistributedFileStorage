const { spawn } = require('child_process');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const frontendDir = path.join(rootDir, 'frontend');

const backendProc = spawn(process.execPath, ['backend/src/server.js'], {
  cwd: rootDir,
  stdio: 'inherit',
  shell: false,
});

const frontendProc = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', '--port', '4001'],
  {
    cwd: frontendDir,
    stdio: 'inherit',
    shell: false,
  }
);

console.log('Starting Express Backend (http://localhost:4000) and React Frontend (http://localhost:4001)...');
console.log('Press Ctrl+C in this terminal to stop both web servers.');

function shutdown(signal) {
  console.log(`\nStopping dev servers (${signal})...`);
  if (!backendProc.killed) backendProc.kill('SIGTERM');
  if (!frontendProc.killed) frontendProc.kill('SIGTERM');
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

backendProc.on('exit', (code) => {
  if (code !== 0 && code !== null) {
    console.error(`Backend exited with code ${code}`);
  }
});

frontendProc.on('exit', (code) => {
  if (code !== 0 && code !== null) {
    console.error(`Frontend exited with code ${code}`);
  }
});
