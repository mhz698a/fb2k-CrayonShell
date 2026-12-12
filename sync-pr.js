import SmeeClient from 'smee-client';
import { exec } from 'child_process';
import http from 'http';
import fs from 'fs';
import path from 'path';

const startTime = performance.now();
const SMEE_URL = process.env.SMEE_URL;

// Colores ANSI estilo Vite
const c = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  bold: '\x1b[1m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
};

function formatTime() {
  const now = new Date();
  const h = now.getHours();
  const m = String(now.getMinutes()).padStart(2, '0');
  const s = String(now.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function log(message, type = 'info') {
  const time = `${c.dim}${formatTime()}${c.reset}`;
  const tag = `${c.cyan}${c.bold}[github]${c.reset}`;
  
  let formattedMsg = message;
  if (type === 'success') formattedMsg = `${c.green}${message}${c.reset}`;
  if (type === 'warn') formattedMsg = `${c.yellow}${message}${c.reset}`;
  if (type === 'error') formattedMsg = `${c.red}${message}${c.reset}`;

  console.log(`${time} ${tag} ${formattedMsg}`);
}

if (!SMEE_URL) {
  log('Error: Falta SMEE_URL en tu archivo .env.local', 'error');
  process.exit(1);
}

let isPaused = false;

function getActivePR() {
  const prFile = path.resolve(process.cwd(), '.current_pr.tmp');
  if (!fs.existsSync(prFile)) return null;
  return fs.readFileSync(prFile, 'utf8').trim() || null;
}

function syncActivePR(reason = '') {
  const prNumber = getActivePR();
  
  if (!prNumber) {
    log('No se detectó .current_pr.tmp (ninguna PR activa en pruebas).', 'warn');
    return;
  }

  const prefix = reason ? `${reason} ` : '';
  log(`${prefix}Sincronizando PR #${prNumber} con GitHub CLI...`);

  exec(`gh pr checkout ${prNumber} --force`, (err, stdout, stderr) => {
    if (err) {
      log(`Error al sincronizar PR #${prNumber}:\n${stderr || err.message}`, 'error');
      return;
    }
    log(`PR #${prNumber} actualizada al día.`, 'success');
  });
}

function togglePause() {
  isPaused = !isPaused;
  if (isPaused) {
    log('Sincronización PAUSADA. Escribe "1:p" + Enter para reanudar.', 'warn');
  } else {
    log('Sincronización REANUDADA.', 'success');
    syncActivePR('Buscando cambios recientes...');
  }
}

process.stdin.setEncoding('utf8');
process.stdin.resume();
process.stdin.on('data', (data) => {
  if (data.trim().toLowerCase() === 'p') {
    togglePause();
  }
});

const smee = new SmeeClient({
  source: SMEE_URL,
  target: 'http://localhost:3001/webhook',
  logger: { 
    info: () => {}, 
    error: (err) => log(err, 'error') 
  }
});

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/webhook') {
    if (isPaused) {
      res.end('PAUSED');
      return;
    }

    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const activePrNumber = getActivePR();
        if (!activePrNumber) return;

        const eventPrNumber = String(payload.pull_request?.number || payload.number || '');
        
        if (!eventPrNumber || eventPrNumber === activePrNumber) {
          syncActivePR('Cambio detectado en GitHub.');
        }
      } catch (e) {}
    });
  }
  res.end('OK');
});

server.listen(3001, () => {
  smee.start();

  const readyMs = Math.round(performance.now() - startTime);
  const activePr = getActivePR();
  const prStatus = activePr 
    ? `${c.cyan}#${activePr}${c.reset}` 
    : `${c.dim}ninguna activa (.current_pr.tmp)${c.reset}`;

  console.log('');
  console.log(`  ${c.cyan}${c.bold}GITHUB SYNC${c.reset} ${c.cyan}v1.0.0${c.reset}  ${c.dim}ready in${c.reset} ${c.bold}${readyMs} ms${c.reset}`);
  console.log('');
  console.log(`  ${c.cyan}➜${c.reset}  ${c.bold}Webhook:${c.reset}  ${c.cyan}http://localhost:${c.bold}3001${c.reset}${c.cyan}/webhook${c.reset}`);
  console.log(`  ${c.cyan}➜${c.reset}  ${c.bold}PR Activa:${c.reset} ${prStatus}`);
  console.log(`  ${c.dim}➜  Control:   escribe 1:p + Enter para pausar/reanudar${c.reset}`);
  console.log('');
});
