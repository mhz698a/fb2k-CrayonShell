import { exec, spawn } from 'child_process';

const startTime = performance.now();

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

function log(message, type = 'info', tagName = 'github') {
  const time = `${c.dim}${formatTime()}${c.reset}`;
  const tag = `${c.cyan}${c.bold}[${tagName}]${c.reset}`;
  
  let formattedMsg = message;
  if (type === 'success') formattedMsg = `${c.green}${message}${c.reset}`;
  if (type === 'warn') formattedMsg = `${c.yellow}${message}${c.reset}`;
  if (type === 'error') formattedMsg = `${c.red}${message}${c.reset}`;

  console.log(`${time} ${tag} ${formattedMsg}`);
}

const runningTasks = new Set();

function getActivePR() {
  return new Promise((resolve) => {
    exec('gh pr view --json number -q .number', (err, stdout) => {
      if (err) {
        resolve(null);
        return;
      }
      resolve(stdout.trim() || null);
    });
  });
}

async function syncActivePR() {
  log('Consultando PR de la rama actual...');
  const prNumber = await getActivePR();
  
  if (!prNumber) {
    log('La rama actual no tiene una PR activa en GitHub.', 'warn');
    return;
  }

  log(`Descargando cambios de la PR #${prNumber} con GitHub CLI...`);

  exec(`gh pr checkout ${prNumber} --force`, (err, stdout, stderr) => {
    if (err) {
      log(`Error al sincronizar PR #${prNumber}:\n${stderr || err.message}`, 'error');
      return;
    }
    log(`PR #${prNumber} actualizada al día.`, 'success');
  });
}

function runNpmScript(scriptName, tagName) {
  if (runningTasks.has(scriptName)) {
    log(`Ya hay un proceso "${scriptName}" en ejecución. Espera a que termine...`, 'warn', tagName);
    return;
  }

  runningTasks.add(scriptName);
  const taskStart = performance.now();
  log(`Ejecutando npm run ${scriptName}...`, 'info', tagName);

  const child = spawn('npm', ['run', scriptName], { shell: true });

  child.stdout.on('data', (chunk) => {
    const lines = chunk.toString().split(/\r?\n/);
    for (const line of lines) {
      if (line.trim()) {
        log(line, 'info', tagName);
      }
    }
  });

  child.stderr.on('data', (chunk) => {
    const lines = chunk.toString().split(/\r?\n/);
    for (const line of lines) {
      if (line.trim()) {
        log(line, 'error', tagName);
      }
    }
  });

  child.on('close', (code) => {
    runningTasks.delete(scriptName);
    const duration = Math.round(performance.now() - taskStart);

    if (code === 0) {
      log(`"${scriptName}" completado con éxito en ${duration} ms.`, 'success', tagName);
    } else {
      log(`"${scriptName}" falló con código ${code} (${duration} ms).`, 'error', tagName);
    }
  });
}

process.stdin.setEncoding('utf8');
process.stdin.resume();
process.stdin.on('data', (data) => {
  const input = data.trim().toLowerCase();
  
  if (input === 'p') {
    syncActivePR();
  } else if (input === 'b') {
    runNpmScript('build', 'build');
  } else if (input === 't') {
    runNpmScript('test', 'test');
  }
});

// Banner inicial
(async () => {
  const activePr = await getActivePR();
  const readyMs = Math.round(performance.now() - startTime);
  const prStatus = activePr 
    ? `${c.cyan}#${activePr}${c.reset}` 
    : `${c.dim}ninguna en la rama actual${c.reset}`;

  console.log('');
  console.log(`  ${c.cyan}${c.bold}GITHUB SYNC${c.reset} ${c.cyan}v2.1.0${c.reset}  ${c.dim}ready in${c.reset} ${c.bold}${readyMs} ms${c.reset}`);
  console.log('');
  console.log(`  ${c.cyan}➜${c.reset}  ${c.bold}Modo:${c.reset}      ${c.cyan}Manual (gh CLI)${c.reset}`);
  console.log(`  ${c.cyan}➜${c.reset}  ${c.bold}PR Activa:${c.reset} ${prStatus}`);
  console.log(`  ${c.dim}➜  Control:   1:p (pull PR) | 1:b (build) | 1:t (test) + Enter${c.reset}`);
  console.log('');
})();
