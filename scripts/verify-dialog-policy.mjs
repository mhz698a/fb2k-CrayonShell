import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const ignoredDirectories = new Set(['.git', 'node_modules', 'dist', 'coverage']);
const sourceExtensions = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const names = ['alert', 'confirm', 'prompt'].join('|');
const forbiddenPatterns = [
    new RegExp('\\b(?:window|globalThis|self)\\s*\\.\\s*(?:' + names + ')\\s*\\(', 'g'),
    new RegExp('(?<![\\w.$])(?:' + names + ')\\s*\\(', 'g')
];

const violations = [];

// Replace string/template contents and comments before scanning so examples such
// as "javascript:alert(1)" in security tests are not mistaken for executable calls.
function maskNonCode(source) {
    const characters = source.split('');
    let state = 'code';
    let quote = '';

    for (let index = 0; index < source.length; index += 1) {
        const current = source[index];
        const next = source[index + 1];

        if (state === 'code') {
            if (current === '/' && next === '/') {
                characters[index] = ' ';
                characters[index + 1] = ' ';
                index += 1;
                state = 'line-comment';
            } else if (current === '/' && next === '*') {
                characters[index] = ' ';
                characters[index + 1] = ' ';
                index += 1;
                state = 'block-comment';
            } else if (current === "'" || current === '"' || current === '\`') {
                quote = current;
                characters[index] = ' ';
                state = 'string';
            }
            continue;
        }

        if (current !== '\\n' && current !== '\\r') characters[index] = ' ';

        if (state === 'line-comment' && (current === '\\n' || current === '\\r')) {
            state = 'code';
        } else if (state === 'block-comment' && current === '*' && next === '/') {
            characters[index + 1] = ' ';
            index += 1;
            state = 'code';
        } else if (state === 'string') {
            if (current === '\\\\') {
                if (index + 1 < source.length) {
                    if (source[index + 1] !== '\\n' && source[index + 1] !== '\\r') {
                        characters[index + 1] = ' ';
                    }
                    index += 1;
                }
            } else if (current === quote) {
                state = 'code';
                quote = '';
            }
        }
    }

    return characters.join('');
}

function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (!ignoredDirectories.has(entry.name)) visit(join(directory, entry.name));
            continue;
        }

        if (!entry.isFile()) continue;
        const filePath = join(directory, entry.name);
        if (!sourceExtensions.has(extname(filePath).toLowerCase())) continue;

        const source = maskNonCode(readFileSync(filePath, 'utf8'));
        for (const pattern of forbiddenPatterns) {
            pattern.lastIndex = 0;
            for (const match of source.matchAll(pattern)) {
                const line = source.slice(0, match.index).split(/\\r?\\n/).length;
                violations.push(relative(root, filePath).split('\\\\').join('/') + ':' + line);
            }
        }
    }
}

visit(root);

if (violations.length > 0) {
    process.stderr.write(
        'CrayonShell prohíbe los diálogos JavaScript nativos de navegador/WebView2 (alert, confirm, prompt):\\n'
        + [...new Set(violations)].map((entry) => ' - ' + entry).join('\\n')
        + '\\nUsa componentes React propios de CrayonShell.\\n'
    );
    process.exitCode = 1;
} else {
    process.stdout.write('Dialog policy OK: no hay llamadas a alert/confirm/prompt nativos.\\n');
}
