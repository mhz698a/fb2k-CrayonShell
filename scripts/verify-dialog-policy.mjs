import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const ignoredDirectories = new Set(['.git', 'node_modules', 'dist', 'coverage']);
const sourceExtensions = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const names = ['alert', 'confirm', 'prompt'].join('|');
const forbiddenPatterns = [
    new RegExp('\\\\b(?:window|globalThis|self)\\\\s*\\\\.\\\\s*(?:' + names + ')\\\\s*\\\\(', 'g'),
    new RegExp('(?<![\\\\w.$])(?:' + names + ')\\\\s*\\\\(', 'g')
];

const violations = [];

function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (!ignoredDirectories.has(entry.name)) visit(join(directory, entry.name));
            continue;
        }

        if (!entry.isFile()) continue;
        const filePath = join(directory, entry.name);
        if (!sourceExtensions.has(extname(filePath).toLowerCase())) continue;

        const content = readFileSync(filePath, 'utf8');
        for (const pattern of forbiddenPatterns) {
            pattern.lastIndex = 0;
            for (const match of content.matchAll(pattern)) {
                const line = content.slice(0, match.index).split(/\\\\r?\\\\n/).length;
                violations.push(relative(root, filePath).replaceAll('\\\\\\\\', '/') + ':' + line);
            }
        }
    }
}

visit(root);

if (violations.length > 0) {
    process.stderr.write(
        'CrayonShell prohíbe los diálogos JavaScript nativos de navegador/WebView2 (alert, confirm, prompt):\\\\n'
        + [...new Set(violations)].map((entry) => ' - ' + entry).join('\\\\n')
        + '\\\\nUsa componentes React propios de CrayonShell.\\\\n'
    );
    process.exitCode = 1;
} else {
    process.stdout.write('Dialog policy OK: no hay llamadas a alert/confirm/prompt nativos.\\\\n');
}
